"""Conector para o portal público de vagas da GeekHunter."""

from __future__ import annotations

import html
import json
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

GEEKHUNTER_JOBS_URL = "https://www.geekhunter.com/pt/vagas"
_LEVEL_TO_GH = {
    "estagio": "intern",
    "junior": "entry",
    "pleno": "mid",
    "senior": "senior",
    "lideranca": "coordinator,manager",
}

_BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
}

_CARD_LI_OPEN_RE = re.compile(
    r'<li\b[^<>]{0,500}\bid=["\']job-([^"\'<>]{1,200})["\'][^<>]{0,500}>',
    re.IGNORECASE,
)
_SVG_RE = re.compile(r"<svg\b[\s\S]{0,16384}?</svg>", re.IGNORECASE)
_H3_LINK_RE = re.compile(
    r'<h3\b[^<>]{0,300}>[\s\S]{0,600}?<a\b[^<>]{0,400}\bhref=["\']([^"\'<>]+)["\'][^<>]{0,300}>([\s\S]{0,500}?)</a>',
    re.IGNORECASE,
)
_P_RE = re.compile(r"<p\b[^<>]{0,300}>([\s\S]{0,4000}?)</p>", re.IGNORECASE)
_LD_JSON_OPEN_RE = re.compile(
    r'<script\b[^<>]{0,400}\btype=["\']application/ld\+json["\'][^<>]{0,400}>',
    re.IGNORECASE,
)

_SENIORITY_TOKENS = frozenset(
    {
        "estágio",
        "estagio",
        "estagiário",
        "estagiario",
        "júnior",
        "junior",
        "pleno",
        "sênior",
        "senior",
        "especialista",
        "tech lead",
        "coordenador",
        "gerente",
    }
)


def _normalize_gh_url(raw_href: str) -> str:
    href = html.unescape(raw_href or "").strip()
    if not href or href.startswith("//"):
        return ""
    if href.startswith(("http://", "https://")):
        return href
    if href.startswith("/"):
        return f"https://www.geekhunter.com{href}"
    return f"https://www.geekhunter.com/{href}"


def _company_from_geekhunter_url(url: str) -> str:
    m = re.search(r"/pt/([^/]+)/jobs/", url or "")
    if not m:
        return "Empresa via GeekHunter"
    slug = m.group(1).strip()
    cleaned = re.sub(r"-\d+$", "", slug).strip("-") or slug
    name = cleaned.replace("-", " ").strip()
    return name.title() if name else "Empresa via GeekHunter"


def _split_city_state(location: str) -> tuple[str, str]:
    parts = [p.strip() for p in (location or "").split(",") if p.strip()]
    if len(parts) >= 2 and len(parts[1]) == 2 and parts[1].isalpha():
        return parts[0], parts[1].upper()
    return "", ""


def geekhunter_urls(plan) -> list[str]:
    """Monta URLs de busca da GeekHunter por termo e níveis do perfil."""
    gh_levels: list[str] = []
    for lvl in plan.levels:
        mapped = _LEVEL_TO_GH.get(lvl)
        if not mapped:
            continue
        for token in mapped.split(","):
            if token not in gh_levels:
                gh_levels.append(token)
    exp_param = ",".join(gh_levels)

    urls: list[str] = []
    for term in plan.terms[: MAX_REQUESTS["geekhunter"]]:
        params: dict[str, str] = {"searchTerm": term}
        if exp_param:
            params["experienceLevel"] = exp_param
        urls.append(f"{GEEKHUNTER_JOBS_URL}?{urlencode(params)}")
    if not urls:
        base_params = {"experienceLevel": exp_param} if exp_param else {}
        urls.append(f"{GEEKHUNTER_JOBS_URL}?{urlencode(base_params)}" if base_params else GEEKHUNTER_JOBS_URL)
    return urls[: MAX_REQUESTS["geekhunter"]]


