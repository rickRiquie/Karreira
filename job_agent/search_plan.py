"""Plano de busca: termos, níveis, cidades e repositórios derivados do perfil e das trilhas."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Sequence

from job_agent.filters import normalize_text
from job_agent.profile_prefs import resolve_preferences
from job_agent.tracks import resolve_tracks

# Teto de requisições HTTP por fonte em cada execução
MAX_REQUESTS: dict[str, int] = {
    "linkedin": 6,
    "vagas_com": 4,
    "programathor": 4,
    "gupy": 4,
    "github": 6,
    "catho": 4,
    "geekhunter": 4,
    "remotar": 4,
    "99jobs": 4,
}
MAX_TERMS = 8


@dataclass(frozen=True)
class SearchPlan:
    terms: tuple[str, ...]
    levels: tuple[str, ...]
    cities: tuple[str, ...]
    states: tuple[str, ...]
    allow_remote_brazil: bool
    allow_remote_international: bool
    github_repos: tuple[str, ...]
    track_names: tuple[str, ...]


def slugify_term(term: str) -> str:
    """Slug seguro para URL: 'C#' -> 'c-sharp', '.NET' -> 'net', 'Node.js' -> 'node-js'."""
    text = (term or "").lower().replace("c#", " c sharp ").replace(".net", " net ")
    text = normalize_text(text)
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def _dedup(items: Sequence[str], limit: int) -> tuple[str, ...]:
    seen: set[str] = set()
    result: list[str] = []
    for item in items:
        key = normalize_text(item)
        if key and key not in seen:
            seen.add(key)
            result.append(item.strip())
        if len(result) >= limit:
            break
    return tuple(result)


def build_search_plan(profile: dict[str, Any], queries: Sequence[str] | None = None) -> SearchPlan:
    """Monta o plano; `queries` explícitas substituem os termos do perfil e das trilhas."""
    prefs = resolve_preferences(profile.get("preferences") if isinstance(profile, dict) else None)
    tracks = resolve_tracks(prefs.tracks)

    if queries:
        raw_terms = [str(q) for q in queries]
    else:
        # Termos do perfil primeiro; depois os das trilhas intercalados (1º de cada trilha, 2º de cada...)
        track_terms: list[str] = []
        longest = max((len(t.search_terms) for t in tracks), default=0)
        for idx in range(longest):
            track_terms.extend(t.search_terms[idx] for t in tracks if idx < len(t.search_terms))
        raw_terms = list(prefs.search_queries) + track_terms

    repos: list[str] = []
    for track in tracks:
        repos.extend(r for r in track.github_repos if r not in repos)

    return SearchPlan(
        terms=_dedup(raw_terms, MAX_TERMS),
        levels=prefs.target_levels,
        cities=prefs.allowed_cities,
        states=prefs.allowed_states,
        allow_remote_brazil=prefs.allow_remote_brazil,
        allow_remote_international=prefs.allow_remote_international,
        github_repos=tuple(repos),
        track_names=tuple(t.name for t in tracks),
    )
