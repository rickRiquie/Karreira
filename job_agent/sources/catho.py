"""Conector para o portal público de busca da Catho."""

from __future__ import annotations

import html
import json
import re
import time
from typing import Any
from urllib.parse import urlsplit

from job_agent.config import AppSettings
from job_agent.filters import detect_seniority
from job_agent.models import RawJob, SourceResult
from job_agent.search_plan import MAX_REQUESTS, build_search_plan, slugify_term
from job_agent.sources.base import (
    JobSource,
    SourceFetchError,
    http_get_text,
    iter_tag_blocks,
    strip_html,
)

CATHO_BASE = "https://www.catho.com.br/vagas/"

_BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
}

_ARTICLE_OPEN_RE = re.compile(r"<article\b[^<>]{0,500}>", re.IGNORECASE)
_TITLE_LINK_RE = re.compile(
    r'<h2\b[^<>]{0,300}\btitle_offer\b[^<>]{0,300}>[\s\S]{0,1000}?<a\b[^<>]{0,400}\bhref=["\']([^"\'<>]+)["\'][^<>]{0,300}>([\s\S]{0,500}?)</a>',
    re.IGNORECASE,
)
_COMPANY_RE = re.compile(
    r'<p\b[^<>]{0,300}\bmb-2\b[^<>]{0,300}>[\s\S]{0,300}?<span\b[^<>]{0,300}>([\s\S]{0,300}?)</span>',
    re.IGNORECASE,
)
_LOCATION_RE = re.compile(
    r'<span\b[^<>]{0,300}\bi_job_location\b[^<>]{0,300}>[\s\S]{0,200}?</span>([\s\S]{0,500}?)</p>',
    re.IGNORECASE,
)
_SALARY_RE = re.compile(
    r'<span\b[^<>]{0,300}\bi_salary\b[^<>]{0,300}>[\s\S]{0,200}?</span>([\s\S]{0,500}?)</p>',
    re.IGNORECASE,
)
_STRONG_RE = re.compile(r"<strong\b[^<>]{0,200}>([\s\S]{0,300}?)</strong>", re.IGNORECASE)
_TAG_DATE_RE = re.compile(
    r'<span\b[^<>]{0,300}\btag\b[^<>]{0,300}>([\s\S]{0,200}?)</span>',
    re.IGNORECASE,
)
_LD_JSON_OPEN_RE = re.compile(
    r'<script\b[^<>]{0,400}\btype=["\']application/ld\+json["\'][^<>]{0,400}>',
    re.IGNORECASE,
)


def _normalize_catho_url(raw_href: str) -> str:
    href = html.unescape(raw_href or "").strip()
    if not href or href.startswith("//"):
        return ""
    if href.startswith(("http://", "https://")):
        return href
    if href.startswith("/"):
        return f"https://www.catho.com.br{href}"
    return f"https://www.catho.com.br/{href}"


def _is_allowed_catho_detail_url(url: str) -> bool:
    """Garante que o fetch de detalhe da Catho nunca acesse hosts fora de catho.com.br."""
    try:
        parsed = urlsplit((url or "").strip())
    except ValueError:
        return False
    if parsed.scheme.lower() != "https" or parsed.username or parsed.password:
        return False
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    return host == "catho.com.br" or host.endswith(".catho.com.br")


def catho_urls(plan) -> list[tuple[str, bool | None, str]]:
    """Monta URLs da Catho (home office primeiro quando remoto estiver ativo), respeitando o teto."""
    slugs = [slug for slug in (slugify_term(t) for t in plan.terms) if len(slug) >= 2]
    entries: list[tuple[str, bool | None, str]] = []
    seen: set[str] = set()
    for slug in slugs:
        candidates: list[tuple[str, bool | None, str]] = []
        if plan.allow_remote_brazil:
            candidates.append((f"{CATHO_BASE}{slug}/?work_model=home_office", True, "remoto"))
        candidates.append((f"{CATHO_BASE}{slug}/", None, ""))
        for url, remote_hint, mod_hint in candidates:
            if url in seen:
                continue
            seen.add(url)
            entries.append((url, remote_hint, mod_hint))
            if len(entries) >= MAX_REQUESTS["catho"]:
                return entries
    return entries


