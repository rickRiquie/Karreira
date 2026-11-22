"""Conector para a busca pública (guest) de vagas do LinkedIn."""

from __future__ import annotations

import html
import re
import time
from typing import Any
from urllib.parse import urlencode

from job_agent.config import AppSettings
from job_agent.models import RawJob, SourceResult
from job_agent.sources.base import JobSource, SourceFetchError, http_get_text, strip_html

LINKEDIN_SEARCH_URL = "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search"
LINKEDIN_DETAIL_URL = "https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/{job_id}"

_BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
}

_CARD_RE = re.compile(r"<li[^>]*>(.*?)</li>", re.DOTALL | re.IGNORECASE)
_URN_ID_RE = re.compile(r"urn:li:jobPosting:(\d+)")
_LINK_RE = re.compile(
    r'<a[^>]+class="[^"]*base-card__full-link[^"]*"[^>]+href="([^"]+)"',
    re.DOTALL | re.IGNORECASE,
)
_TITLE_RE = re.compile(
    r'<h3[^>]+class="[^"]*base-search-card__title[^"]*"[^>]*>(.*?)</h3>',
    re.DOTALL | re.IGNORECASE,
)
_COMPANY_RE = re.compile(
    r'<h4[^>]+class="[^"]*base-search-card__subtitle[^"]*"[^>]*>(.*?)</h4>',
    re.DOTALL | re.IGNORECASE,
)
_LOCATION_RE = re.compile(
    r'<span[^>]+class="[^"]*job-search-card__location[^"]*"[^>]*>(.*?)</span>',
    re.DOTALL | re.IGNORECASE,
)
_TIME_RE = re.compile(r'<time[^>]+datetime="([^"]+)"', re.IGNORECASE)
_DETAIL_MARKUP_RE = re.compile(
    r'class="[^"]*show-more-less-html__markup[^"]*"[^>]*>(.*?)</div>',
    re.DOTALL | re.IGNORECASE,
)


def parse_linkedin_search_html(
    raw_html: str, is_remote_hint: bool | None = None, modality_hint: str = ""
) -> list[RawJob]:
    """Extrai cards de vagas do HTML retornado pelo endpoint guest do LinkedIn."""
    jobs: list[RawJob] = []
    for block in _CARD_RE.findall(raw_html or ""):
        title_m = _TITLE_RE.search(block)
        if not title_m:
            continue
        title = strip_html(title_m.group(1)).strip()
        if not title:
            continue

        company_m = _COMPANY_RE.search(block)
        company = strip_html(company_m.group(1)).strip() if company_m else "Empresa via LinkedIn"

        loc_m = _LOCATION_RE.search(block)
        location = strip_html(loc_m.group(1)).strip() if loc_m else ""

        link_m = _LINK_RE.search(block)
        raw_url = html.unescape(link_m.group(1)).strip() if link_m else ""
        clean_url = raw_url.split("?", 1)[0] if "linkedin.com/jobs/view/" in raw_url else raw_url

        urn_m = _URN_ID_RE.search(block)
        job_id = urn_m.group(1) if urn_m else ""
        if not job_id and clean_url:
            id_m = re.search(r"-(\d+)(?:/?$)", clean_url)
            if id_m:
                job_id = id_m.group(1)

        time_m = _TIME_RE.search(block)
        published_at = time_m.group(1).strip() if time_m else ""

        jobs.append(
            RawJob(
                source="linkedin",
                title=title,
                company=company or "Empresa via LinkedIn",
                url=clean_url,
                location=location,
                is_remote_hint=is_remote_hint,
                modality_hint=modality_hint,
                description=f"{title} — {company} ({location or 'Brasil'})",
                published_at=published_at,
                external_id=job_id,
            )
        )
    return jobs


def parse_linkedin_detail_html(raw_html: str) -> str:
    """Extrai a descrição completa do HTML de detalhe do LinkedIn."""
    match = _DETAIL_MARKUP_RE.search(raw_html or "")
    if not match:
        return ""
    return strip_html(match.group(1)).strip()


class LinkedInJobSource(JobSource):
    """Coleta vagas júnior públicas do LinkedIn Brasil (Remoto e Santos-SP)."""

    name = "linkedin"

    def __init__(self, delay_seconds: float = 1.4, max_details: int = 8) -> None:
        self.delay_seconds = delay_seconds
        self.max_details = max_details

    def fetch(
        self, queries: list[str], profile: dict[str, Any], settings: AppSettings
    ) -> SourceResult:
        search_specs = [
            {
                "keywords": "Desenvolvedor Node.js Junior",
                "location": "Brasil",
                "geoId": "106057199",
                "f_E": "2",
                "f_WT": "2",
                "f_TPR": "r2592000",
                "start": "0",
                "_remote": True,
                "_modality": "remoto",
            },
            {
                "keywords": "Backend TypeScript Junior",
                "location": "Brasil",
                "geoId": "106057199",
                "f_E": "2",
                "f_WT": "2",
                "f_TPR": "r2592000",
                "start": "0",
                "_remote": True,
                "_modality": "remoto",
            },
            {
                "keywords": "Desenvolvedor Junior",
                "location": "Santos, São Paulo, Brasil",
                "f_E": "2",
                "f_TPR": "r2592000",
                "start": "0",
                "_remote": None,
                "_modality": "",
            },
        ]

        seen_keys: set[str] = set()
        collected: list[RawJob] = []
        errors: list[str] = []

        for idx, spec in enumerate(search_specs):
            if idx > 0 and self.delay_seconds > 0:
                time.sleep(self.delay_seconds)

            is_remote_hint = spec.pop("_remote")
            modality_hint = spec.pop("_modality")
            url = f"{LINKEDIN_SEARCH_URL}?{urlencode(spec)}"

            try:
                raw_html = http_get_text(url, headers=_BROWSER_HEADERS, timeout=18)
            except SourceFetchError as exc:
                errors.append(f"LinkedIn: {exc}")
                continue

            parsed = parse_linkedin_search_html(
                raw_html,
                is_remote_hint=is_remote_hint,
                modality_hint=modality_hint,
            )
            for job in parsed:
                key = job.external_id or job.url or f"{job.company}|{job.title}"
                if key in seen_keys:
                    continue
                seen_keys.add(key)
                collected.append(job)

        # Enriquece descrição para as primeiras vagas promissoras
        details_fetched = 0
        for job in collected:
            if details_fetched >= self.max_details:
                break
            if not job.external_id:
                continue
            title_low = job.title.lower()
            if any(skip in title_low for skip in ("senior", "sênior", "staff", "lead", "estagio", "estágio", "java ", "c#", ".net", "php")):
                continue
            if details_fetched > 0 and self.delay_seconds > 0:
                time.sleep(min(1.0, self.delay_seconds))
            detail_url = LINKEDIN_DETAIL_URL.format(job_id=job.external_id)
            try:
                detail_html = http_get_text(detail_url, headers=_BROWSER_HEADERS, timeout=15)
                desc = parse_linkedin_detail_html(detail_html)
                if desc:
                    job.description = desc
                details_fetched += 1
            except SourceFetchError:
                # Mantém resumo do card se o detalhe sofrer rate-limit
                continue

        err_msg = "; ".join(errors) if (errors and not collected) else ""
        return SourceResult(source=self.name, jobs=collected, error=err_msg)