def _parse_ld_json_fallback(raw_html: str) -> list[RawJob]:
    jobs: list[RawJob] = []
    seen_urls: set[str] = set()
    for _m, raw_ld in iter_tag_blocks(
        raw_html or "", _LD_JSON_OPEN_RE, "</script>", max_block_chars=262144, max_blocks=30
    ):
        try:
            payload = json.loads(raw_ld.strip())
        except json.JSONDecodeError:
            continue
        if not isinstance(payload, dict) or payload.get("@type") != "ItemList":
            continue
        for entry in payload.get("itemListElement") or []:
            if not isinstance(entry, dict):
                continue
            url = _normalize_gh_url(str(entry.get("url") or ""))
            title = str(entry.get("name") or "").strip()
            if not url or not title or url in seen_urls:
                continue
            seen_urls.add(url)
            company = _company_from_geekhunter_url(url)
            jobs.append(
                RawJob(
                    source="geekhunter",
                    title=title,
                    company=company,
                    url=url,
                    description=f"{title} — {company}",
                    external_id=url.rsplit("/", 1)[-1],
                )
            )
    return jobs


def parse_geekhunter_html(raw_html: str) -> list[RawJob]:
    """Extrai vagas dos cards SSR da GeekHunter (ou fallback via JSON-LD ItemList)."""
    jobs: list[RawJob] = []
    seen_urls: set[str] = set()

    for match, block in iter_tag_blocks(raw_html or "", _CARD_LI_OPEN_RE, "</li>"):
        job_slug = match.group(1)
        clean_block = _SVG_RE.sub("", block)
        link_m = _H3_LINK_RE.search(clean_block)
        if not link_m:
            continue

        job_url = _normalize_gh_url(link_m.group(1))
        title = strip_html(link_m.group(2)).strip()
        if not job_url or not title or job_url in seen_urls:
            continue
        seen_urls.add(job_url)

        company = _company_from_geekhunter_url(job_url)
        p_texts = [
            txt
            for txt in (strip_html(p).strip() for p in _P_RE.findall(clean_block))
            if txt
        ]

        published_at = ""
        seniority_hint = ""
        is_remote_hint: bool | None = None
        modality_hint = ""
        location = ""
        desc_parts: list[str] = []
        labels: list[str] = []
        section = ""

        for text in p_texts:
            low = text.lower()
            if low == "tarefas e responsabilidades":
                section = "tasks"
                continue
            if low == "requisitos":
                section = "reqs"
                continue

            if section == "tasks":
                desc_parts.append(text)
                section = ""
                continue
            if section == "reqs":
                if not text.startswith("+"):
                    labels.append(text)
                continue

            if low.startswith("publicada"):
                if not published_at:
                    published_at = text
            elif low in _SENIORITY_TOKENS:
                seniority_hint = text
            elif low in ("remoto", "remoto na cidade"):
                is_remote_hint = True
                modality_hint = "remoto"
            elif low in ("híbrido", "hibrido"):
                is_remote_hint = False
                modality_hint = "hibrido"
            elif low == "presencial":
                is_remote_hint = False
                modality_hint = "presencial"
            elif not location and len(text) <= 80 and "," in text:
                location = text

        city, state = _split_city_state(location)
        full_desc_parts = list(desc_parts)
        if labels:
            full_desc_parts.append(f"Tecnologias: {', '.join(labels)}")
        description = "\n".join(full_desc_parts) or f"{title} — {company} ({location or 'Brasil'})"

        jobs.append(
            RawJob(
                source="geekhunter",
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
                labels=labels,
                external_id=job_slug.strip(),
            )
        )

    if not jobs:
        return _parse_ld_json_fallback(raw_html)
    return jobs


class GeekHunterJobSource(JobSource):
    """Coleta vagas públicas de tecnologia na GeekHunter."""

    name = "geekhunter"

    def fetch(
        self, queries: list[str], profile: dict[str, Any], settings: AppSettings
    ) -> SourceResult:
        seen_urls: set[str] = set()
        collected: list[RawJob] = []
        errors: list[str] = []

        for url in geekhunter_urls(build_search_plan(profile, queries)):
            try:
                raw_html = http_get_text(url, headers=_BROWSER_HEADERS, timeout=20)
            except SourceFetchError as exc:
                errors.append(f"GeekHunter: {exc}")
                continue

            for job in parse_geekhunter_html(raw_html):
                if job.url in seen_urls:
                    continue
                seen_urls.add(job.url)
                collected.append(job)

        err_msg = "; ".join(errors) if (errors and not collected) else ""
        return SourceResult(source=self.name, jobs=collected, error=err_msg)