def parse_catho_html(
    raw_html: str, is_remote_hint: bool | None = None, modality_hint: str = ""
) -> list[RawJob]:
    """Extrai cards de vagas dos blocos <article> da busca da Catho."""
    jobs: list[RawJob] = []
    seen_urls: set[str] = set()

    for _m, block in iter_tag_blocks(raw_html or "", _ARTICLE_OPEN_RE, "</article>"):
        title_m = _TITLE_LINK_RE.search(block)
        if not title_m:
            continue

        job_url = _normalize_catho_url(title_m.group(1))
        title = strip_html(title_m.group(2)).strip()
        if not job_url or not title or job_url in seen_urls:
            continue
        seen_urls.add(job_url)

        id_m = re.search(r"/(\d+)(?:/?$)", job_url.split("?", 1)[0])
        ext_id = id_m.group(1) if id_m else ""

        company_m = _COMPANY_RE.search(block)
        company = strip_html(company_m.group(1)).strip() if company_m else ""
        if not company:
            company = "Empresa via Catho"

        loc_m = _LOCATION_RE.search(block)
        location = ""
        if loc_m:
            raw_loc = strip_html(loc_m.group(1)).strip()
            location = re.sub(r"^\d+\s+vagas?\s*[-–—]\s*", "", raw_loc, flags=re.IGNORECASE).strip()

        item_remote = is_remote_hint
        item_modality = modality_hint
        loc_low = location.lower()
        if "home office" in loc_low or "remot" in loc_low:
            item_remote = True
            item_modality = "remoto"
        elif "híbrido" in loc_low or "hibrido" in loc_low:
            item_remote = False
            item_modality = "hibrido"
        elif "presencial" in loc_low:
            item_remote = False
            item_modality = "presencial"

        salary = ""
        sal_m = _SALARY_RE.search(block)
        if sal_m:
            sal_html = sal_m.group(1)
            strong_m = _STRONG_RE.search(sal_html)
            sal_text = strip_html(strong_m.group(1) if strong_m else sal_html).strip()
            if sal_text and "combinar" not in sal_text.lower():
                salary = sal_text

        date_m = _TAG_DATE_RE.search(block)
        published_at = strip_html(date_m.group(1)).strip() if date_m else ""

        jobs.append(
            RawJob(
                source="catho",
                title=title,
                company=company,
                url=job_url,
                location=location,
                is_remote_hint=item_remote,
                modality_hint=item_modality,
                salary=salary,
                description=f"{title} — {company} ({location or 'Brasil'})",
                published_at=published_at,
                external_id=ext_id,
            )
        )

    return jobs


def parse_catho_detail_ld_json(raw_html: str) -> dict[str, Any]:
    """Extrai metadados estruturados (JobPosting LD+JSON) da página de detalhe da Catho."""
    for _m, raw_ld in iter_tag_blocks(
        raw_html or "", _LD_JSON_OPEN_RE, "</script>", max_block_chars=262144, max_blocks=30
    ):
        try:
            payload = json.loads(raw_ld.strip())
        except json.JSONDecodeError:
            continue
        candidates = payload if isinstance(payload, list) else [payload]
        for entry in candidates:
            if not isinstance(entry, dict):
                continue
            ld_type = entry.get("@type")
            is_job = ld_type == "JobPosting" or (isinstance(ld_type, list) and "JobPosting" in ld_type)
            if not is_job:
                continue
            desc = strip_html(str(entry.get("description") or "")).strip()
            date_posted = str(entry.get("datePosted") or "").strip()
            loc_type = str(entry.get("jobLocationType") or "").strip().upper()
            org = entry.get("hiringOrganization")
            company = str(org.get("name") or "").strip() if isinstance(org, dict) else ""
            return {
                "description": desc,
                "published_at": date_posted,
                "is_remote": loc_type == "TELECOMMUTE",
                "company": company,
            }
    return {}


class CathoJobSource(JobSource):
    """Coleta vagas públicas do portal Catho."""

    name = "catho"

    def __init__(self, delay_seconds: float = 0.8, max_details: int = 6) -> None:
        self.delay_seconds = delay_seconds
        self.max_details = max_details

    def fetch(
        self, queries: list[str], profile: dict[str, Any], settings: AppSettings
    ) -> SourceResult:
        plan = build_search_plan(profile, queries)
        seen_keys: set[str] = set()
        collected: list[RawJob] = []
        errors: list[str] = []

        for url, remote_hint, mod_hint in catho_urls(plan):
            try:
                raw_html = http_get_text(url, headers=_BROWSER_HEADERS, timeout=20)
            except SourceFetchError as exc:
                errors.append(f"Catho: {exc}")
                continue

            for job in parse_catho_html(
                raw_html,
                is_remote_hint=remote_hint,
                modality_hint=mod_hint,
            ):
                key = job.external_id or job.url or f"{job.company}|{job.title}"
                if key in seen_keys:
                    continue
                seen_keys.add(key)
                collected.append(job)

        details_fetched = 0
        for job in collected:
            if details_fetched >= self.max_details:
                break
            if not _is_allowed_catho_detail_url(job.url):
                continue
            level = detect_seniority(job.title)
            if level != "nao_informado" and plan.levels and level not in plan.levels:
                continue
            if details_fetched > 0 and self.delay_seconds > 0:
                time.sleep(self.delay_seconds)
            try:
                detail_html = http_get_text(job.url, headers=_BROWSER_HEADERS, timeout=15)
            except SourceFetchError:
                continue
            detail = parse_catho_detail_ld_json(detail_html)
            if detail.get("description"):
                job.description = detail["description"]
            if detail.get("published_at"):
                job.published_at = detail["published_at"]
            if detail.get("company") and job.company == "Empresa via Catho":
                job.company = detail["company"]
            if detail.get("is_remote"):
                job.is_remote_hint = True
                job.modality_hint = "remoto"
            details_fetched += 1

        err_msg = "; ".join(errors) if (errors and not collected) else ""
        return SourceResult(source=self.name, jobs=collected, error=err_msg)
