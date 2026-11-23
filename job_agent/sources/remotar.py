"""Conector para a API pública de vagas remotas da Remotar."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlencode

from job_agent.config import AppSettings
from job_agent.models import RawJob, SourceResult
from job_agent.search_plan import MAX_REQUESTS, build_search_plan
from job_agent.sources.base import JobSource, SourceFetchError, http_get_json, strip_html

REMOTAR_API_URL = "https://api.remotar.com.br/jobs"

_LEADING_EMOJI_RE = re.compile(r"^[^\wÀ-ÿ0-9]+", re.UNICODE)


def remotar_urls(plan) -> list[str]:
    """Monta URLs da API JSON da Remotar limitadas ao teto configurado."""
    return [
        f"{REMOTAR_API_URL}?{urlencode({'search': term, 'per_page': 25})}"
        for term in plan.terms[: MAX_REQUESTS["remotar"]]
    ]


def _format_amount(cents: float) -> str:
    reais = cents / 100.0
    if reais.is_integer():
        return f"{int(reais):,}".replace(",", ".")
    return f"{reais:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def _format_remotar_salary(job_salary: Any) -> str:
    """Converte jobSalary (valores em centavos na API Remotar) para texto legível."""
    if not isinstance(job_salary, dict):
        return ""
    sal_type = str(job_salary.get("type") or "").strip().lower()
    if sal_type == "uninformed":
        return ""
    try:
        raw_from = float(job_salary.get("from") or 0)
    except (TypeError, ValueError):
        raw_from = 0.0
    try:
        raw_to = float(job_salary.get("to") or 0)
    except (TypeError, ValueError):
        raw_to = 0.0

    if raw_from <= 0 and raw_to <= 0:
        return ""

    currency = str(job_salary.get("currency") or "BRL").strip().upper() or "BRL"
    prefix = "R$" if currency == "BRL" else currency

    if raw_from > 0 and raw_to > 0 and raw_from != raw_to:
        low, high = min(raw_from, raw_to), max(raw_from, raw_to)
        return f"{prefix} {_format_amount(low)} - {prefix} {_format_amount(high)}"
    val = raw_from if raw_from > 0 else raw_to
    return f"{prefix} {_format_amount(val)}"


def _clean_tag_label(raw_name: str) -> str:
    return _LEADING_EMOJI_RE.sub("", (raw_name or "").strip()).strip()


def _infer_seniority_from_labels(labels: list[str]) -> str:
    for label in labels:
        low = label.lower()
        if any(tok in low for tok in ("estágio", "estagio")):
            return label
        if any(tok in low for tok in ("júnior", "junior")):
            return label
        if "pleno" in low:
            return label
        if any(tok in low for tok in ("sênior", "senior")):
            return label
        if any(tok in low for tok in ("liderança", "lideranca", "lead")):
            return label
    return ""


def parse_remotar_payload(payload: Any) -> list[RawJob]:
    """Extrai vagas ativas da resposta JSON da API da Remotar."""
    items = payload.get("data") if isinstance(payload, dict) else payload
    if not isinstance(items, list):
        return []

    jobs: list[RawJob] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        if item.get("expired") is True or item.get("active") is False:
            continue

        title = str(item.get("title") or "").strip()
        if not title:
            continue

        comp_obj = item.get("company")
        comp_obj_name = str(comp_obj.get("name") or "").strip() if isinstance(comp_obj, dict) else ""
        company = str(item.get("companyDisplayName") or "").strip() or comp_obj_name or "Empresa via Remotar"

        ext_id = str(item.get("id") or "").strip()
        ext_link = str(item.get("externalLink") or "").strip()
        if ext_link.startswith(("http://", "https://")):
            job_url = ext_link
        elif ext_id:
            job_url = f"https://remotar.com.br/job/{ext_id}"
        else:
            job_url = ""

        labels: list[str] = []
        seen_labels: set[str] = set()
        for entry in item.get("jobTags") or []:
            if not isinstance(entry, dict):
                continue
            tag = entry.get("tag")
            if not isinstance(tag, dict):
                continue
            cleaned = _clean_tag_label(str(tag.get("name") or ""))
            if cleaned and cleaned not in seen_labels:
                seen_labels.add(cleaned)
                labels.append(cleaned)
        for entry in item.get("jobCategories") or []:
            if not isinstance(entry, dict):
                continue
            cat = entry.get("category")
            if not isinstance(cat, dict):
                continue
            cleaned = _clean_tag_label(str(cat.get("name") or ""))
            if cleaned and cleaned not in seen_labels:
                seen_labels.add(cleaned)
                labels.append(cleaned)

        is_intl = any("internacional" in lb.lower() for lb in labels)
        city = str(item.get("city") or "").strip()
        state = str(item.get("state") or "").strip()
        if is_intl:
            modality_hint = "remoto_internacional"
            location = "Remoto (Internacional)"
        else:
            modality_hint = "remoto"
            place = " - ".join(p for p in (city, state) if p)
            location = place or "Remoto - Brasil"

        desc_parts: list[str] = []
        subtitle = str(item.get("subtitle") or "").strip()
        if subtitle:
            desc_parts.append(subtitle)
        body = strip_html(str(item.get("description") or "")).strip()
        if body:
            desc_parts.append(body)
        req_lines: list[str] = []
        for req in item.get("jobRequirements") or []:
            if isinstance(req, dict):
                req_txt = strip_html(str(req.get("description") or req.get("name") or "")).strip()
            else:
                req_txt = strip_html(str(req or "")).strip()
            if req_txt:
                req_lines.append(req_txt)
        if req_lines:
            desc_parts.append("Requisitos: " + "; ".join(req_lines))

        jobs.append(
            RawJob(
                source="remotar",
                title=title,
                company=company,
                url=job_url,
                location=location,
                city=city,
                state=state,
                is_remote_hint=True,
                modality_hint=modality_hint,
                seniority_hint=_infer_seniority_from_labels(labels),
                salary=_format_remotar_salary(item.get("jobSalary")),
                description="\n".join(desc_parts) or f"{title} — {company} ({location})",
                published_at=str(item.get("createdAt") or "").strip(),
                labels=labels,
                external_id=ext_id,
            )
        )

    return jobs


class RemotarJobSource(JobSource):
    """Coleta vagas 100% remotas via API pública da Remotar."""

    name = "remotar"

    def fetch(
        self, queries: list[str], profile: dict[str, Any], settings: AppSettings
    ) -> SourceResult:
        seen_keys: set[str] = set()
        collected: list[RawJob] = []
        errors: list[str] = []

        for url in remotar_urls(build_search_plan(profile, queries)):
            try:
                payload = http_get_json(url, timeout=20)
            except SourceFetchError as exc:
                errors.append(f"Remotar: {exc}")
                continue

            for job in parse_remotar_payload(payload):
                key = job.external_id or job.url or f"{job.company}|{job.title}"
                if key in seen_keys:
                    continue
                seen_keys.add(key)
                collected.append(job)

        err_msg = "; ".join(errors) if (errors and not collected) else ""
        return SourceResult(source=self.name, jobs=collected, error=err_msg)
