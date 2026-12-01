"""Preferências do perfil resolvidas: trilhas, níveis, local e remoto, com padrões e migração."""

from __future__ import annotations

import copy
from dataclasses import dataclass
from typing import Any

from job_agent.models import LEVELS
from job_agent.tracks import DEFAULT_TRACK_ID, get_tracks

# Anos máximos de experiência exigidos por nível mais alto escolhido (0 = sem limite)
DEFAULT_MAX_YEARS: dict[str, int] = {"estagio": 2, "junior": 2, "pleno": 5, "senior": 0, "lideranca": 0}
DEFAULT_MIN_KEYWORD_SCORE = 25

_LEADERSHIP_TERMS = ("staff", "principal", "tech lead", "especialista")


@dataclass(frozen=True)
class ResolvedPreferences:
    tracks: tuple[str, ...]
    target_levels: tuple[str, ...]
    max_required_years: int
    allow_remote_brazil: bool
    allow_remote_international: bool
    accept_hybrid: bool
    accept_onsite: bool
    allowed_cities: tuple[str, ...]
    allowed_states: tuple[str, ...]
    search_queries: tuple[str, ...]
    min_keyword_score: int


def _str_tuple(value: Any) -> tuple[str, ...]:
    if not isinstance(value, (list, tuple)):
        return ()
    return tuple(str(v).strip() for v in value if str(v or "").strip())


def _resolve_track_ids(value: Any) -> tuple[str, ...]:
    available = get_tracks()
    ids: list[str] = []
    for track_id in _str_tuple(value):
        if track_id in available and track_id not in ids:
            ids.append(track_id)
    return tuple(ids) or (DEFAULT_TRACK_ID,)


def _resolve_levels(prefs: dict[str, Any]) -> tuple[str, ...]:
    if "target_levels" in prefs:
        chosen = {lvl.lower() for lvl in _str_tuple(prefs.get("target_levels"))}
        levels = tuple(lvl for lvl in LEVELS if lvl in chosen)
        return levels or LEVELS  # vazio = sem restrição de nível
    if "exclude_seniority" in prefs:
        excluded = {lvl.lower() for lvl in _str_tuple(prefs.get("exclude_seniority"))}
        allowed: list[str] = []
        for lvl in LEVELS:
            if lvl == "lideranca":
                if any(term in excluded for term in _LEADERSHIP_TERMS) or "lideranca" in excluded:
                    continue
            elif lvl in excluded:
                continue
            allowed.append(lvl)
        return tuple(allowed) or LEVELS
    return LEVELS


def _int_or(value: Any, default: int) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def resolve_preferences(preferences: dict[str, Any] | None) -> ResolvedPreferences:
    """Aplica padrões e migra o formato antigo (exclude_seniority) para o modelo de trilhas."""
    prefs = preferences if isinstance(preferences, dict) else {}
    levels = _resolve_levels(prefs)
    if "max_required_years" in prefs:
        max_years = max(0, _int_or(prefs.get("max_required_years"), 0))
    else:
        max_years = DEFAULT_MAX_YEARS[levels[-1]]
    return ResolvedPreferences(
        tracks=_resolve_track_ids(prefs.get("tracks")),
        target_levels=levels,
        max_required_years=max_years,
        allow_remote_brazil=bool(prefs.get("allow_remote_brazil", True)),
        allow_remote_international=bool(prefs.get("allow_remote_international", False)),
        accept_hybrid=bool(prefs.get("accept_hybrid_in_allowed_cities", True)),
        accept_onsite=bool(prefs.get("accept_onsite_in_allowed_cities", True)),
        allowed_cities=_str_tuple(prefs.get("allowed_local_cities")),
        allowed_states=_str_tuple(prefs.get("allowed_local_states")),
        search_queries=_str_tuple(prefs.get("search_queries")),
        min_keyword_score=_int_or(prefs.get("min_keyword_score", DEFAULT_MIN_KEYWORD_SCORE), DEFAULT_MIN_KEYWORD_SCORE),
    )


def apply_preference_defaults(profile: dict[str, Any]) -> dict[str, Any]:
    """Cópia do perfil com tracks, target_levels, allow_remote_international e blocos opcionais preenchidos."""
    filled = copy.deepcopy(profile) if isinstance(profile, dict) else {}
    if not isinstance(filled.get("contact"), dict):
        filled["contact"] = {}
    if not isinstance(filled.get("education"), list):
        filled["education"] = []
    if not isinstance(filled.get("certifications"), list):
        filled["certifications"] = []
    prefs = filled.get("preferences")
    if not isinstance(prefs, dict):
        prefs = {}
    resolved = resolve_preferences(prefs)
    prefs["tracks"] = list(resolved.tracks)
    prefs["target_levels"] = list(resolved.target_levels)
    prefs["allow_remote_international"] = resolved.allow_remote_international
    filled["preferences"] = prefs
    return filled
