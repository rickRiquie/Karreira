"""Pacote de candidatura por vaga: CV ajustado, mensagem, respostas e checklist (offline primeiro).

O pacote local é determinístico e sem rede. A IA (opcional) só reordena por índice e reescreve
textos; tudo que ela escreve passa pelo fact_guard e, se falhar, o campo volta ao texto local.
Cargo, empresa, período, formação, certificações e idiomas são sempre copiados do perfil.
"""

from __future__ import annotations

import copy
import json
import re
from datetime import datetime, timezone
from typing import Any

from job_agent import fact_guard
from job_agent.ai_providers.sanitize import _clean_model_text, _strip_format_chars
from job_agent.exporter import md_inline
from job_agent.filters import extract_min_years_experience, is_english_text, normalize_text
from job_agent.models import JobAnalysis
from job_agent.profile_prefs import resolve_preferences
from job_agent.tracks import get_tracks, resolve_tracks

SCHEMA_VERSION = 1
MAX_FIELD_CHARS = 2000
MAX_ORIGINAL_CHARS = 4000
MAX_KIT_BYTES = 256 * 1024
MAX_CHECKLIST_ITEMS = 30
MAX_AI_EXTRA_REQUIREMENTS = 8
FIELD_ORIGINS = ("profile", "local", "ai", "user")
CHECK_STATUSES = ("met", "gap", "check")
ANSWER_IDS = ("about_you", "why_company", "why_role", "availability", "salary", "english")
ANSWER_QUESTIONS: dict[str, str] = {
    "about_you": "Fale sobre você",
    "why_company": "Por que esta empresa?",
    "why_role": "Por que esta vaga?",
    "availability": "Disponibilidade para início",
    "salary": "Pretensão salarial",
    "english": "Nível de inglês",
}
AI_ANSWER_IDS = ("about_you", "why_company", "why_role")  # a IA nunca responde os outros
REVIEW_WARNING = "Revise antes de enviar: a IA pode exagerar."
GUARD_WARNING = "A IA citou algo que não está no seu perfil ({kinds}); usei o texto local neste campo: {field}."
_KIND_LABELS = {
    "number": "número",
    "technology": "tecnologia",
    "certification": "certificação",
    "language": "idioma",
    "proper_noun": "nome de empresa",
}
_LINK_RE = re.compile(r"(?:https?://|www\.)\S+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", re.IGNORECASE)
_SENSITIVE_EXTRA_REQ_RE = re.compile(
    r"\b(?:cpf|rg|cnh|cnpj|titulo\s+de\s+eleitor|passaporte|"
    r"telefone|celular|whatsapp|wpp|zap|"
    r"senha|senhas|password|chave\s+privada|"
    r"conta\s+bancaria|dados\s+bancarios|agencia\s+e\s+conta|pix|chave\s+pix|"
    r"cartao|cartao\s+de\s+credito|cartao\s+de\s+debito|cvv|"
    r"endereco\s+residencial|comprovante\s+de\s+residencia|data\s+de\s+nascimento)\b"
)
_ENGLISH_KEY_RE = re.compile(r"\b(?:ingles|english)\b")
_MODALITY_LABELS = {
    "remoto": "Remoto (Brasil)",
    "remoto_internacional": "Remoto (internacional)",
    "hibrido": "Híbrido",
    "presencial": "Presencial",
}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def make_field(
    text: Any, origin: str, original: str | None = None, flags: list[dict[str, Any]] | None = None
) -> dict[str, Any]:
    return {
        "text": str(text or "")[:MAX_FIELD_CHARS],
        "origin": origin,
        "edited": False,
        "flags": list(flags or []),
        "original": original[:MAX_ORIGINAL_CHARS] if isinstance(original, str) else None,
    }


# --------------------------------------------------------------------------- matching local
def _job_text(job: dict[str, Any]) -> str:
    tags = " ".join(str(t) for t in job.get("tags") or [])
    return normalize_text(f"{job.get('title') or ''}\n{tags}\n{job.get('description') or ''}")


def _job_tracks(job: dict[str, Any], profile: dict[str, Any]) -> list[Any]:
    catalog = get_tracks()
    tracks = []
    if job.get("track") in catalog:
        tracks.append(catalog[job["track"]])
    for track in resolve_tracks(resolve_preferences(profile.get("preferences")).tracks):
        if track not in tracks:
            tracks.append(track)
    return tracks


