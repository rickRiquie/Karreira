"""Conector para o portal público de busca da Gupy (SSR Next.js)."""

from __future__ import annotations

import json
import re
from typing import Any
from urllib.parse import quote

from job_agent.config import AppSettings
from job_agent.models import RawJob, SourceResult
from job_agent.search_plan import MAX_REQUESTS, build_search_plan
from job_agent.sources.base import (
    MAX_HTTP_RESPONSE_BYTES,
    JobSource,
    SourceFetchError,
    http_get_text,
    iter_tag_blocks,
    strip_html,
)

GUPY_SEARCH_URL_TEMPLATE = "https://portal.gupy.io/job-search/term={term}"

_NEXT_DATA_OPEN_RE = re.compile(
    r'<script\b[^<>]{0,500}\bid=["\']__NEXT_DATA__["\'][^<>]{0,500}>',
    re.IGNORECASE,
)

_BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
}


def extract_gupy_next_data_jobs(html: str) -> list[dict[str, Any]]:
    """Extrai lista de vagas do JSON __NEXT_DATA__ embutido no HTML da Gupy."""
    blocks = iter_tag_blocks(
        html or "",
        _NEXT_DATA_OPEN_RE,
        "</script>",
        max_block_chars=MAX_HTTP_RESPONSE_BYTES,
        max_blocks=1,
    )
    if not blocks:
        raise SourceFetchError(
            "Payload __NEXT_DATA__ não encontrado na página de busca da Gupy."
        )
    try:
        payload = json.loads(blocks[0][1])
    except json.JSONDecodeError as exc:
        raise SourceFetchError(
            f"JSON inválido no bloco __NEXT_DATA__ da Gupy: {exc}"
        ) from exc

    page_props = (payload.get("props") or {}).get("pageProps") or {}
    job_list = page_props.get("initialJobList") or {}
    items = job_list.get("data")
    if items is None:
        items = job_list.get("results") or []
    if not isinstance(items, list):
        return []
    return [item for item in items if isinstance(item, dict)]


def _parse_gupy_item(item: dict[str, Any]) -> RawJob | None:
    vacancy_type = str(item.get("type") or "").strip().lower()
    if vacancy_type == "vacancy_type_talent_pool":
        return None

    title = str(item.get("name") or item.get("jobName") or "").strip()
    if not title:
        return None

    company = str(
        item.get("careerPageName")
        or item.get("companyName")
        or "Empresa via Gupy"
    ).strip()

    job_url = str(item.get("jobUrl") or item.get("url") or "").strip()
    city = str(item.get("city") or item.get("addressCity") or "").strip()
    state = str(item.get("state") or item.get("addressState") or "").strip()

    location_parts = [p for p in (city, state) if p]
    location = " - ".join(location_parts)

    is_remote_raw = item.get("isRemoteWork")
    workplace_type = str(item.get("workplaceType") or "").strip().lower()

    is_remote_hint: bool | None = None
    modality_hint = ""
    if is_remote_raw is True or workplace_type == "remote":
        is_remote_hint = True
        modality_hint = "remoto"
    elif workplace_type == "hybrid":
        is_remote_hint = False if is_remote_raw is False else None
        modality_hint = "hibrido"
    elif workplace_type in ("on-site", "onsite", "presential"):
        is_remote_hint = False
        modality_hint = "presencial"
    elif is_remote_raw is False:
        is_remote_hint = False

    if is_remote_hint and not location:
        location = "Remoto"

    seniority_hint = "estagio" if vacancy_type == "vacancy_type_internship" else ""

    raw_desc = str(item.get("description") or "")
    description = strip_html(raw_desc)
    published_at = str(item.get("publishedDate") or item.get("createdAt") or "").strip()
    ext_id = str(item.get("id") or "")

    return RawJob(
        source="gupy",
        title=title,
        company=company,
        url=job_url,
        location=location,
        city=city,
        state=state,
        is_remote_hint=is_remote_hint,
        modality_hint=modality_hint,
        seniority_hint=seniority_hint,
        description=description,
        published_at=published_at,
        external_id=ext_id,
    )


class GupyJobSource(JobSource):
    """Busca vagas abertas no portal público da Gupy."""

    name = "gupy"

    def __init__(self, limit_per_query: int = 20) -> None:
        self.limit_per_query = limit_per_query

    def fetch(
        self, queries: list[str], profile: dict[str, Any], settings: AppSettings
    ) -> SourceResult:
        search_terms = list(build_search_plan(profile, queries).terms[: MAX_REQUESTS["gupy"]])
        seen_keys: set[str] = set()
        collected: list[RawJob] = []
        errors: list[str] = []

        for term in search_terms:
            encoded_term = quote(term.strip(), safe="")
            url = GUPY_SEARCH_URL_TEMPLATE.format(term=encoded_term)
            try:
                html = http_get_text(url, headers=_BROWSER_HEADERS, timeout=20)
                items = extract_gupy_next_data_jobs(html)
            except SourceFetchError as exc:
                errors.append(f"Gupy ({term}): {exc}")
                continue

            for item in items[: self.limit_per_query]:
                job = _parse_gupy_item(item)
                if job is None:
                    continue
                dedup_key = job.external_id or job.url or f"{job.company}|{job.title}"
                if dedup_key in seen_keys:
                    continue
                seen_keys.add(dedup_key)
                collected.append(job)

        err_msg = "; ".join(errors) if (errors and not collected) else ""
        return SourceResult(source=self.name, jobs=collected, error=err_msg)
