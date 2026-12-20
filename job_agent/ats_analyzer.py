"""Motor ATS determinístico 100% offline (Python stdlib) + metadados sob medida por vaga.

Honestidade radical: nunca inventa competências ausentes do perfil e nunca inclui
lacunas (`profile_gaps`) nos metadados do currículo exportado.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, replace
from typing import Any, Mapping

from job_agent.docx_writer import (
    CvMetadata,
    field_text,
    format_certification_items,
    format_education_items,
    format_language_entry,
)
from job_agent.filters import normalize_text
from job_agent.profile_prefs import resolve_preferences
from job_agent.tracks import get_tracks

SCHEMA_VERSION = 1
MIN_SUMMARY_WORDS = 20
MAX_SUMMARY_WORDS = 150
MIN_CV_WORDS = 180
MAX_CV_WORDS = 900
WORDS_PER_PAGE_ESTIMATE = 420
EXCESSIVE_KEYWORD_COUNT = 6
EXCESSIVE_KEYWORD_RATIO = 0.03
MAX_EXTRACTED_KEYWORDS = 30
MAX_METADATA_KEYWORDS = 20
MAX_ATS_PAYLOAD_BYTES = 256 * 1024

_WORD_RE = re.compile(r"[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9+#./-]*")
_TITLE_TOKEN_RE = re.compile(r"[a-z0-9+#.]{3,}")

_ALLOWED_CV_KEYS = frozenset(
    {
        "headline",
        "summary",
        "skills",
        "skills_original_order",
        "experience",
        "experience_original_order",
        "education",
        "certifications",
        "languages",
    }
)

_TAG_STOPWORDS = frozenset(
    {
        "remoto",
        "remote",
        "hibrido",
        "presencial",
        "clt",
        "pj",
        "estagio",
        "estagiario",
        "junior",
        "jr",
        "pleno",
        "pl",
        "senior",
        "sr",
        "staff",
        "principal",
        "lideranca",
        "brasil",
        "brazil",
        "latam",
        "vaga",
        "vagas",
        "tech",
        "tecnologia",
        "ti",
        "full time",
        "tempo integral",
        "efetivo",
        "afirmativa",
        "pcd",
        "sp",
        "rj",
        "mg",
        "rs",
        "pr",
        "sc",
        "ba",
        "pe",
        "ce",
        "df",
        "go",
        "sao paulo",
        "rio de janeiro",
        "belo horizonte",
        "curitiba",
        "porto alegre",
        "florianopolis",
        "campinas",
        "santos",
        "brasilia",
    }
)

_TITLE_STOPWORDS = frozenset(
    {
        "vaga",
        "para",
        "com",
        "por",
        "das",
        "dos",
        "que",
        "uma",
        "pessoa",
        "profissional",
        "remoto",
        "hibrido",
        "presencial",
        "brasil",
        "clt",
        "estagio",
        "junior",
        "pleno",
        "senior",
        "staff",
        "especialista",
        "analista",
        "desenvolvedor",
        "desenvolvedora",
        "engenheiro",
        "engenheira",
        "developer",
        "engineer",
    }
)


@dataclass(frozen=True)
class _ExtractedKeyword:
    label: str
    norm_key: str
    pattern: re.Pattern[str]
    weight: int
    effective_weight: int
    in_title: bool
    job_occurrences: int


def _collapse_ws(value: Any) -> str:
    return " ".join(str(value if value is not None else "").split())


def _safe_literal_pattern(norm_term: str) -> re.Pattern[str]:
    """Regex linear (sem quantificadores aninhados, imune a ReDoS) com fronteira alfanumérica."""
    return re.compile(r"(?<![a-z0-9])" + re.escape(norm_term) + r"(?![a-z0-9])")


def _extract_job_keywords(job: Mapping[str, Any], profile: Mapping[str, Any]) -> list[_ExtractedKeyword]:
    """Extrai até 30 palavras-chave determinísticas da vaga (trilhas + tags extras)."""
    title_raw = str(job.get("title") or "")
    description_raw = str(job.get("description") or "")
    raw_tags = job.get("tags") if isinstance(job.get("tags"), list) else []
    tags_clean = [_collapse_ws(t) for t in raw_tags if isinstance(t, str) and _collapse_ws(t)]

    title_norm = normalize_text(title_raw)
    job_norm = normalize_text("\n".join([title_raw, " ".join(tags_clean), description_raw]))

    job_track = str(job.get("track") or "").strip()
    profile_tracks = set(resolve_preferences(profile.get("preferences")).tracks)

    by_key: dict[str, _ExtractedKeyword] = {}
    patterns_by_key: dict[str, list[str]] = {}
    all_tracks = get_tracks()
    for track_id in sorted(all_tracks):
        track = all_tracks[track_id]
        track_bonus = 2 if track_id == job_track else (1 if track_id in profile_tracks else 0)
        for skill in track.skills:
            if "(" in skill.label:
                continue
            known_patterns = patterns_by_key.setdefault(normalize_text(skill.label), [])
            if skill.pattern.pattern not in known_patterns:
                known_patterns.append(skill.pattern.pattern)
            matches = skill.pattern.findall(job_norm)
            if not matches:
                continue
            in_title = bool(skill.pattern.search(title_norm))
            base_weight = int(skill.weight)
            eff_weight = base_weight + track_bonus + (4 if in_title else 0)
            norm_key = normalize_text(skill.label)
            if not norm_key:
                continue
            cand = _ExtractedKeyword(
                label=skill.label,
                norm_key=norm_key,
                pattern=skill.pattern,
                weight=base_weight,
                effective_weight=eff_weight,
                in_title=in_title,
                job_occurrences=len(matches),
            )
            prev = by_key.get(norm_key)
            if prev is None or (cand.effective_weight, cand.weight, cand.job_occurrences) > (
                prev.effective_weight,
                prev.weight,
                prev.job_occurrences,
            ):
                by_key[norm_key] = cand

    # O mesmo rótulo pode ter regras diferentes por trilha: "SQL" aceita "MySQL" em algumas e não em outras.
    # Vale qualquer uma delas, como no destaque de requisitos da vaga.
    for norm_key, kw in by_key.items():
        if len(patterns_by_key[norm_key]) > 1:
            merged = "|".join(f"(?:{pattern})" for pattern in patterns_by_key[norm_key])
            by_key[norm_key] = replace(kw, pattern=re.compile(merged))

    # Remove rótulos compostos redundantes ("Node.js / TypeScript" quando "TypeScript" já foi extraído).
    simple_keys = {k.norm_key for k in by_key.values() if " / " not in k.label}
    filtered: dict[str, _ExtractedKeyword] = {}
    for norm_key, kw in by_key.items():
        if " / " in kw.label and any(normalize_text(p) in simple_keys for p in kw.label.split(" / ")):
            continue
        filtered[norm_key] = kw

    # Tags extras da vaga não cobertas pelo catálogo
    existing_patterns = [kw.pattern for kw in filtered.values()]
    for tag in tags_clean:
        if not (2 <= len(tag) <= 40):
            continue
        tag_norm = normalize_text(tag)
        if not tag_norm or len(tag_norm) < 2 or tag_norm in _TAG_STOPWORDS or tag_norm in filtered:
            continue
        if any(pat.search(tag_norm) for pat in existing_patterns):
            continue
        pat = _safe_literal_pattern(tag_norm)
        in_title = bool(pat.search(title_norm))
        occ = max(1, len(pat.findall(job_norm)))
        filtered[tag_norm] = _ExtractedKeyword(
            label=tag,
            norm_key=tag_norm,
            pattern=pat,
            weight=5,
            effective_weight=5 + (4 if in_title else 0),
            in_title=in_title,
            job_occurrences=occ,
        )
        existing_patterns.append(pat)

    ordered = sorted(
        filtered.values(),
        key=lambda kw: (-kw.effective_weight, -kw.job_occurrences, kw.label.lower()),
    )
    return ordered[:MAX_EXTRACTED_KEYWORDS]


def _collect_cv_text(cv: Mapping[str, Any]) -> str:
    """Concatena todo o texto real do CV atual (1 coluna) para contagem de palavras e keywords."""
    parts: list[str] = []
    headline = _collapse_ws(field_text(cv.get("headline")))
    if headline:
        parts.append(headline)
    summary = _collapse_ws(field_text(cv.get("summary")))
    if summary:
        parts.append(summary)
    skills = [_collapse_ws(s) for s in (cv.get("skills") or []) if _collapse_ws(s)]
    if skills:
        parts.append(" ".join(skills))
    for exp in cv.get("experience") or []:
        if not isinstance(exp, Mapping):
            continue
        for k in ("role", "company", "period"):
            val = _collapse_ws(exp.get(k))
            if val:
                parts.append(val)
        for h in exp.get("highlights") or []:
            ht = _collapse_ws(field_text(h))
            if ht:
                parts.append(ht)
    parts.extend(format_education_items(cv.get("education")))
    parts.extend(format_certification_items(cv.get("certifications")))
    languages = cv.get("languages")
    if isinstance(languages, Mapping):
        for k, v in languages.items():
            entry = format_language_entry(k, v)
            if entry:
                parts.append(entry)
    return "\n".join(parts)


def _build_profile_sources(profile: Mapping[str, Any]) -> list[tuple[str, str, str | None]]:
    """Lista de (texto_normalizado, evidencia_legivel, add_value_opcional) do perfil completo."""
    sources: list[tuple[str, str, str | None]] = []

    for skill in profile.get("core_skills") or []:
        clean = _collapse_ws(skill)
        if clean:
            sources.append((normalize_text(clean), f"Competência: {clean}"[:160], clean))

    for diff in profile.get("differentials") or []:
        clean = _collapse_ws(diff)
        if clean:
            sources.append((normalize_text(clean), f"Diferencial: {clean}"[:160], None))

    for exp in profile.get("experience") or []:
        if not isinstance(exp, Mapping):
            continue
        role = _collapse_ws(exp.get("role"))
        if role:
            sources.append((normalize_text(role), f"Experiência: {role}"[:160], None))
        for h in exp.get("highlights") or []:
            ht = _collapse_ws(h)
            if ht:
                prefix = f"Experiência ({role}): " if role else "Experiência: "
                sources.append((normalize_text(ht), f"{prefix}{ht}"[:160], None))

    target_role = _collapse_ws(profile.get("target_role"))
    if target_role:
        sources.append((normalize_text(target_role), f"Cargo alvo: {target_role}"[:160], None))

    summary = _collapse_ws(profile.get("summary"))
    if summary:
        sources.append((normalize_text(summary), f"Resumo: {summary}"[:160], None))

    for line in format_education_items(profile.get("education")):
        sources.append((normalize_text(line), f"Formação: {line}"[:160], None))

    for line in format_certification_items(profile.get("certifications")):
        sources.append((normalize_text(line), f"Certificação: {line}"[:160], None))

    languages = profile.get("languages")
    if isinstance(languages, Mapping):
        for k, v in languages.items():
            entry = format_language_entry(k, v)
            if entry:
                sources.append((normalize_text(entry), f"Idioma: {entry}"[:160], None))

    return sources


def _find_in_profile(
    kw: _ExtractedKeyword,
    profile_sources: list[tuple[str, str, str | None]],
) -> tuple[bool, str, str]:
    for norm_text, evidence, skill_value in profile_sources:
        if kw.pattern.search(norm_text):
            return True, evidence, skill_value or kw.label
    return False, "", kw.label


def _build_checklist(
    job: Mapping[str, Any],
    cv: Mapping[str, Any],
    profile: Mapping[str, Any],
    *,
    extracted: list[_ExtractedKeyword],
    present: list[dict[str, Any]],
    word_count: int,
    estimated_pages: int,
) -> tuple[list[dict[str, Any]], float]:
    """Executa os 6 checks estruturais determinísticos e retorna (checklist, structure_points)."""
    checks: list[dict[str, Any]] = []
    points = 0.0

    def _add(check_id: str, label: str, weight: float, status: str, detail: str) -> None:
        nonlocal points
        factor = 1.0 if status == "pass" else (0.5 if status == "warn" else 0.0)
        points += weight * factor
        checks.append({"id": check_id, "label": label, "status": status, "detail": detail})

    # 1. headline_aligned (peso 6)
    headline = _collapse_ws(field_text(cv.get("headline")))
    if not headline:
        _add("headline_aligned", "Título alinhado à vaga", 6.0, "fail", "Adicione um título/cargo no currículo.")
    else:
        head_norm = normalize_text(headline)
        title_norm = normalize_text(str(job.get("title") or ""))
        title_tokens = {t for t in _TITLE_TOKEN_RE.findall(title_norm) if t not in _TITLE_STOPWORDS}
        head_tokens = {t for t in _TITLE_TOKEN_RE.findall(head_norm) if t not in _TITLE_STOPWORDS}
        shared_tokens = title_tokens & head_tokens
        shared_kw = any(kw.pattern.search(head_norm) for kw in extracted if kw.in_title)
        job_track_id = str(job.get("track") or "").strip()
        job_track = get_tracks().get(job_track_id)
        matches_track_title = bool(job_track and any(pat.search(head_norm) for pat in job_track.titles))
        if shared_tokens or shared_kw or matches_track_title:
            _add(
                "headline_aligned",
                "Título alinhado à vaga",
                6.0,
                "pass",
                "O título do currículo conversa com o cargo anunciado.",
            )
        else:
            _add(
                "headline_aligned",
                "Título alinhado à vaga",
                6.0,
                "warn",
                "O título está preenchido, mas não compartilha termos-chave com o cargo anunciado.",
            )

    # 2. contact_complete (peso 5)
    contact = profile.get("contact") if isinstance(profile.get("contact"), Mapping) else {}
    has_email = bool(_collapse_ws(contact.get("email")))
    has_other = any(bool(_collapse_ws(contact.get(k))) for k in ("phone", "linkedin", "github", "portfolio"))
    if has_email and has_other:
        _add(
            "contact_complete",
            "Contato completo",
            5.0,
            "pass",
            "E-mail e ao menos um canal adicional (telefone, LinkedIn ou GitHub) preenchidos.",
        )
    elif has_email or has_other:
        _add(
            "contact_complete",
            "Contato completo",
            5.0,
            "warn",
            "Inclua e-mail e ao menos mais um canal (telefone, LinkedIn ou GitHub) no perfil.",
        )
    else:
        _add("contact_complete", "Contato completo", 5.0, "fail", "Nenhum dado de contato preenchido no perfil.")

    # 3. summary_present (peso 5)
    summary_text = _collapse_ws(field_text(cv.get("summary")))
    summary_words = len(_WORD_RE.findall(summary_text))
    if summary_words == 0:
        _add(
            "summary_present",
            "Resumo objetivo",
            5.0,
            "fail",
            "Adicione um resumo profissional entre 20 e 150 palavras.",
        )
    elif MIN_SUMMARY_WORDS <= summary_words <= MAX_SUMMARY_WORDS:
        _add(
            "summary_present",
            "Resumo objetivo",
            5.0,
            "pass",
            f"Resumo com {summary_words} palavras, dentro da faixa recomendada (20–150).",
        )
    elif summary_words < MIN_SUMMARY_WORDS:
        _add(
            "summary_present",
            "Resumo objetivo",
            5.0,
            "warn",
            f"Resumo curto ({summary_words} palavras); recomenda-se entre 20 e 150 palavras.",
        )
    else:
        _add(
            "summary_present",
            "Resumo objetivo",
            5.0,
            "warn",
            f"Resumo longo ({summary_words} palavras); recomenda-se até 150 palavras.",
        )

    # 4. experience_bullets (peso 5, nunca fail para não punir iniciantes)
    experience = [e for e in (cv.get("experience") or []) if isinstance(e, Mapping)]
    has_good_exp = False
    for exp in experience:
        bullets = [_collapse_ws(field_text(h)) for h in (exp.get("highlights") or []) if _collapse_ws(field_text(h))]
        if len(bullets) >= 2 and all(len(_WORD_RE.findall(b)) <= 60 for b in bullets):
            has_good_exp = True
            break
    if has_good_exp:
        _add(
            "experience_bullets",
            "Bullets de experiência objetivos",
            5.0,
            "pass",
            "Experiência estruturada com bullets claros e concisos.",
        )
    else:
        _add(
            "experience_bullets",
            "Bullets de experiência objetivos",
            5.0,
            "warn",
            "Inclua ao menos 2 bullets objetivos (até 60 palavras cada) nas experiências, quando aplicável.",
        )

    # 5. length_budget (peso 5, nunca fail)
    if MIN_CV_WORDS <= word_count <= MAX_CV_WORDS:
        _add(
            "length_budget",
            "Extensão adequada (1–2 páginas)",
            5.0,
            "pass",
            f"Currículo com {word_count} palavras (~{estimated_pages} pág. A4).",
        )
    elif word_count < MIN_CV_WORDS:
        _add(
            "length_budget",
            "Extensão adequada (1–2 páginas)",
            5.0,
            "warn",
            f"Currículo curto ({word_count} palavras); recomenda-se entre 180 e 900 palavras.",
        )
    else:
        _add(
            "length_budget",
            "Extensão adequada (1–2 páginas)",
            5.0,
            "warn",
            f"Currículo extenso ({word_count} palavras, ~{estimated_pages} págs.); recomenda-se até 900 palavras.",
        )

    # 6. no_keyword_stuffing (peso 4, nunca fail)
    excessive = [item["label"] for item in present if item["density"] == "excessive"]
    if not excessive:
        _add(
            "no_keyword_stuffing",
            "Sem repetição excessiva",
            4.0,
            "pass",
            "Frequência natural das palavras-chave no texto.",
        )
    else:
        listed = ", ".join(excessive[:5])
        _add(
            "no_keyword_stuffing",
            "Sem repetição excessiva",
            4.0,
            "warn",
            f"Repetição excessiva detectada ({EXCESSIVE_KEYWORD_COUNT}+ vezes ou >3%): {listed}.",
        )

    return checks, points


def validate_cv_draft(raw_cv: Any) -> dict[str, Any]:
    """Valida e higieniza um rascunho de `KitCv` enviado em POST /api/jobs/{id}/ats (sem persistir)."""
    if not isinstance(raw_cv, dict):
        raise ValueError("Campo 'cv' deve ser um objeto JSON.")
    unknown = set(raw_cv) - _ALLOWED_CV_KEYS
    if unknown:
        raise ValueError(f"Chave(s) não permitida(s) em 'cv': {', '.join(sorted(unknown))}.")

    def _check_field(val: Any, field_name: str, max_len: int) -> dict[str, Any]:
        if isinstance(val, str):
            return {"text": val[:max_len], "origin": "user", "edited": True}
        if isinstance(val, dict):
            text = val.get("text", "")
            if not isinstance(text, str):
                raise ValueError(f"Campo 'cv.{field_name}.text' deve ser texto.")
            return {"text": text[:max_len], "origin": str(val.get("origin") or "user"), "edited": bool(val.get("edited", True))}
        raise ValueError(f"Campo 'cv.{field_name}' deve ser texto ou objeto KitField.")

    cleaned: dict[str, Any] = {}
    if "headline" in raw_cv:
        cleaned["headline"] = _check_field(raw_cv["headline"], "headline", 300)
    if "summary" in raw_cv:
        cleaned["summary"] = _check_field(raw_cv["summary"], "summary", 6000)

    if "skills" in raw_cv:
        skills = raw_cv["skills"]
        if not isinstance(skills, list) or len(skills) > 80 or not all(isinstance(s, str) for s in skills):
            raise ValueError("Campo 'cv.skills' deve ser uma lista de até 80 textos.")
        cleaned["skills"] = [s[:200] for s in skills]

    if "experience" in raw_cv:
        exp_raw = raw_cv["experience"]
        if not isinstance(exp_raw, list) or len(exp_raw) > 25:
            raise ValueError("Campo 'cv.experience' deve ser uma lista de até 25 itens.")
        exp_list: list[dict[str, Any]] = []
        for idx, item in enumerate(exp_raw):
            if not isinstance(item, dict):
                raise ValueError(f"Item 'cv.experience[{idx}]' deve ser um objeto.")
            highlights_raw = item.get("highlights", [])
            if not isinstance(highlights_raw, list) or len(highlights_raw) > 25:
                raise ValueError(f"Campo 'cv.experience[{idx}].highlights' deve ser uma lista de até 25 itens.")
            highlights = [_check_field(h, f"experience[{idx}].highlights", 600) for h in highlights_raw]
            exp_list.append(
                {
                    "role": str(item.get("role") or "")[:200],
                    "company": str(item.get("company") or "")[:200],
                    "period": str(item.get("period") or "")[:120],
                    "highlights": highlights,
                }
            )
        cleaned["experience"] = exp_list

    for list_key in ("education", "certifications"):
        if list_key in raw_cv:
            items = raw_cv[list_key]
            if not isinstance(items, list) or len(items) > 40:
                raise ValueError(f"Campo 'cv.{list_key}' deve ser uma lista de até 40 itens.")
            cleaned[list_key] = items

    if "languages" in raw_cv:
        langs = raw_cv["languages"]
        if not isinstance(langs, dict) or len(langs) > 30:
            raise ValueError("Campo 'cv.languages' deve ser um objeto com até 30 idiomas.")
        if not all(isinstance(k, str) and isinstance(v, str) for k, v in langs.items()):
            raise ValueError("Campo 'cv.languages' deve mapear textos para textos.")
        cleaned["languages"] = {k[:60]: v[:60] for k, v in langs.items()}

    return cleaned


def analyze_ats(
    job: Mapping[str, Any],
    cv: Mapping[str, Any],
    profile: Mapping[str, Any],
    *,
    cv_source: str = "kit",
) -> dict[str, Any]:
    """Avalia a aderência ATS determinística do CV à vaga (100% offline, mesma entrada → mesma saída)."""
    extracted = _extract_job_keywords(job, profile)
    cv_text = _collect_cv_text(cv)
    cv_norm = normalize_text(cv_text)
    word_count = len(_WORD_RE.findall(cv_text))
    estimated_pages = max(1, math.ceil(word_count / WORDS_PER_PAGE_ESTIMATE)) if word_count > 0 else 1

    profile_sources = _build_profile_sources(profile)

    present: list[dict[str, Any]] = []
    missing_in_profile: list[dict[str, Any]] = []
    profile_gaps: list[dict[str, Any]] = []
    present_weight = 0
    total_weight = sum(kw.effective_weight for kw in extracted)

    for kw in extracted:
        cv_count = len(kw.pattern.findall(cv_norm))
        if cv_count >= 1:
            present_weight += kw.effective_weight
            is_excessive = cv_count >= EXCESSIVE_KEYWORD_COUNT or (
                word_count >= 100 and (cv_count / word_count) > EXCESSIVE_KEYWORD_RATIO
            )
            if is_excessive:
                density = "excessive"
            elif cv_count == 1 and (kw.in_title or kw.job_occurrences >= 3):
                density = "low"
            else:
                density = "ideal"
            present.append(
                {
                    "label": kw.label,
                    "weight": kw.weight,
                    "in_title": kw.in_title,
                    "job_occurrences": kw.job_occurrences,
                    "cv_count": cv_count,
                    "density": density,
                }
            )
        else:
            in_prof, evidence, add_value = _find_in_profile(kw, profile_sources)
            if in_prof:
                missing_in_profile.append(
                    {
                        "label": kw.label,
                        "weight": kw.weight,
                        "in_title": kw.in_title,
                        "job_occurrences": kw.job_occurrences,
                        "profile_evidence": evidence,
                        "add_value": add_value,
                    }
                )
            else:
                profile_gaps.append(
                    {
                        "label": kw.label,
                        "weight": kw.weight,
                        "in_title": kw.in_title,
                        "job_occurrences": kw.job_occurrences,
                    }
                )

    checklist, structure_points_raw = _build_checklist(
        job,
        cv,
        profile,
        extracted=extracted,
        present=present,
        word_count=word_count,
        estimated_pages=estimated_pages,
    )
    structure_points = round(structure_points_raw)

    total_keywords = len(extracted)
    if total_keywords > 0 and total_weight > 0:
        score_basis = "full"
        keyword_points: int | None = round(70 * present_weight / total_weight)
        score = min(100, max(0, keyword_points + structure_points))
    else:
        score_basis = "structure_only"
        keyword_points = None
        score = min(100, max(0, round(100 * structure_points_raw / 30.0)))

    # Metadados recomendados: APENAS interseção real (present) complementada com cv.skills reais.
    # Nunca inclui profile_gaps nem termos ausentes do CV atual.
    recommended: list[str] = []
    seen_meta: set[str] = set()
    for item in present:
        lbl = _collapse_ws(item["label"])
        key = normalize_text(lbl)
        if lbl and key not in seen_meta:
            seen_meta.add(key)
            recommended.append(lbl)
    for skill in cv.get("skills") or []:
        if len(recommended) >= MAX_METADATA_KEYWORDS:
            break
        lbl = _collapse_ws(skill)
        key = normalize_text(lbl)
        if lbl and key not in seen_meta:
            seen_meta.add(key)
            recommended.append(lbl)
    recommended = recommended[:MAX_METADATA_KEYWORDS]

    return {
        "schema_version": SCHEMA_VERSION,
        "cv_source": "kit" if cv_source == "kit" else "profile",
        "score": score,
        "score_basis": score_basis,
        "breakdown": {
            "keyword_points": keyword_points,
            "keyword_max": 70,
            "structure_points": structure_points,
            "structure_max": 30,
        },
        "stats": {
            "word_count": word_count,
            "estimated_pages": estimated_pages,
            "total_keywords": total_keywords,
            "present_count": len(present),
            "missing_in_profile_count": len(missing_in_profile),
            "gap_count": len(profile_gaps),
        },
        "keywords": {
            "present": present,
            "missing_from_cv_in_profile": missing_in_profile,
            "profile_gaps": profile_gaps,
        },
        "checklist": checklist,
        "recommended_metadata_keywords": recommended,
    }


def build_job_cv_metadata(
    job: Mapping[str, Any],
    cv: Mapping[str, Any],
    profile: Mapping[str, Any],
    *,
    ats_report: Mapping[str, Any] | None = None,
) -> CvMetadata:
    """Constrói CvMetadata sob medida para a vaga com apenas palavras-chave reais do currículo."""
    report = ats_report if ats_report is not None else analyze_ats(job, cv, profile, cv_source="kit")
    title = (
        _collapse_ws(field_text(cv.get("headline")))
        or _collapse_ws(profile.get("target_role"))
        or "Currículo"
    )
    creator = _collapse_ws(profile.get("name"))
    description = _collapse_ws(field_text(cv.get("summary")))[:500]
    keywords = tuple(
        _collapse_ws(k)
        for k in (report.get("recommended_metadata_keywords") or [])[:MAX_METADATA_KEYWORDS]
        if _collapse_ws(k)
    )
    return CvMetadata(
        title=title[:200],
        creator=creator[:200],
        description=description,
        keywords=keywords,
        category="Currículo",
    )