def _job_patterns(job: dict[str, Any], profile: dict[str, Any]) -> list[re.Pattern[str]]:
    job_norm = _job_text(job)
    patterns: list[re.Pattern[str]] = []
    for track in get_tracks().values():
        for skill in track.skills:
            if skill.pattern.search(job_norm) and skill.pattern not in patterns:
                patterns.append(skill.pattern)
    return patterns


def _mentions_job(text: str, job_patterns: list[re.Pattern[str]], job_norm: str) -> int:
    """Quantas tecnologias da vaga o texto cita (padrões das trilhas + literal)."""
    norm = normalize_text(text)
    if not norm:
        return 0
    hits = sum(1 for p in job_patterns if p.search(norm))
    if not hits and re.search(rf"(?<![\w]){re.escape(norm)}(?![\w])", job_norm):
        hits = 1
    return hits


def _stable_order(items: list[Any], score) -> list[int]:
    """Índices ordenados por pontuação decrescente, mantendo a ordem original no empate."""
    return sorted(range(len(items)), key=lambda i: (-score(items[i]), i))


# ------------------------------------------------------------------------------- pacote local
def _profile_lists(profile: dict[str, Any]) -> tuple[list[str], list[dict[str, Any]]]:
    skills = [str(s).strip() for s in profile.get("core_skills") or [] if str(s or "").strip()]
    experience = [e for e in profile.get("experience") or [] if isinstance(e, dict)]
    return skills, experience


def _english_level(profile: dict[str, Any]) -> str:
    languages = profile.get("languages") or {}
    if isinstance(languages, dict):
        for key, value in languages.items():
            if _ENGLISH_KEY_RE.search(normalize_text(str(key))) and str(value or "").strip():
                return str(value).strip()
    return ""


def _build_cv(job: dict[str, Any], profile: dict[str, Any]) -> dict[str, Any]:
    job_norm = _job_text(job)
    patterns = _job_patterns(job, profile)
    skills, experience = _profile_lists(profile)

    skill_order = _stable_order(skills, lambda s: _mentions_job(s, patterns, job_norm))

    def exp_score(exp: dict[str, Any]) -> int:
        highlights = [str(h) for h in exp.get("highlights") or []]
        return sum(_mentions_job(h, patterns, job_norm) for h in highlights) + _mentions_job(
            str(exp.get("role") or ""), patterns, job_norm
        )

    exp_order = _stable_order(experience, exp_score)
    cv_experience = []
    for idx in exp_order:
        exp = experience[idx]
        highlights = [str(h).strip() for h in exp.get("highlights") or [] if str(h or "").strip()]
        h_order = _stable_order(highlights, lambda h: _mentions_job(h, patterns, job_norm))
        cv_experience.append(
            {
                "profile_index": idx,
                "role": str(exp.get("role") or ""),
                "company": str(exp.get("company") or ""),
                "period": str(exp.get("period") or ""),
                "highlights": [
                    {**make_field(highlights[h], "profile", original=highlights[h]), "profile_index": h}
                    for h in h_order
                ],
            }
        )
    target_role = str(profile.get("target_role") or "")
    summary = str(profile.get("summary") or "")
    return {
        "headline": make_field(target_role, "profile", original=target_role),
        "summary": make_field(summary, "profile", original=summary),
        "skills": [skills[i] for i in skill_order],
        "skills_original_order": skill_order,
        "experience": cv_experience,
        "experience_original_order": exp_order,
        "education": copy.deepcopy(profile.get("education") or []),
        "certifications": copy.deepcopy(profile.get("certifications") or []),
        "languages": copy.deepcopy(profile.get("languages") or {}),
    }


def _salary_suggestion(salary_info: dict[str, Any] | None) -> dict[str, Any] | None:
    if not isinstance(salary_info, dict) or not salary_info.get("display"):
        return None
    regime_label = str(salary_info.get("regime_label") or "")
    text = str(salary_info["display"]) + (f" ({regime_label})" if regime_label else "")
    return {
        "text": text,
        "min": salary_info.get("min"),
        "max": salary_info.get("max"),
        "currency": salary_info.get("currency"),
        "regime": salary_info.get("regime"),
        "source": salary_info.get("source"),
        "source_label": salary_info.get("source_label") or "",
        "requires_confirmation": True,
    }


