"""Exportação de vagas filtradas para Markdown e CSV."""

from __future__ import annotations

import csv
import io
import re
from datetime import datetime
from typing import Any
from job_agent.http_security import UnsafeDestinationError, validate_external_http_url
from job_agent.models import analysis_label, is_ai_analysis


def modality_label(modality: str, location: str = "") -> str:
    """Rótulo legível da modalidade, com a cidade para híbrido e presencial."""
    place = (location or "").strip()
    if modality == "remoto":
        return "Remoto (Brasil)"
    if modality == "remoto_internacional":
        return "Remoto (Internacional)"
    if modality == "hibrido":
        return f"Híbrido · {place}" if place else "Híbrido"
    if modality == "presencial":
        return f"Presencial · {place}" if place else "Presencial"
    return "Não informado"

_STATUS_LABELS = {
    "nova": "Nova",
    "salva": "Salva",
    "aplicada": "Aplicada",
    "entrevista": "Entrevista",
    "ignorada": "Ignorada",
}


_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r", "|")


def sanitize_csv_cell(value: Any) -> Any:
    """Neutraliza CSV Formula Injection (DDE/Excel/Calc) em células textuais."""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return value
    text = str(value if value is not None else "")
    stripped = text.lstrip()  # inclui \n, \t e outros espaços antes de '=' / '+'...
    if text.startswith(_FORMULA_PREFIXES) or stripped.startswith(_FORMULA_PREFIXES):
        return f"'{text}"
    return text


_MD_SPECIAL_RE = re.compile(r"([\\`*_\[\]<>|#!~])")
_WHITESPACE_RE = re.compile(r"\s+")


def md_inline(value: Any) -> str:
    """Escapa texto externo para Markdown: impede HTML, links/imagens injetados e quebra de estrutura."""
    text = _WHITESPACE_RE.sub(" ", str(value if value is not None else "")).strip()
    return _MD_SPECIAL_RE.sub(r"\\\1", text)


def md_url(value: Any) -> str:
    """Retorna autolink seguro (<https://...>) ou string vazia para URLs não públicas/não HTTP."""
    raw = str(value or "").strip()
    if not raw or any(ch.isspace() or ch in "<>" for ch in raw):
        return ""
    try:
        validate_external_http_url(raw)
    except UnsafeDestinationError:
        return ""
    return f"<{raw}>"


def export_markdown(jobs: list[dict[str, Any]], stats: dict[str, Any]) -> str:
    """Gera relatório legível em Markdown agrupado por faixa de aderência."""
    now_str = datetime.now().strftime("%d/%m/%Y %H:%M")
    lines: list[str] = [
        "# Relatório de Vagas — Karreira",
        "",
        f"Gerado em: **{now_str}** | Total no banco: **{stats.get('total', len(jobs))}** | "
        f"Alta aderência (≥ 75%): **{stats.get('high_match', 0)}**",
        "",
        "---",
        "",
    ]

    if not jobs:
        lines.append("_Nenhuma vaga encontrada com os filtros atuais._")
        return "\n".join(lines)

    for job in jobs:
        score = job.get("match_score", 0)
        modality = modality_label(job.get("modality", ""), job.get("location", ""))
        status = _STATUS_LABELS.get(job.get("status", ""), job.get("status", ""))
        source = job.get("analysis_source")
        analysis_badge = f"{analysis_label(source)} IA" if is_ai_analysis(source) else "Heurística"
        url = job.get("url") or ""

        lines.append(f"## \\[{score}%\\] {md_inline(job.get('title'))} — {md_inline(job.get('company'))}")
        lines.append(
            f"- **Status:** {md_inline(status)} | **Modalidade:** {md_inline(modality)} | "
            f"**Senioridade:** {md_inline(job.get('seniority'))} | "
            f"**Fonte:** {md_inline(job.get('source'))} ({analysis_badge})"
        )
        if job.get("location"):
            lines.append(f"- **Localização:** {md_inline(job['location'])}")
        if job.get("salary"):
            lines.append(f"- **Salário:** {md_inline(job['salary'])}")
        safe_link = md_url(url)
        if safe_link:
            lines.append(f"- **Link:** {safe_link}")
        if job.get("tags"):
            lines.append(f"- **Stack:** {md_inline(', '.join(map(str, job['tags'])))}")
        if job.get("ai_summary"):
            lines.append(f"- **Resumo:** {md_inline(job['ai_summary'])}")
        if job.get("ai_strengths"):
            lines.append(f"- **Pontos fortes:** {md_inline('; '.join(map(str, job['ai_strengths'])))}")
        if job.get("ai_gaps"):
            lines.append(f"- **Gaps / Atenção:** {md_inline('; '.join(map(str, job['ai_gaps'])))}")
        if job.get("ai_cv_tips"):
            lines.append(f"- **Dicas para CV:** {md_inline('; '.join(map(str, job['ai_cv_tips'])))}")
        if job.get("ai_pitch"):
            lines.append(f"- **Mensagem sugerida:** {md_inline(job['ai_pitch'])}")
        if job.get("notes"):
            lines.append(f"- **Notas:** {md_inline(job['notes'])}")
        lines.append("")

    return "\n".join(lines)


def export_csv(jobs: list[dict[str, Any]]) -> str:
    """Gera CSV UTF-8 com BOM compatível com Excel e Google Sheets."""
    buf = io.StringIO()
    buf.write("\ufeff")
    writer = csv.writer(buf)
    writer.writerow(
        [
            "ID",
            "Compatibilidade (%)",
            "Análise",
            "Título",
            "Empresa",
            "Modalidade",
            "Localização",
            "Senioridade",
            "Salário",
            "Status",
            "Fonte",
            "Stack",
            "URL",
            "Resumo",
            "Notas",
        ]
    )
    for job in jobs:
        row = [
            job.get("id", ""),
            job.get("match_score", 0),
            job.get("analysis_source", ""),
            job.get("title", ""),
            job.get("company", ""),
            modality_label(job.get("modality", ""), job.get("location", "")),
            job.get("location", ""),
            job.get("seniority", ""),
            job.get("salary", ""),
            _STATUS_LABELS.get(job.get("status", ""), job.get("status", "")),
            job.get("source", ""),
            ", ".join(job.get("tags") or []),
            job.get("url", ""),
            job.get("ai_summary", ""),
            job.get("notes", ""),
        ]
        writer.writerow([sanitize_csv_cell(cell) for cell in row])
    return buf.getvalue()
