"""Conector para vagas públicas do portal 99jobs."""

from __future__ import annotations

import html
import re
from typing import Any
from urllib.parse import urlencode

from job_agent.config import AppSettings
from job_agent.models import RawJob, SourceResult
from job_agent.search_plan import MAX_REQUESTS, build_search_plan
from job_agent.sources.base import (
    JobSource,
    SourceFetchError,
    http_get_text,
    iter_tag_blocks,
    strip_html,
)

JOBS99_SEARCH_URL = "https://99jobs.com/opportunities/filtered_search"

_BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
}

_A_OPEN_RE = re.compile(r"<a\b([^<>]{0,1000})>", re.IGNORECASE)
_OPP_CARD_CLASS_RE = re.compile(
    r'\bclass=["\'][^"\'<>]{0,300}\bopportunity-card\b',
    re.IGNORECASE,
)
_HREF_RE = re.compile(r'\bhref=["\']([^"\'<>]+)["\']', re.IGNORECASE)
_H1_RE = re.compile(r"<h1\b[^<>]{0,200}>([\s\S]{0,400}?)</h1>", re.IGNORECASE)
_LEVEL_RE = re.compile(
    r'<span\b[^<>]{0,300}\bopportunity-label-level\b[^<>]{0,300}>([\s\S]{0,200}?)</span>',
    re.IGNORECASE,
)
_MODE_RE = re.compile(
    r'<span\b[^<>]{0,300}\bopportunity-label-acting-mode\b[^<>]{0,300}>([\s\S]{0,200}?)</span>',
    re.IGNORECASE,
)
_ADDRESS_RE = re.compile(
    r'<div\b[^<>]{0,300}\bopportunity-address\b[^<>]{0,300}>[\s\S]{0,400}?<p\b[^<>]{0,200}>([\s\S]{0,200}?)</p>',
    re.IGNORECASE,
)
_COMPANY_RE = re.compile(
    r'<div\b[^<>]{0,300}\bopportunity-company-infos\b[^<>]{0,300}>[\s\S]{0,400}?<h2\b[^<>]{0,200}>([\s\S]{0,300}?)</h2>',
    re.IGNORECASE,
)


def jobs99_urls(plan) -> list[str]:
    """Monta URLs de busca no 99jobs respeitando o teto de requisições."""
    return [
        f"{JOBS99_SEARCH_URL}?{urlencode({'search[term]': term})}"
        for term in plan.terms[: MAX_REQUESTS["99jobs"]]
    ]


def _normalize_99jobs_url(raw_href: str) -> str:
    url = html.unescape(raw_href or "").strip()
    if not url or url.startswith("//"):
        return ""
    if url.startswith("/"):
        url = f"https://99jobs.com{url}"
    if "utm_source=" in url:
        url = url.split("?", 1)[0]
    return url


def _split_city_state(location: str) -> tuple[str, str]:
    if "," not in (location or ""):
        return "", ""
    parts = [p.strip() for p in location.split(",") if p.strip()]
    if len(parts) == 2 and len(parts[1]) == 2 and parts[1].isalpha():
        return parts[0], parts[1].upper()
    return "", ""


def parse_99jobs_html(raw_html: str) -> list[RawJob]:
    """Extrai cards de oportunidade da listagem filtrada do 99jobs."""
    jobs: list[RawJob] = []
    seen_urls: set[str] = set()

    for match, inner_html in iter_tag_blocks(raw_html or "", _A_OPEN_RE, "</a>"):
        attrs = match.group(1)
        if not _OPP_CARD_CLASS_RE.search(attrs):
            continue
        href_m = _HREF_RE.search(attrs)
        if not href_m:
            continue
        job_url = _normalize_99jobs_url(href_m.group(1))
        if not job_url or job_url in seen_urls:
            continue

        title_m = _H1_RE.search(inner_html)
        title = " ".join(strip_html(title_m.group(1)).split()) if title_m else ""
        if not title:
            continue
        seen_urls.add(job_url)

        id_m = re.search(r"/(?:vagas|jobs)/(\d+)-", job_url)
        ext_id = id_m.group(1) if id_m else ""

        level_m = _LEVEL_RE.search(inner_html)
        seniority_hint = " ".join(strip_html(level_m.group(1)).split()) if level_m else ""

        mode_m = _MODE_RE.search(inner_html)
        acting_mode = " ".join(strip_html(mode_m.group(1)).split()) if mode_m else ""
        mode_low = acting_mode.lower()

        is_remote_hint: bool | None = None
        modality_hint = ""
        if "remot" in mode_low or "home office" in mode_low:
            is_remote_hint = True
            modality_hint = "remoto"
        elif "híbrid" in mode_low or "hibrid" in mode_low:
            is_remote_hint = False
            modality_hint = "hibrido"
        elif "presencial" in mode_low:
            is_remote_hint = False
            modality_hint = "presencial"

        addr_m = _ADDRESS_RE.search(inner_html)
        location = " ".join(strip_html(addr_m.group(1)).split()) if addr_m else ""
        city, state = _split_city_state(location)

        comp_m = _COMPANY_RE.search(inner_html)
        company = " ".join(strip_html(comp_m.group(1)).split()) if comp_m else ""
        if not company:
            company = "Empresa via 99jobs"

        desc_lines = [f"{title} — {company}"]
        if seniority_hint:
            desc_lines.append(f"Nível: {seniority_hint}")
        if acting_mode:
            desc_lines.append(f"Modalidade: {acting_mode}")
        if location:
            desc_lines.append(f"Localização: {location}")

        jobs.append(
            RawJob(
                source="99jobs",
                title=title,
                company=company,
                url=job_url,
                location=location,
                city=city,
                state=state,
                is_remote_hint=is_remote_hint,
                modality_hint=modality_hint,
                seniority_hint=seniority_hint,
                description="\n".join(desc_lines),
                external_id=ext_id,
            )
        )

    return jobs


class Jobs99JobSource(JobSource):
    """Coleta vagas públicas do portal 99jobs."""

    name = "99jobs"

    def fetch(
        self, queries: list[str], profile: dict[str, Any], settings: AppSettings
    ) -> SourceResult:
        seen_urls: set[str] = set()
        collected: list[RawJob] = []
        errors: list[str] = []

        for url in jobs99_urls(build_search_plan(profile, queries)):
            try:
                raw_html = http_get_text(url, headers=_BROWSER_HEADERS, timeout=20)
            except SourceFetchError as exc:
                errors.append(f"99jobs: {exc}")
                continue

            for job in parse_99jobs_html(raw_html):
                if job.url in seen_urls:
                    continue
                seen_urls.add(job.url)
                collected.append(job)

        err_msg = "; ".join(errors) if (errors and not collected) else ""
        return SourceResult(source=self.name, jobs=collected, error=err_msg)
