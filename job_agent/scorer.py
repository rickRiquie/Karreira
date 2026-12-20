"""Avaliador heurístico instantâneo (offline): compara a vaga com o perfil em cada trilha escolhida."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from job_agent.filters import extract_min_years_experience, is_english_text, match_tracks, normalize_text
from job_agent.models import LEVELS, JobAnalysis
from job_agent.profile_prefs import ResolvedPreferences, resolve_preferences
from job_agent.tracks import Track, get_tracks, resolve_tracks

DEFAULT_PROFILE_SKILL_WEIGHT = 5
ENGLISH_GAP_PENALTY = 10
_LEVEL_INDEX = {level: idx for idx, level in enumerate(LEVELS)}
_ENGLISH_KEY_RE = re.compile(r"\b(?:ingles|english)\b")
_GOOD_ENGLISH_RE = re.compile(
    r"\b(?:intermediario|intermediate|avancado|advanced|fluente|fluent|nativo|native|"
    r"bilingue|bilingual|proficiente|proficient|profissional|professional|b2|c1|c2)\b"
)
_NEGATED_ENGLISH_RE = re.compile(r"\b(?:nao|sem)\s+(?:intermediario|avancado|fluente|ingles)\b")


@dataclass
class _TrackScore:
    track: Track
    score: int = 0
    strengths: list[str] = field(default_factory=list)
    strength_patterns: list[re.Pattern[str]] = field(default_factory=list)
    gaps: list[str] = field(default_factory=list)


def _profile_skills(profile: dict[str, Any]) -> list[tuple[str, str]]:
    """(rótulo original, texto normalizado) das core_skills do perfil."""
    skills: list[tuple[str, str]] = []
    for raw in profile.get("core_skills") or []:
        label = str(raw or "").strip()
        norm = normalize_text(label)
        if norm:
            skills.append((label, norm))
    return skills


def owned_tag_keys(profile: dict[str, Any]) -> frozenset[str]:
    """Tags (normalizadas) que o perfil cobre, pela mesma regra da nota: "MySQL" cobre "MySQL / SQL"."""
    norms = [norm for _label, norm in _profile_skills(profile)]
    owned = set(norms)
    for track in get_tracks().values():
        for skill in track.skills:
            if any(skill.pattern.search(norm) for norm in norms):
                owned.add(normalize_text(skill.label))
    return frozenset(owned)


def _has_good_english(profile: dict[str, Any]) -> bool:
    languages = profile.get("languages") or {}
    if not isinstance(languages, dict):
        return False
    for key, value in languages.items():
        if _ENGLISH_KEY_RE.search(normalize_text(str(key))):
            val_norm = normalize_text(str(value))
            if _GOOD_ENGLISH_RE.search(val_norm) and not _NEGATED_ENGLISH_RE.search(val_norm):
                return True
    return False


def _level_adjustment(seniority: str, prefs: ResolvedPreferences) -> int:
    if seniority == "nao_informado" or seniority not in _LEVEL_INDEX:
        return 3
    if seniority in prefs.target_levels:
        return 12
    idx = _LEVEL_INDEX[seniority]
    targets = [_LEVEL_INDEX[lvl] for lvl in prefs.target_levels]
    if idx < min(targets):
        return -20
    return -18 if idx - max(targets) == 1 else -40


def _score_track(
    track: Track,
    title_norm: str,
    combined: str,
    profile_skills: list[tuple[str, str]],
) -> _TrackScore:
    result = _TrackScore(track=track)
    owned_norms: set[str] = set()
    for skill in track.skills:
        owned = [norm for _label, norm in profile_skills if skill.pattern.search(norm)]
        owned_norms.update(owned)
        if not skill.pattern.search(combined):
            continue
        if owned:
            result.score += skill.weight
            result.strengths.append(skill.label)
            result.strength_patterns.append(skill.pattern)
        else:
            result.score -= skill.weight // 4
            result.gaps.append(skill.label)

    # Skills do perfil sem item no catálogo: procura o próprio texto na vaga
    for label, norm in profile_skills:
        if norm in owned_norms or label in result.strengths:
            continue
        literal = re.compile(rf"(?<![\w]){re.escape(norm)}(?![\w])")
        if literal.search(combined):
            result.score += DEFAULT_PROFILE_SKILL_WEIGHT
            result.strengths.append(label)
            result.strength_patterns.append(literal)

    if any(p.search(title_norm) for p in track.titles):
        result.score += 6
    if any(p.search(title_norm) for p in result.strength_patterns):
        result.score += 6
    for penalty in track.off_stack:
        if penalty.pattern.search(combined):
            result.score -= penalty.penalty
    return result


def _cv_tips(strengths: list[str], gaps: list[str]) -> list[str]:
    tips: list[str] = []
    if strengths:
        tips.append(f"Destaque no topo do currículo sua experiência com {', '.join(strengths[:3])}.")
    tech_gaps = [g for g in gaps if g != "Inglês"]
    if tech_gaps:
        tips.append(
            f"Se tiver familiaridade ou projetos pessoais com {', '.join(tech_gaps[:2])}, mencione na candidatura."
        )
    if "Inglês" in gaps:
        tips.append("Mostre sua evolução no inglês (cursos, certificações ou projetos documentados em inglês).")
    if not tips:
        tips.append("Adapte o resumo do currículo destacando projetos com as tecnologias pedidas na vaga.")
    return tips


def _build_local_summary(
    fit_label: str,
    track_name: str,
    title: str,
    company: str,
    strengths: list[str],
) -> str:
    """Monta resumo em 2ª pessoa para a leitura local, sem jargão técnico."""
    header = f"{fit_label} na área de {track_name} (leitura local)"
    if strengths:
        strengths_list = ", ".join(strengths[:4])
        return f"{header}: a vaga '{title}' da empresa {company} conversa com seus pontos fortes em {strengths_list}."
    return f"{header}: a vaga '{title}' da empresa {company} tem aproximação parcial com o seu perfil."


def heuristic_analyze(job_data: dict[str, Any], profile: dict[str, Any]) -> JobAnalysis:
    """Calcula compatibilidade de 0 a 100 sem depender de API externa."""
    title = job_data.get("title") or ""
    description = job_data.get("description") or ""
    tags = " ".join(job_data.get("tags") or [])
    combined = normalize_text(f"{title}\n{tags}\n{description}")
    title_norm = normalize_text(title)

    prefs = resolve_preferences(profile.get("preferences"))
    profile_skills = _profile_skills(profile)

    # Ajustes que não dependem da trilha
    common = _level_adjustment(job_data.get("seniority") or "nao_informado", prefs)
    min_years = extract_min_years_experience(description)
    if prefs.max_required_years > 0 and min_years is not None and min_years > prefs.max_required_years:
        common -= 25
    modality = job_data.get("modality") or "nao_informado"
    if modality in ("remoto", "remoto_internacional", "hibrido"):
        common += 6
    elif modality == "presencial":
        common += 4
    english_gap = is_english_text(description) and not _has_good_english(profile)
    if english_gap:
        common -= ENGLISH_GAP_PENALTY

    # Concorrem as trilhas que aceitam a vaga, priorizando as que batem pelo título do cargo
    # (a área da vaga); se nenhuma aceitar, todas concorrem
    profile_tracks = resolve_tracks(prefs.tracks)
    accepted = match_tracks(title, f"{tags}\n{description}", profile_tracks)
    by_title = [t for t in accepted if any(p.search(title_norm) for p in t.titles)]
    candidates = by_title or accepted or profile_tracks

    best: _TrackScore | None = None
    for track in candidates:
        candidate = _score_track(track, title_norm, combined, profile_skills)
        if best is None or candidate.score > best.score:
            best = candidate
    assert best is not None

    strengths = best.strengths[:8]
    gaps = (["Inglês"] if english_gap else []) + best.gaps
    gaps = gaps[:6]
    final_score = max(0, min(100, int(best.score + common)))

    company = job_data.get("company") or "a empresa"
    candidate_name = str(profile.get("name") or "").strip()
    first_name = candidate_name.split()[0] if candidate_name else ""
    role = str(profile.get("target_role") or "").strip() or best.track.name

    # Histórico vem do perfil (data/profile.json), nunca escrito no código
    companies = [
        str(exp.get("company")).strip()
        for exp in (profile.get("experience") or [])
        if isinstance(exp, dict) and str(exp.get("company") or "").strip()
    ]
    experience_text = f", com passagem por {' e '.join(companies[:2])}" if companies else ""

    if final_score >= 75:
        fit_label = "Alta aderência"
    elif final_score >= 50:
        fit_label = "Boa aderência"
    else:
        fit_label = "Aderência moderada/baixa"

    summary = _build_local_summary(fit_label, best.track.name, title, company, strengths)
    intro = f"Sou {first_name} ({role})" if first_name else f"Atuo como {role}"
    pitch_focus = (
        f"minha experiência com {', '.join(strengths[:4])}" if strengths else "minha base técnica"
    )
    pitch = (
        f"Olá! {intro}{experience_text}. "
        f"Vi a vaga de {title} na {company} e acredito que {pitch_focus} "
        f"pode agregar bastante ao time."
    )

    return JobAnalysis(
        match_score=final_score,
        analysis_source="heuristic",
        summary=summary,
        strengths=strengths,
        gaps=gaps,
        cv_tips=_cv_tips(strengths, gaps)[:5],
        pitch=pitch,
        track=best.track.id,
    )