def _answer(answer_id: str, text: str, needs_input: bool, origin: str = "local") -> dict[str, Any]:
    return {
        "id": answer_id,
        "question": ANSWER_QUESTIONS[answer_id],
        "answer": make_field(text, origin),
        "needs_input": needs_input,
    }


def _build_answers(
    job: dict[str, Any], profile: dict[str, Any], cv: dict[str, Any], strengths: list[str],
    salary: dict[str, Any] | None,
) -> list[dict[str, Any]]:
    name = str(profile.get("name") or "").strip()
    role = str(profile.get("target_role") or "").strip()
    summary = str(profile.get("summary") or "").strip()
    company = str(job.get("company") or "a empresa").strip()
    title = str(job.get("title") or "esta vaga").strip()
    top_skills = ", ".join(cv["skills"][:4])

    intro = f"Sou {name.split()[0]}, {role}." if name and role else (f"Atuo como {role}." if role else "")
    about = " ".join(p for p in (intro, summary, f"Trabalho com {top_skills}." if top_skills else "") if p)
    why_company = (
        f"A vaga de {title} na {company} combina com o que eu faço"
        + (f" ({', '.join(strengths[:3])})" if strengths else "")
        + ". [preencha: o que você conhece e admira na empresa]"
    )
    why_role = (
        f"A vaga pede {', '.join(strengths[:4])}, que estão no meu perfil, e está alinhada ao meu objetivo de atuar como {role}."
        if strengths and role
        else f"A vaga está alinhada ao meu objetivo de atuar como {role}. [preencha: o que te atrai nesta vaga]"
    )
    english = _english_level(profile)
    answers = [
        _answer("about_you", about or "[preencha: fale um pouco sobre você]", not about),
        _answer("why_company", why_company, True),
        _answer("why_role", why_role, "[preencha" in why_role),
        _answer("availability", "[preencha: sua disponibilidade para início]", True),
        _answer(
            "salary",
            f"Minha pretensão é {salary['text']}. [confirme o valor]" if salary else "[preencha: sua pretensão salarial]",
            True,
        ),
        _answer(
            "english",
            f"Meu nível de inglês é {english}." if english else "[preencha: seu nível de inglês]",
            not english,
        ),
    ]
    return answers


def _evidence(pattern: re.Pattern[str], profile: dict[str, Any]) -> str:
    skills, experience = _profile_lists(profile)
    for skill in skills:
        if pattern.search(normalize_text(skill)):
            return f"Competência: {skill}"
    for exp in experience:
        for h in exp.get("highlights") or []:
            if pattern.search(normalize_text(str(h))):
                return f"{exp.get('company') or 'Experiência'}: {h}"[:300]
    for key in ("summary", "differentials", "certifications"):
        for text in fact_guard._flatten(profile.get(key)):
            if pattern.search(normalize_text(text)):
                return text[:300]
    return ""


def build_checklist(job: dict[str, Any], profile: dict[str, Any]) -> list[dict[str, Any]]:
    """Requisitos da vaga x perfil, verificados localmente. 'met' só com evidência no perfil."""
    job_norm = _job_text(job)
    profile_norm = normalize_text(fact_guard.profile_text(profile))
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    for track in _job_tracks(job, profile):
        for skill in track.skills:
            if skill.label in seen or not skill.pattern.search(job_norm):
                continue
            seen.add(skill.label)
            if skill.pattern.search(profile_norm):
                items.append({"requirement": skill.label, "status": "met",
                              "evidence": _evidence(skill.pattern, profile), "origin": "local"})
            else:
                items.append({"requirement": skill.label, "status": "gap", "evidence": "", "origin": "local"})

    description = str(job.get("description") or "")
    years = extract_min_years_experience(description)
    if years:
        periods = "; ".join(
            f"{e.get('company')}: {e.get('period')}" for e in _profile_lists(profile)[1] if e.get("period")
        )
        items.append({"requirement": f"{years}+ anos de experiência", "status": "check",
                      "evidence": periods[:300], "origin": "local"})
    if is_english_text(description) or _ENGLISH_KEY_RE.search(job_norm):
        level = _english_level(profile)
        items.append({"requirement": "Inglês", "status": "check",
                      "evidence": f"Inglês: {level}" if level else "", "origin": "local"})
    modality = str(job.get("modality") or "")
    if modality in _MODALITY_LABELS:
        items.append({"requirement": f"Modalidade: {_MODALITY_LABELS[modality]}", "status": "check",
                      "evidence": str(profile.get("location") or "")[:200], "origin": "local"})
    return items[:MAX_CHECKLIST_ITEMS]


