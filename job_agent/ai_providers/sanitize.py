"""Higiene de entrada e saída dos modelos, idêntica para todos os provedores de IA."""

from __future__ import annotations

import json
import os
import re
import unicodedata
from typing import Any

from job_agent.ai_providers.base import AIProviderError
from job_agent.models import JobAnalysis
from job_agent.salary_estimator import sanitize_gemini_salary_estimate

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_UNTRUSTED_TAG_RE = re.compile(
    r"</?\s*(?:untrusted_job_data|untrusted_resume|system_instruction)\b[^>]*>", re.IGNORECASE
)
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}")
# Chaves: Anthropic (sk-ant-), OpenAI (sk-proj-/sk-svcacct-/sk-admin- e sk- legado, >= 20 caracteres e com
# ao menos um dígito, para não pegar palavras hifenizadas), Google, GitHub e Slack.
_TOKEN_RE = re.compile(
    r"(?<![\w-])sk-ant-[\w-]+"
    r"|(?<![\w-])sk-(?:proj|svcacct|admin)-[\w-]{20,}"
    r"|(?<![\w-])sk-(?=[\w-]*\d)[\w-]{20,}"
    r"|AIza[\w-]{20,}|gh[pousr]_\w+|xox[abp]-[\w-]+"
)
_HTML_TAG_RE = re.compile(r"<[^<>]*>")


def _strip_format_chars(text: str) -> str:
    """Remove a categoria Unicode Cf (zero-width, bidi etc.), que pode esconder delimitadores."""
    return "".join(ch for ch in text if unicodedata.category(ch) != "Cf")


def sanitize_untrusted_prompt_text(value: Any, max_len: int = 6000) -> str:
    """Limpa texto externo e neutraliza delimitadores para conter Prompt Injection."""
    text = str(value or "")
    text = _CONTROL_CHARS_RE.sub("", text)
    text = _strip_format_chars(text)
    text = _UNTRUSTED_TAG_RE.sub("[tag_removida]", text)
    return text.strip()[:max_len]


def _clean_model_text(value: Any, max_len: int) -> str:
    """Saída do modelo também é não confiável: remove controles, Cf e limita tamanho."""
    if value is None or isinstance(value, (dict, list)):
        return ""
    # Corte prévio limita o custo do regex; depois remove controles, categoria Cf e qualquer tag HTML literal.
    text = _CONTROL_CHARS_RE.sub("", str(value)[: max_len * 2])
    text = _strip_format_chars(text)
    text = _HTML_TAG_RE.sub("", text)
    return text.strip()[:max_len]


def _clean_model_list(value: Any, max_items: int, max_len: int = 400) -> list[str]:
    if not isinstance(value, list):
        return []
    cleaned = (_clean_model_text(item, max_len) for item in value[: max_items * 2])
    return [item for item in cleaned if item][:max_items]


def _coerce_match_score(value: Any) -> int:
    """Converte match_score do modelo (int, float, '85', '85%') em inteiro 0..100."""
    if isinstance(value, bool):
        raise AIProviderError("match_score inválido na resposta do modelo.", kind="invalid_output")
    if isinstance(value, int):
        return max(0, min(100, value))
    if isinstance(value, float):
        if value != value or value in (float("inf"), float("-inf")):  # NaN/infinito
            raise AIProviderError("match_score inválido na resposta do modelo.", kind="invalid_output")
        return max(0, min(100, int(value)))
    if isinstance(value, str):
        match = re.search(r"\d{1,3}", value)
        if match:
            return max(0, min(100, int(match.group(0))))
    raise AIProviderError(
        "match_score ausente ou não numérico na resposta do modelo.", kind="invalid_output"
    )


def extract_json_from_text(text: str) -> Any:
    """Extrai JSON de resposta textual, tolerando blocos markdown ```json```."""
    raw = (text or "").strip()
    if not raw:
        raise ValueError("Resposta vazia do modelo")

    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        pass

    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", raw, re.IGNORECASE)
    if fence_match:
        candidate = fence_match.group(1).strip()
        try:
            return json.loads(candidate)
        except json.JSONDecodeError:
            pass

    for open_ch, close_ch in (("[", "]"), ("{", "}")):
        start = raw.find(open_ch)
        end = raw.rfind(close_ch)
        if start != -1 and end > start:
            try:
                return json.loads(raw[start : end + 1])
            except json.JSONDecodeError:
                pass

    raise ValueError("Não foi possível extrair JSON válido da resposta do modelo")


def parse_job_analysis(parsed: Any, analysis_source: str) -> JobAnalysis:
    """Valida a saída (não confiável) do modelo com os mesmos filtros para qualquer provedor."""
    if not isinstance(parsed, dict):
        raise AIProviderError("Resposta JSON inesperada ao avaliar vaga.", kind="invalid_output")
    return JobAnalysis(
        match_score=_coerce_match_score(parsed.get("match_score")),
        analysis_source=analysis_source,
        summary=_clean_model_text(parsed.get("summary"), 1500),
        strengths=_clean_model_list(parsed.get("strengths"), 6),
        gaps=_clean_model_list(parsed.get("gaps"), 5),
        cv_tips=_clean_model_list(parsed.get("cv_tips"), 4),
        pitch=_clean_model_text(parsed.get("pitch"), 1500),
        salary_estimate=sanitize_gemini_salary_estimate(parsed.get("salary_estimate")),
    )


def normalize_extracted_profile(parsed: Any) -> dict[str, Any]:
    """Converte a lista de idiomas em dict; quem chama ainda passa por resume_import.clean_proposal."""
    if not isinstance(parsed, dict):
        raise AIProviderError("Resposta JSON inesperada ao ler o currículo.", kind="invalid_output")
    languages: dict[str, str] = {}
    raw_langs = parsed.get("languages")
    if isinstance(raw_langs, list):
        for item in raw_langs:
            if isinstance(item, dict) and item.get("language") and item.get("level"):
                languages[str(item["language"])] = str(item["level"])
    elif isinstance(raw_langs, dict):
        languages = {str(k): str(v) for k, v in raw_langs.items()}
    parsed["languages"] = languages
    return parsed


def redact_provider_message(text: Any, *secrets: str, max_len: int = 500) -> str:
    """Erro de ferramenta externa: remove controles, e-mails e segredos; limita tamanho."""
    from job_agent.config import redact_secrets

    clean = _CONTROL_CHARS_RE.sub(" ", str(text or "")[: max_len * 4])
    clean = _EMAIL_RE.sub("[e-mail]", clean)
    clean = _TOKEN_RE.sub("[token]", clean)
    home = os.path.expanduser("~")
    if home and home not in ("/", "~") and len(home) > 1:
        # Só troca o home inteiro (seguido de "/" ou fim de palavra): /home/rickzz não vira ~z.
        clean = re.sub(re.escape(home.rstrip("/")) + r"(?=/|\b|$)(?![\w.-])", "~", clean)
    clean = redact_secrets(clean, *secrets)
    return " ".join(clean.split())[:max_len]
