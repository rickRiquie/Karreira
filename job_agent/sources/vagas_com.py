"""Conector para vagas públicas do portal Vagas.com.br."""

from __future__ import annotations

import html
import re
from typing import Any

from job_agent.config import AppSettings
from job_agent.models import RawJob, SourceResult
from job_agent.search_plan import MAX_REQUESTS, build_search_plan, slugify_term
from job_agent.sources.base import (
    JobSource,
    SourceFetchError,
    http_get_text,
    iter_tag_blocks,
    strip_html,
)

VAGAS_COM_BASE = "https://www.vagas.com.br/vagas-de-"

_BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "pt-BR,pt;q=0.9",
}

_LI_OPEN_RE = re.compile(r"<li\b([^<>]{0,600})>", re.IGNORECASE)
_VAGA_CLASS_RE = re.compile(r'\bclass=["\'][^"\'<>]{0,300}\bvaga\b', re.IGNORECASE)
_LINK_RE = re.compile(
    r'<a\b[^<>]{0,400}\bclass=["\'][^"\'<>]{0,200}\blink-detalhes-vaga\b[^"\'<>]{0,200}["\'][^<>]{0,400}\bhref=["\']([^"\'<>]+)["\']',
    re.IGNORECASE,
)
_TITLE_ATTR_RE = re.compile(
    r'<a\b[^<>]{0,400}\bclass=["\'][^"\'<>]{0,200}\blink-detalhes-vaga\b[^"\'<>]{0,200}["\'][^<>]{0,400}\btitle=["\']([^"\'<>]+)["\']',
    re.IGNORECASE,
)
_ID_ATTR_RE = re.compile(r'data-id-vaga=["\'](\d+)["\']', re.IGNORECASE)
_COMPANY_RE = re.compile(
    r'<span\b[^<>]{0,300}\bemprVaga\b[^<>]{0,200}>([\s\S]{0,300}?)</span>',
    re.IGNORECASE,
)
_LEVEL_RE = re.compile(
    r'<span\b[^<>]{0,300}\bnivelVaga\b[^<>]{0,200}>([\s\S]{0,200}?)</span>',
    re.IGNORECASE,
)
_LOCAL_RE = re.compile(
    r'<span\b[^<>]{0,300}\bvaga-local\b[^<>]{0,200}>([\s\S]{0,300}?)</span>',
    re.IGNORECASE,
)
_DETAILS_RE = re.compile(
    r'<div\b[^<>]{0,300}\bdetalhes\b[^<>]{0,200}>([\s\S]{0,4000}?)</div>',
    re.IGNORECASE,
)
_DATE_RE = re.compile(
    r'<span\b[^<>]{0,300}\bdata-publicacao\b[^<>]{0,200}>([\s\S]{0,150}?)</span>',
    re.IGNORECASE,
)


def parse_vagas_com_html(raw_html: str) -> list[RawJob]:
    """Extrai vagas do HTML de listagem do Vagas.com.br."""
    jobs: list[RawJob] = []
    seen_urls: set[str] = set()

    for match, block in iter_tag_blocks(raw_html or "", _LI_OPEN_RE, "</li>"):
        if not _VAGA_CLASS_RE.search(match.group(1)):
            continue
        link_m = _LINK_RE.search(block)
        if not link_m:
            continue
        rel_href = html.unescape(link_m.group(1)).strip()
        full_url = (
            rel_href
            if rel_href.startswith("http")
            else f"https://www.vagas.com.br{rel_href}"
        )
        if full_url in seen_urls:
            continue
        seen_urls.add(full_url)

        title_m = _TITLE_ATTR_RE.search(block)
        title = html.unescape(title_m.group(1)).strip() if title_m else strip_html(link_m.group(0)).strip()
        if not title:
            continue

        company_m = _COMPANY_RE.search(block)
        company = strip_html(company_m.group(1)).strip() if company_m else "Empresa via Vagas.com"

        level_m = _LEVEL_RE.search(block)
        seniority_hint = strip_html(level_m.group(1)).strip() if level_m else ""

        loc_m = _LOCAL_RE.search(block)
        location = strip_html(loc_m.group(1)).strip() if loc_m else ""

        det_m = _DETAILS_RE.search(block)
        desc = strip_html(det_m.group(1)).strip() if det_m else ""
        if desc.lower().startswith("descrição:"):
            desc = desc[len("descrição:") :].strip()

        date_m = _DATE_RE.search(block)
        published_at = strip_html(date_m.group(1)).strip() if date_m else ""

        id_m = _ID_ATTR_RE.search(block)
        ext_id = id_m.group(1) if id_m else ""

        combined_loc = f"{location} {title} {desc}".lower()
        is_remote_hint: bool | None = None
        if "100% home" in combined_loc or "home office" in combined_loc or "remoto" in location.lower():
            is_remote_hint = True

        jobs.append(
            RawJob(
                source="vagas_com",
                title=title,
                company=company or "Empresa via Vagas.com",
                url=full_url,
                location=location,
                is_remote_hint=is_remote_hint,
                seniority_hint=seniority_hint,
                description=desc or f"{title} — {company} ({location})",
                published_at=published_at,
                external_id=ext_id,
            )
        )

    return jobs


def vagas_com_urls(plan) -> list[str]:
    """URLs de listagem: um por termo e o primeiro termo na primeira cidade do perfil."""
    slugs = [slug for slug in (slugify_term(t) for t in plan.terms) if len(slug) >= 2]
    city_slug = slugify_term(plan.cities[0]) if plan.cities else ""
    urls: list[str] = []
    for idx, slug in enumerate(slugs):
        urls.append(f"{VAGAS_COM_BASE}{slug}")
        if idx == 0 and len(city_slug) >= 2:
            urls.append(f"{VAGAS_COM_BASE}{slug}-em-{city_slug}")
    return urls[: MAX_REQUESTS["vagas_com"]]


class VagasComJobSource(JobSource):
    """Coleta vagas públicas de tecnologia no portal Vagas.com.br."""

    name = "vagas_com"

    def fetch(
        self, queries: list[str], profile: dict[str, Any], settings: AppSettings
    ) -> SourceResult:
        seen_urls: set[str] = set()
        collected: list[RawJob] = []
        errors: list[str] = []

        for url in vagas_com_urls(build_search_plan(profile, queries)):
            try:
                raw_html = http_get_text(url, headers=_BROWSER_HEADERS, timeout=20)
            except SourceFetchError as exc:
                errors.append(f"Vagas.com: {exc}")
                continue

            for job in parse_vagas_com_html(raw_html):
                if job.url in seen_urls:
                    continue
                seen_urls.add(job.url)
                collected.append(job)

        err_msg = "; ".join(errors) if (errors and not collected) else ""
        return SourceResult(source=self.name, jobs=collected, error=err_msg)