def build_local_kit(
    job: dict[str, Any],
    profile: dict[str, Any],
    analysis: JobAnalysis | None = None,
    salary_info: dict[str, Any] | None = None,
    *,
    now: str | None = None,
) -> dict[str, Any]:
    """Pacote 100% local e determinístico (mesma entrada → mesma saída)."""
    if analysis is None:
        from job_agent.scorer import heuristic_analyze

        analysis = heuristic_analyze(job, profile)
    timestamp = now or utc_now_iso()
    cv = _build_cv(job, profile)
    salary = _salary_suggestion(salary_info)
    return {
        "schema_version": SCHEMA_VERSION,
        "job_id": int(job.get("id") or 0),
        "source": "local",
        "ai_provider": "",
        "ai_label": "",
        "generated_at": timestamp,
        "updated_at": timestamp,
        "cv": cv,
        "recruiter_message": make_field(analysis.pitch, "local"),
        "answers": _build_answers(job, profile, cv, list(analysis.strengths), salary),
        "salary_suggestion": salary,
        "checklist": build_checklist(job, profile),
        "review_notice": REVIEW_WARNING,
        "warnings": [],
    }


# ------------------------------------------------------------------------------- mescla da IA
def _clean_ai_text(value: Any, max_len: int = MAX_FIELD_CHARS) -> str:
    text = _clean_model_text(value, max_len)
    return " ".join(_LINK_RE.sub("", text).split()) if text else ""


def _valid_indices(raw: Any, size: int) -> list[int]:
    out: list[int] = []
    if not isinstance(raw, list):
        return out
    for item in raw[: size * 2 + 10]:
        if isinstance(item, int) and not isinstance(item, bool) and 0 <= item < size and item not in out:
            out.append(item)
    return out


def _reorder(local_order: list[int], ai_order: list[int]) -> list[int]:
    return ai_order + [i for i in local_order if i not in ai_order]


def _guarded_field(
    raw: Any, local_field: dict[str, Any], label: str, profile: dict[str, Any], job: dict[str, Any],
    warnings: list[str], original: str | None,
) -> dict[str, Any]:
    text = _clean_ai_text(raw)
    if not text:
        return local_field
    violations = fact_guard.check(text, profile, job)
    if violations:
        kinds = sorted({_KIND_LABELS.get(v.kind, v.kind) for v in violations})
        warnings.append(GUARD_WARNING.format(kinds="/".join(kinds), field=label))
        return local_field
    return make_field(text, "ai", original=original, flags=fact_guard.flag_overclaims(text, profile))


