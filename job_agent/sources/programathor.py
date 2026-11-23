"""Conector para vagas júnior no portal brasileiro ProgramaThor."""

from __future__ import annotations

import html
import re
from urllib.parse import urlencode
from typing import Any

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

PROGRAMATHOR_JOBS_URL = "https://programathor.com.br/jobs"
# Valores do filtro "expertise" do site (não existe filtro de estágio)
_LEVEL_TO_EXPERTISE = {"junior": "Júnior", "pleno": "Pleno", "senior": "Sênior", "lideranca": "Sênior"}

_BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "pt-BR,pt;q=0.9",
}

_A_OPEN_RE = re.compile(r"<a\b([^<>]{0,600})>", re.IGNORECASE)
_JOB_HREF_RE = re.compile(r'\bhref=["\'](/jobs/\d+-[^"\'<>]{1,300})["\']', re.IGNORECASE)
_H3_RE = re.compile(r"<h3\b[^<>]{0,200}>([\s\S]{0,400}?)</h3>", re.IGNORECASE)
_NEW_LABEL_RE = re.compile(
    r'<span\b[^<>]{0,200}\bnew-label\b[^<>]{0,200}>[\s\S]{0,100}?</span>',
    re.IGNORECASE,
)
_TAG_RE = re.compile(
    r'<span\b[^<>]{0,200}\btag-list\b[^<>]{0,200}>([\s\S]{0,150}?)</span>',
    re.IGNORECASE,
)
_ICON_SPAN_RE = re.compile(
    r'<span>\s*<i\b[^<>]{0,200}\bclass=["\']([^"\'<>]{1,150})["\'][^<>]{0,200}></i>\s*([\s\S]{0,250}?)</span>',
    re.IGNORECASE,
)


def parse_programathor_html(raw_html: str) -> list[RawJob]:
    """Extrai vagas júnior das páginas de listagem do ProgramaThor."""
    jobs: list[RawJob] = []
    seen_urls: set[str] = set()

    for match, inner_html in iter_tag_blocks(raw_html or "", _A_OPEN_RE, "</a>"):
        href_m = _JOB_HREF_RE.search(match.group(1))
        if not href_m:
            continue
        rel_href = href_m.group(1)
        h3_m = _H3_RE.search(inner_html)
        if not h3_m:
            continue

        title_raw = _NEW_LABEL_RE.sub("", h3_m.group(1))
        title = strip_html(title_raw).strip()
        if not title:
            continue

        full_url = f"https://programathor.com.br{html.unescape(rel_href).strip()}"
        if full_url in seen_urls:
            continue
        seen_urls.add(full_url)

        company = ""
        location = ""
        seniority_hint = ""
        salary = ""
        meta_parts: list[str] = []

        for icon_cls, raw_val in _ICON_SPAN_RE.findall(inner_html):
            val = strip_html(raw_val).strip()
            if not val:
                continue
            if "fa-briefcase" in icon_cls:
                company = val
            elif "fa-map-marker" in icon_cls:
                location = val
            elif "fa-chart-bar" in icon_cls:
                seniority_hint = val
            elif "fa-money-bill" in icon_cls:
                salary = val
            else:
                meta_parts.append(val)

        tags = [
            strip_html(t).strip()
            for t in _TAG_RE.findall(inner_html)
            if strip_html(t).strip()
        ]

        is_remote_hint: bool | None = None
        modality_hint = ""
        loc_low = location.lower()
        if "remot" in loc_low:
            is_remote_hint = True
            modality_hint = "remoto"

        desc_lines = [
            f"{title} — {company or 'Empresa via ProgramaThor'}",
            f"Localização: {location or 'Não informada'}",
        ]
        if seniority_hint:
            desc_lines.append(f"Nível: {seniority_hint}")
        if tags:
            desc_lines.append(f"Tecnologias: {', '.join(tags)}")
        if meta_parts:
            desc_lines.append(" · ".join(meta_parts))

        jobs.append(
            RawJob(
                source="programathor",
                title=title,
                company=company or "Empresa via ProgramaThor",
                url=full_url,
                location=location,
                is_remote_hint=is_remote_hint,
                modality_hint=modality_hint,
                seniority_hint=seniority_hint,
                salary=salary,
                description="\n".join(desc_lines),
                labels=tags,
            )
        )

    return jobs


def programathor_urls(plan) -> list[str]:
    """Página 1 de cada nível, depois página 2 de cada nível, até o teto."""
    expertises = list(dict.fromkeys(_LEVEL_TO_EXPERTISE[l] for l in plan.levels if l in _LEVEL_TO_EXPERTISE))
    urls: list[str] = []
    for page in (1, 2):
        for expertise in expertises:
            url = f"{PROGRAMATHOR_JOBS_URL}?{urlencode({'expertise': expertise})}"
            urls.append(url if page == 1 else f"{url}&page=2")
    return urls[: MAX_REQUESTS["programathor"]]


class ProgramaThorJobSource(JobSource):
    """Coleta vagas listadas no portal ProgramaThor nos níveis escolhidos."""

    name = "programathor"

    def fetch(
        self, queries: list[str], profile: dict[str, Any], settings: AppSettings
    ) -> SourceResult:
        seen_urls: set[str] = set()
        collected: list[RawJob] = []
        errors: list[str] = []

        for url in programathor_urls(build_search_plan(profile, queries)):
            try:
                raw_html = http_get_text(url, headers=_BROWSER_HEADERS, timeout=20)
            except SourceFetchError as exc:
                errors.append(f"ProgramaThor: {exc}")
                continue

            for job in parse_programathor_html(raw_html):
                if job.url in seen_urls:
                    continue
                seen_urls.add(job.url)
                collected.append(job)

        err_msg = "; ".join(errors) if (errors and not collected) else ""
        return SourceResult(source=self.name, jobs=collected, error=err_msg)
