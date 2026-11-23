"""Conector para a busca pública (guest) de vagas do LinkedIn."""

from __future__ import annotations

import html
import re
import time
from typing import Any
from urllib.parse import urlencode

from job_agent.config import AppSettings
from job_agent.models import RawJob, SourceResult
from job_agent.filters import detect_seniority, match_tracks, normalize_text
from job_agent.profile_prefs import resolve_preferences
from job_agent.search_plan import MAX_REQUESTS, build_search_plan
from job_agent.tracks import Track, get_tracks, resolve_tracks
from job_agent.sources.base import (
    JobSource,
    SourceFetchError,
    http_get_text,
    iter_tag_blocks,
    strip_html,
)

# Filtro de experiência do LinkedIn (f_E): 1 estágio, 2 júnior, 3 associado, 4 pleno/sênior
_LEVEL_TO_F_E = {"estagio": "1", "junior": "2", "pleno": "3", "senior": "4", "lideranca": "4"}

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

_LI_OPEN_RE = re.compile(r"<li\b[^<>]{0,500}>", re.IGNORECASE)
_URN_ID_RE = re.compile(r"urn:li:jobPosting:(\d+)")
_LINK_RE = re.compile(
    r'<a\b[^<>]{0,500}\bclass=["\'][^"\'<>]{0,300}\bbase-card__full-link\b[^"\'<>]{0,300}["\'][^<>]{0,500}\bhref=["\']([^"\'<>]+)["\']',
    re.IGNORECASE,
)
_TITLE_RE = re.compile(
    r'<h3\b[^<>]{0,300}\bbase-search-card__title\b[^<>]{0,300}>([\s\S]{0,500}?)</h3>',
    re.IGNORECASE,
)
_COMPANY_RE = re.compile(
    r'<h4\b[^<>]{0,300}\bbase-search-card__subtitle\b[^<>]{0,300}>([\s\S]{0,400}?)</h4>',
    re.IGNORECASE,
)
_LOCATION_RE = re.compile(
    r'<span\b[^<>]{0,300}\bjob-search-card__location\b[^<>]{0,300}>([\s\S]{0,300}?)</span>',
    re.IGNORECASE,
)
_TIME_RE = re.compile(r'<time\b[^<>]{0,300}\bdatetime=["\']([^"\'<>]+)["\']', re.IGNORECASE)
_DETAIL_MARKUP_RE = re.compile(
    r'class=["\'][^"\'<>]{0,300}\bshow-more-less-html__markup\b[^"\'<>]{0,300}["\'][^<>]{0,300}>([\s\S]{0,30000}?)</div>',
    re.IGNORECASE,
)


def parse_linkedin_search_html(
    raw_html: str, is_remote_hint: bool | None = None, modality_hint: str = ""
) -> list[RawJob]:
    """Extrai cards de vagas do HTML retornado pelo endpoint guest do LinkedIn."""
    jobs: list[RawJob] = []
    for _m, block in iter_tag_blocks(raw_html or "", _LI_OPEN_RE, "</li>"):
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


# Palavras de cargo comuns a todas as áreas: não indicam a trilha da vaga
_GENERIC_TITLE_PROBE = "desenvolvedor desenvolvedora developer programador programadora engenheiro de software software engineer"


def _worth_detail(title: str, levels: tuple[str, ...], tracks: list[Track]) -> bool:
    """Só busca a descrição completa de vagas no nível escolhido e aceitas por alguma trilha do perfil."""
    level = detect_seniority(title)
    if level != "nao_informado" and level not in levels:
        return False
    if match_tracks(title, "", tracks):
        return True
    # Título genérico ("Desenvolvedor Sênior") vale o detalhe; título específico de outra trilha não
    title_norm = normalize_text(title)
    for other in get_tracks().values():
        if other in tracks:
            continue
        specific = [p for p in other.titles if not p.search(_GENERIC_TITLE_PROBE)]
        if any(p.search(title_norm) for p in specific):
            return False
    return True


class LinkedInJobSource(JobSource):
    """Coleta vagas públicas do LinkedIn (remoto, cidades do perfil e, opcionalmente, internacional)."""

    name = "linkedin"

    def __init__(self, delay_seconds: float = 1.4, max_details: int = 8) -> None:
        self.delay_seconds = delay_seconds
        self.max_details = max_details

    def fetch(
        self, queries: list[str], profile: dict[str, Any], settings: AppSettings
    ) -> SourceResult:
        plan = build_search_plan(profile, queries)
        levels_f_e = sorted({_LEVEL_TO_F_E[lvl] for lvl in plan.levels if lvl in _LEVEL_TO_F_E})

        locations: list[tuple[dict[str, str], bool | None, str]] = []
        if plan.allow_remote_brazil:
            locations.append(({"location": "Brasil", "geoId": "106057199", "f_WT": "2"}, True, "remoto"))
        state = plan.states[0] if plan.states else ""
        for city in plan.cities[:2]:
            place = f"{city}, {state}, Brasil" if state else f"{city}, Brasil"
            locations.append(({"location": place}, None, ""))
        if plan.allow_remote_international:
            locations.append(({"location": "Worldwide", "f_WT": "2"}, True, "remoto"))

        search_specs: list[dict[str, Any]] = []
        for term in plan.terms:
            for loc_params, remote_hint, modality in locations:
                spec: dict[str, Any] = {"keywords": term, **loc_params}
                if levels_f_e:
                    spec["f_E"] = ",".join(levels_f_e)
                spec.update({"f_TPR": "r2592000", "start": "0", "_remote": remote_hint, "_modality": modality})
                search_specs.append(spec)
        search_specs = search_specs[: MAX_REQUESTS["linkedin"]]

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
        detail_tracks = resolve_tracks(resolve_preferences(profile.get("preferences")).tracks)
        for job in collected:
            if details_fetched >= self.max_details:
                break
            if not job.external_id:
                continue
            if not _worth_detail(job.title, plan.levels, detail_tracks):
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