def merge_ai_kit(
    local_kit: dict[str, Any], ai_raw: Any, profile: dict[str, Any], job: dict[str, Any]
) -> tuple[dict[str, Any], list[str]]:
    """Aplica a sugestão da IA ao pacote local, campo a campo, com o fact_guard."""
    kit = copy.deepcopy(local_kit)
    warnings: list[str] = []
    if not isinstance(ai_raw, dict):
        warnings.append("A resposta da IA veio fora do formato; usei o pacote local.")
        return kit, warnings

    skills, experience = _profile_lists(profile)
    cv = kit["cv"]

    # Reordenação só por índice; índices inválidos/duplicados são ignorados.
    skill_order = _reorder(cv["skills_original_order"], _valid_indices(ai_raw.get("skill_order"), len(skills)))
    cv["skills_original_order"] = skill_order
    cv["skills"] = [skills[i] for i in skill_order]

    by_index = {item["profile_index"]: item for item in cv["experience"]}
    exp_order = _reorder(cv["experience_original_order"], _valid_indices(ai_raw.get("experience_order"), len(experience)))
    cv["experience_original_order"] = exp_order
    cv["experience"] = [by_index[i] for i in exp_order if i in by_index]

    seen_pairs: set[tuple[int, int]] = set()
    highlights = ai_raw.get("highlights")
    for item in highlights[:60] if isinstance(highlights, list) else []:
        if not isinstance(item, dict):
            continue
        exp_i, h_i = item.get("exp"), item.get("idx")
        if not all(isinstance(v, int) and not isinstance(v, bool) for v in (exp_i, h_i)):
            continue
        if (exp_i, h_i) in seen_pairs or exp_i not in by_index:
            continue
        seen_pairs.add((exp_i, h_i))
        exp_item = by_index[exp_i]
        for pos, field in enumerate(exp_item["highlights"]):
            if field.get("profile_index") == h_i:
                label = f"destaque da experiência em {exp_item['company'] or 'empresa'}"
                new = _guarded_field(item.get("text"), field, label, profile, job, warnings, field["original"])
                new["profile_index"] = h_i
                exp_item["highlights"][pos] = new
                break

    cv["summary"] = _guarded_field(
        ai_raw.get("summary"), cv["summary"], "resumo", profile, job, warnings, str(profile.get("summary") or "")
    )
    kit["recruiter_message"] = _guarded_field(
        ai_raw.get("recruiter_message"), kit["recruiter_message"], "mensagem ao recrutador", profile, job, warnings, None
    )
    answers = ai_raw.get("answers") if isinstance(ai_raw.get("answers"), dict) else {}
    for entry in kit["answers"]:
        if entry["id"] not in AI_ANSWER_IDS or entry["id"] not in answers:
            continue
        new = _guarded_field(
            answers.get(entry["id"]), entry["answer"], f"resposta '{entry['question']}'", profile, job, warnings, None
        )
        if new is not entry["answer"]:
            entry["answer"] = new
            entry["needs_input"] = False

    # Requisitos extras da IA entram sempre como "conferir"; a IA nunca marca "tenho".
    # Descarta itens que peçam dados pessoais sensíveis.
    existing = {normalize_text(i["requirement"]) for i in kit["checklist"]}
    extras = ai_raw.get("extra_requirements")
    added = 0
    for raw in extras if isinstance(extras, list) else []:
        if added >= MAX_AI_EXTRA_REQUIREMENTS or len(kit["checklist"]) >= MAX_CHECKLIST_ITEMS:
            break
        text = _clean_ai_text(raw, 200)
        norm = normalize_text(_strip_format_chars(text))
        if text and norm not in existing and not _SENSITIVE_EXTRA_REQ_RE.search(norm):
            existing.add(norm)
            kit["checklist"].append({"requirement": text, "status": "check", "evidence": "", "origin": "ai"})
            added += 1

    assign_flag_paths(kit)
    kit["warnings"] = list(dict.fromkeys(warnings))
    return kit, kit["warnings"]


def iter_fields(kit: dict[str, Any]):
    """(caminho, Field) de todos os campos editáveis do pacote."""
    cv = kit.get("cv") or {}
    for key in ("headline", "summary"):
        if isinstance(cv.get(key), dict):
            yield f"cv.{key}", cv[key]
    for i, exp in enumerate(cv.get("experience") or []):
        for j, field in enumerate(exp.get("highlights") or []):
            yield f"cv.experience[{i}].highlights[{j}]", field
    if isinstance(kit.get("recruiter_message"), dict):
        yield "recruiter_message", kit["recruiter_message"]
    for i, entry in enumerate(kit.get("answers") or []):
        if isinstance(entry.get("answer"), dict):
            yield f"answers[{i}].answer", entry["answer"]


def assign_flag_paths(kit: dict[str, Any]) -> None:
    for path, field in iter_fields(kit):
        for flag in field.get("flags") or []:
            flag["field_path"] = path


def count_flags(kit: dict[str, Any]) -> int:
    return sum(len(field.get("flags") or []) for _p, field in iter_fields(kit))


def has_user_edits(kit: dict[str, Any] | None) -> bool:
    return bool(kit) and any(field.get("edited") for _p, field in iter_fields(kit))


# ------------------------------------------------------------------------ edição pelo usuário
class KitValidationError(ValueError):
    """Pacote enviado no PUT fora do schema ou dos limites."""


def _require(cond: bool, message: str) -> None:
    if not cond:
        raise KitValidationError(message)


def _text(value: Any, name: str, max_len: int, allow_empty: bool = True) -> str:
    _require(isinstance(value, str), f"'{name}' deve ser texto.")
    _require(len(value) <= max_len, f"'{name}' passa de {max_len} caracteres.")
    _require(allow_empty or bool(value.strip()), f"'{name}' não pode ficar vazio.")
    return value.replace("\x00", "")


def _merge_field(incoming: Any, stored: dict[str, Any] | None, name: str) -> dict[str, Any]:
    _require(isinstance(incoming, dict), f"'{name}' deve ser um campo com 'text'.")
    text = _text(incoming.get("text"), f"{name}.text", MAX_FIELD_CHARS)
    if stored is not None and text == stored.get("text"):
        return copy.deepcopy(stored)
    original = stored.get("original") if stored else None
    field = make_field(text, "user", original=original)
    field["edited"] = True  # texto do usuário é dele: sem fact_guard e sem flags
    if stored and "profile_index" in stored:
        field["profile_index"] = stored["profile_index"]
    return field


def apply_user_edits(stored: dict[str, Any], incoming: Any, *, now: str | None = None) -> dict[str, Any]:
    """Valida o pacote editado e marca como 'user' só os campos cujo texto mudou."""
    _require(isinstance(incoming, dict), "Envie o pacote como objeto JSON.")
    raw_size = len(json.dumps(incoming, ensure_ascii=False).encode("utf-8"))
    _require(raw_size <= MAX_KIT_BYTES, "Pacote passa do limite de 256 KB.")
    kit = copy.deepcopy(stored)

    cv_in = incoming.get("cv")
    _require(isinstance(cv_in, dict), "'cv' é obrigatório.")
    cv = kit["cv"]
    for key in ("headline", "summary"):
        cv[key] = _merge_field(cv_in.get(key), cv.get(key), f"cv.{key}")

    skills = cv_in.get("skills")
    _require(isinstance(skills, list) and len(skills) <= 80, "'cv.skills' deve ser lista (até 80).")
    cv["skills"] = [_text(s, "cv.skills[]", 120) for s in skills]

    exp_in = cv_in.get("experience")
    _require(isinstance(exp_in, list) and len(exp_in) <= 30, "'cv.experience' deve ser lista (até 30).")
    stored_exp = {e.get("profile_index"): e for e in cv.get("experience") or []}
    new_exp = []
    for i, exp in enumerate(exp_in):
        _require(isinstance(exp, dict), f"'cv.experience[{i}]' deve ser objeto.")
        base = stored_exp.get(exp.get("profile_index")) or {}
        stored_h = {h.get("profile_index"): h for h in base.get("highlights") or []}
        h_in = exp.get("highlights")
        _require(isinstance(h_in, list) and len(h_in) <= 40, f"'cv.experience[{i}].highlights' inválido.")
        item = {
            "profile_index": base.get("profile_index", exp.get("profile_index")),
            "role": _text(exp.get("role", base.get("role", "")), "role", 200),
            "company": _text(exp.get("company", base.get("company", "")), "company", 200),
            "period": _text(exp.get("period", base.get("period", "")), "period", 100),
            "highlights": [
                _merge_field(h, stored_h.get(h.get("profile_index")) if isinstance(h, dict) else None,
                             f"cv.experience[{i}].highlights[{j}]")
                for j, h in enumerate(h_in)
            ],
        }
        new_exp.append(item)
    cv["experience"] = new_exp

    kit["recruiter_message"] = _merge_field(incoming.get("recruiter_message"), kit.get("recruiter_message"),
                                            "recruiter_message")

    answers_in = incoming.get("answers")
    _require(isinstance(answers_in, list) and len(answers_in) <= len(ANSWER_IDS), "'answers' inválido.")
    stored_answers = {a["id"]: a for a in kit.get("answers") or []}
    new_answers = []
    for entry in answers_in:
        _require(isinstance(entry, dict) and entry.get("id") in ANSWER_IDS, "Resposta com 'id' inválido.")
        base = stored_answers.get(entry["id"])
        field = _merge_field(entry.get("answer"), base["answer"] if base else None, f"answers.{entry['id']}")
        needs_input = bool(base["needs_input"]) if base and not field["edited"] else False
        new_answers.append({"id": entry["id"], "question": ANSWER_QUESTIONS[entry["id"]],
                            "answer": field, "needs_input": needs_input})
    kit["answers"] = new_answers

    checklist_in = incoming.get("checklist")
    _require(isinstance(checklist_in, list) and len(checklist_in) <= MAX_CHECKLIST_ITEMS, "'checklist' inválido.")
    new_checklist = []
    for item in checklist_in:
        _require(isinstance(item, dict) and item.get("status") in CHECK_STATUSES, "Item do checklist inválido.")
        origin = item.get("origin") if item.get("origin") in ("local", "ai", "user") else "user"
        new_checklist.append({
            "requirement": _text(item.get("requirement"), "checklist.requirement", 200, allow_empty=False),
            "status": item["status"],
            "evidence": _text(item.get("evidence", ""), "checklist.evidence", 300),
            "origin": origin,
        })
    kit["checklist"] = new_checklist

    assign_flag_paths(kit)
    kit["updated_at"] = now or utc_now_iso()
    return kit


# ------------------------------------------------------------------------------------ Markdown
def _md_lines_from_any(value: Any) -> list[str]:
    lines: list[str] = []
    if isinstance(value, dict):
        lines.extend(f"- {md_inline(k)}: {md_inline(v)}" for k, v in value.items())
    elif isinstance(value, list):
        for item in value:
            if isinstance(item, dict):
                lines.append("- " + " — ".join(md_inline(v) for v in item.values() if v))
            elif item:
                lines.append(f"- {md_inline(item)}")
    return lines


def kit_to_markdown(kit: dict[str, Any], job: dict[str, Any]) -> str:
    """Pacote salvo em Markdown, com todo texto externo escapado."""
    cv = kit.get("cv") or {}
    out = [
        f"# Pacote de candidatura — {md_inline(job.get('title'))} · {md_inline(job.get('company'))}",
        "",
        f"> {md_inline(kit.get('review_notice') or REVIEW_WARNING)}",
        "",
        "## CV ajustado",
        "",
        f"**{md_inline((cv.get('headline') or {}).get('text'))}**",
        "",
        md_inline((cv.get("summary") or {}).get("text")),
        "",
        "### Competências",
        "",
        md_inline(" · ".join(cv.get("skills") or [])),
        "",
        "### Experiência",
        "",
    ]
    for exp in cv.get("experience") or []:
        out.append(f"**{md_inline(exp.get('role'))} — {md_inline(exp.get('company'))} — {md_inline(exp.get('period'))}**")
        out.extend(f"- {md_inline(h.get('text'))}" for h in exp.get("highlights") or [] if h.get("text"))
        out.append("")
    for title, key in (("Formação", "education"), ("Certificações", "certifications"), ("Idiomas", "languages")):
        lines = _md_lines_from_any(cv.get(key))
        if lines:
            out += [f"### {title}", "", *lines, ""]
    out += ["## Mensagem ao recrutador", "", md_inline((kit.get("recruiter_message") or {}).get("text")), ""]
    out += ["## Respostas às perguntas comuns", ""]
    for entry in kit.get("answers") or []:
        out += [f"**{md_inline(entry.get('question'))}**", "", md_inline((entry.get("answer") or {}).get("text")), ""]
    salary = kit.get("salary_suggestion")
    if salary:
        out += ["## Pretensão salarial (sugestão)", "",
                f"{md_inline(salary.get('text'))} — origem: {md_inline(salary.get('source_label'))}. Confirme o valor.", ""]
    status_label = {"met": "Tenho", "gap": "Lacuna", "check": "Conferir"}
    out += ["## Checklist de requisitos", ""]
    for item in kit.get("checklist") or []:
        evidence = f" — {md_inline(item.get('evidence'))}" if item.get("evidence") else ""
        out.append(f"- [{status_label.get(item.get('status'), 'Conferir')}] {md_inline(item.get('requirement'))}{evidence}")
    return "\n".join(out).rstrip() + "\n"
