"""Filtros geográficos, de modalidade, senioridade e relevância técnica."""

from __future__ import annotations

import re
import unicodedata
from typing import Any

from job_agent.models import LEVEL_LABELS, RawJob
from job_agent.profile_prefs import resolve_preferences
from job_agent.tracks import Track, resolve_tracks

_FOREIGN_ONLY_PATTERNS = (
    r"\bus\s+only\b",
    r"\busa\s+only\b",
    r"\bu\.s\.\s+only\b",
    r"\bunited\s+states\s+only\b",
    r"\bmust\s+reside\s+in\s+the\s+u\.?s\.?\b",
    r"\bmust\s+be\s+(?:located|based)\s+in\s+the\s+u\.?s\.?\b",
    r"\bwork\s+authorization\s+in\s+the\s+(?:us|usa|united states)\b",
    r"\beurope\s+only\b",
    r"\beu\s+only\b",
    r"\buk\s+only\b",
    r"\bcanada\s+only\b",
    r"\bemea\s+only\b",
    r"\bapac\s+only\b",
)

_SPANISH_MARKERS = (
    r"\brequisitos\s+excluyentes\b",
    r"\bresponsabilidades\s+y\s+atribuciones\b",
    r"\bconocimientos\s+solidos\b",
    r"\bsumarse\s+a\s+un\s+equipo\b",
    r"\bsemi\s+senior\b",
    r"\btrabajaras\b",
    r"\bdesarrollo\s+backend\b",
    r"\bexperiencia\s+en\s+desarrollo\b",
    r"\bbuenas\s+practicas\s+de\s+desarrollo\b",
    r"\bunete\s+a\b",
    r"\bnuestro\s+equipo\b",
)

_BRAZIL_PT_MARKERS = (
    r"\bbrasil\b",
    r"\bbrazil\b",
    r"\bportugues\b",
    r"\bdesenvolvedor\b",
    r"\bconhecimentos\b",
    r"\bexperiencia\s+com\b",
    r"\brequisitos\s+e\s+qualificacoes\b",
)

# Marcadores de texto em português (sem "brasil/brazil", que também aparece em vagas em inglês)
_PT_LANGUAGE_MARKERS = tuple(m for m in _BRAZIL_PT_MARKERS if "bra" not in m)

_ENGLISH_MARKERS_RE = re.compile(
    r"\b(?:we|you|our|the|and|with|experience|requirements|team|years)\b"
)
_ACCEPTS_BRAZIL_RE = re.compile(
    r"\b(?:brazil|brasil|latam|latin\s+america|south\s+america|americas|worldwide|anywhere|global(?:ly)?|contractor)\b"
    r"|\busd\b|us\$"
)

_REMOTE_NEGATION_PATTERNS = (
    r"\bnao\s+(?:e|eh|sera|aceita)?\s*remoto\b",
    r"\bsem\s+(?:modelo|opcao|regime)\s+remoto\b",
    r"\b100%\s*presencial\b",
    r"\bapenas\s+presencial\b",
    r"\bsomente\s+presencial\b",
)

_REMOTE_POSITIVE_PATTERNS = (
    r"\b100%\s*remoto\b",
    r"\btrabalho\s+remoto\b",
    r"\bmodelo\s+remoto\b",
    r"\bregime\s+remoto\b",
    r"\bvaga\s+remota\b",
    r"\bhome[\s-]*office\b",
    r"\bteletrabalho\b",
    r"\banywhere\b",
    r"\bremoto\b",
    r"\bremote\b",
)

_HYBRID_PATTERNS = (r"\bhibrid[oa]\b", r"\bhybrid\b")

_NON_DEV_TITLE_ROLES = (
    r"\bvendedor\b",
    r"\bvendas\b",
    r"\bcomercial\b",
    r"\bsdr\b",
    r"\bbdr\b",
    r"\brecrutador\b",
    r"\brh\b",
    r"\brecursos\s+humanos\b",
    r"\bmarketing\b",
    r"\bmotorista\b",
    r"\bfinanceiro\b",
    r"\bcontabil\b",
    r"\badvocacia\b",
    r"\badvogado\b",
    r"\benfermagem\b",
    r"\batendimento\s+ao\s+cliente\b",
    r"\bsuporte\s+n1\b",
)

# Cargos de design: fora de TI, exceto quando a trilha de UX/UI está ativa
_DESIGN_TITLE_ROLES = (
    r"\bdesigner\b",
    r"\bux/ui\b",
    r"\bui/ux\b",
)
DESIGN_TRACK_ID = "ux-ui"

def normalize_text(text: str) -> str:
    """Remove acentos, converte para minúsculas e normaliza espaços."""
    if not text:
        return ""
    decomposed = unicodedata.normalize("NFKD", text)
    ascii_only = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return " ".join(ascii_only.lower().split())


_UF_NAMES: dict[str, str] = {
    "ac": "acre", "al": "alagoas", "ap": "amapa", "am": "amazonas", "ba": "bahia",
    "ce": "ceara", "df": "distrito federal", "es": "espirito santo", "go": "goias",
    "ma": "maranhao", "mt": "mato grosso", "ms": "mato grosso do sul", "mg": "minas gerais",
    "pa": "para", "pb": "paraiba", "pr": "parana", "pe": "pernambuco", "pi": "piaui",
    "rj": "rio de janeiro", "rn": "rio grande do norte", "rs": "rio grande do sul",
    "ro": "rondonia", "rr": "roraima", "sc": "santa catarina", "sp": "sao paulo",
    "se": "sergipe", "to": "tocantins",
}
_NAME_TO_UF = {name: uf for uf, name in _UF_NAMES.items()}

_LOCAL_CONTEXT_RE = r"\b(?:presencial|hibrid[oa]|atuacao|escritorio|unidade|em|para)\s+(?:em\s+)?"
# Regiões metropolitanas citadas no lugar do estado (ex.: "Santos (Baixada Santista)")
_REGION_ALIASES: dict[str, str] = {
    "baixada santista": "sp",
    "grande sao paulo": "sp",
    "abc paulista": "sp",
    "vale do paraiba": "sp",
    "grande rio": "rj",
    "grande bh": "mg",
    "grande porto alegre": "rs",
    "grande recife": "pe",
    "grande curitiba": "pr",
    "grande florianopolis": "sc",
}
_NEAR_CITY_CHARS = 40


def _expand_states(states: list[str] | tuple[str, ...]) -> set[str]:
    """Normaliza estados do perfil: sigla, nome por extenso e regiões metropolitanas do estado."""
    expanded: set[str] = set()
    for raw in states:
        norm = normalize_text(raw)
        if not norm:
            continue
        expanded.add(norm)
        if norm in _UF_NAMES:
            expanded.add(_UF_NAMES[norm])
        if norm in _NAME_TO_UF:
            expanded.add(_NAME_TO_UF[norm])
    ufs = {s for s in expanded if s in _UF_NAMES}
    expanded.update(region for region, uf in _REGION_ALIASES.items() if uf in ufs)
    return expanded


def _city_label(city: str, states: list[str] | tuple[str, ...]) -> str:
    uf = next((s.strip().upper() for s in states if len(s.strip()) == 2), "")
    if not uf:
        uf = next((s.strip() for s in states if s.strip()), "")
    return f"{city.strip()} - {uf}" if uf else city.strip()


def matches_allowed_city(
    city: str,
    state: str,
    text: str,
    allowed_cities: list[str] | tuple[str, ...],
    allowed_states: list[str] | tuple[str, ...],
) -> str | None:
    """Verifica se a vaga é numa das cidades do perfil; devolve o rótulo 'Cidade - UF' ou None."""
    states_norm = _expand_states(allowed_states)
    city_norm = normalize_text(city)
    state_norm = normalize_text(state)
    text_norm = normalize_text(text)
    state_alt = "|".join(re.escape(s) for s in sorted(states_norm, key=len, reverse=True))

    # A cidade precisa terminar o nome do lugar ("Santos -", "Santos,", "Santos (", fim do texto ou estado),
    # para não casar "Santos Dumont" nem "São José dos Campos"
    state_follow = rf"|\s+(?:{state_alt})\b" if state_alt else ""
    end_of_place = rf"(?=\s*(?:[-/,|(.;:]|$){state_follow})"

    for allowed in allowed_cities:
        target = normalize_text(allowed)
        if not target:
            continue
        label = _city_label(allowed, allowed_states)
        city_re = re.escape(target)
        if city_norm == target and (not states_norm or not state_norm or state_norm in states_norm):
            return label
        if state_alt and re.search(rf"\b{city_re}\s*[-/,|(]\s*(?:{state_alt})\b", text_norm):
            return label
        for match in re.finditer(rf"{_LOCAL_CONTEXT_RE}{city_re}{end_of_place}", text_norm):
            if not states_norm:
                return label
            nearby = text_norm[match.end() : match.end() + _NEAR_CITY_CHARS]
            if re.search(rf"\b(?:{state_alt})\b", nearby):
                return label
    return None


def _matches_any(patterns: tuple[str, ...], text: str) -> bool:
    return any(re.search(pattern, text) for pattern in patterns)


def is_spanish_only_latam(raw_text: str, normalized_text: str | None = None) -> bool:
    """Identifica vagas publicadas apenas em espanhol (ex.: Latam fora do Brasil)."""
    norm = normalized_text if normalized_text is not None else normalize_text(raw_text)
    if _matches_any(_BRAZIL_PT_MARKERS, norm):
        return False
    if "¡" in raw_text or "¿" in raw_text:
        return True
    spanish_hits = sum(1 for pattern in _SPANISH_MARKERS if re.search(pattern, norm))
    return spanish_hits >= 2


_PORTUGUESE_STOPWORDS_RE = re.compile(
    r"\b(?:voce|para|com|nao|vaga|que|de|da|do|em|uma|um|os|as|na|no|pelo|pela|sera|sobre|"
    r"experiencia|conhecimento|requisitos|atuacao|trabalho|empresa)\b"
)


def is_english_text(raw_text: str) -> bool:
    """Texto predominantemente em inglês: ≥ 3 marcadores em inglês e mais do que palavras comuns em português."""
    norm = normalize_text(raw_text)
    if _matches_any(_PT_LANGUAGE_MARKERS, norm):
        return False
    english = len(_ENGLISH_MARKERS_RE.findall(norm))
    portuguese = len(_PORTUGUESE_STOPWORDS_RE.findall(norm))
    return english >= 3 and english > portuguese


def accepts_brazil_candidates(combined_norm: str) -> bool:
    """Sinais de que uma vaga remota do exterior aceita candidatos do Brasil."""
    return bool(_ACCEPTS_BRAZIL_RE.search(combined_norm))


def _classify(
    title: str,
    location: str,
    description: str,
    is_remote_hint: bool | None = None,
    city: str = "",
    state: str = "",
    modality_hint: str = "",
    labels: list[str] | tuple[str, ...] = (),
    preferences: dict[str, Any] | None = None,
) -> tuple[str | None, str, str]:
    """Classifica modalidade; devolve (modalidade | None, motivo, rótulo de local)."""
    resolved = resolve_preferences(preferences)
    allow_remote = resolved.allow_remote_brazil
    allow_hybrid_local = resolved.accept_hybrid
    allow_onsite_local = resolved.accept_onsite

    labels_norm = normalize_text(" ".join(labels))
    header_norm = normalize_text(f"{title} {location} {city} {state} {labels_norm}")
    desc_norm = normalize_text(description)
    combined_norm = f"{header_norm} {desc_norm}".strip()

    if _matches_any(_FOREIGN_ONLY_PATTERNS, combined_norm):
        return None, "Vaga restrita a candidatos fora do Brasil", ""

    if is_spanish_only_latam(f"{title}\n{location}\n{description}", combined_norm):
        return None, "Vaga em espanhol (Latam fora do foco Brasil)", ""

    hint_norm = normalize_text(modality_hint)
    has_negated_remote = _matches_any(_REMOTE_NEGATION_PATTERNS, combined_norm)

    # Sinais explícitos de remoto no cabeçalho/labels ou hint da plataforma
    header_remote = _matches_any(_REMOTE_POSITIVE_PATTERNS, header_norm)
    desc_remote = _matches_any(_REMOTE_POSITIVE_PATTERNS, desc_norm)

    explicit_non_remote_hint = (
        is_remote_hint is False and hint_norm in ("hibrido", "hybrid", "presencial", "onsite", "on-site")
    )

    is_remote = False
    if is_remote_hint is True or hint_norm in ("remoto", "remote"):
        is_remote = True
    elif header_remote and not has_negated_remote:
        is_remote = True
    elif desc_remote and not has_negated_remote and not explicit_non_remote_hint:
        # Evita aceitar vaga híbrida/presencial explícita em outra cidade só porque cita "remoto" em outro contexto
        if not _matches_any(_HYBRID_PATTERNS, header_norm):
            is_remote = True

    if is_remote:
        if resolved.allow_remote_international and is_english_text(f"{title}\n{location}\n{description}"):
            if accepts_brazil_candidates(combined_norm):
                return "remoto_internacional", "", "Remoto (Internacional)"
            return None, "Vaga remota internacional sem indicação de aceitar candidatos do Brasil", ""
        if not allow_remote:
            return None, "Modalidade remota desabilitada nas preferências", ""
        return "remoto", "", "Remoto (Brasil)"

    labels_place = ", ".join(labels)
    local_label = matches_allowed_city(
        city,
        state,
        f"{location}\n{labels_place}\n{title}\n{description}",
        resolved.allowed_cities,
        resolved.allowed_states,
    )
    if local_label:
        is_hybrid = hint_norm in ("hibrido", "hybrid") or _matches_any(_HYBRID_PATTERNS, combined_norm)
        if is_hybrid:
            if not allow_hybrid_local:
                return None, "Modalidade híbrida desabilitada nas preferências", ""
            return "hibrido", "", local_label
        if not allow_onsite_local:
            return None, "Modalidade presencial desabilitada nas preferências", ""
        return "presencial", "", local_label

    return None, "Fora da área permitida (nem remoto nem cidades do perfil)", ""


def classify_modality(
    title: str,
    location: str,
    description: str,
    is_remote_hint: bool | None = None,
    city: str = "",
    state: str = "",
    modality_hint: str = "",
    labels: list[str] | tuple[str, ...] = (),
    preferences: dict[str, Any] | None = None,
) -> tuple[str | None, str]:
    """Classifica modalidade e valida restrição geográfica (remoto ou cidades do perfil)."""
    modality, reason, _label = _classify(
        title, location, description, is_remote_hint, city, state, modality_hint, labels, preferences
    )
    return modality, reason


def detect_seniority(
    title: str,
    description: str = "",
    labels: list[str] | tuple[str, ...] = (),
    seniority_hint: str = "",
) -> str:
    """Detecta nível de senioridade priorizando título, hint e labels."""
    header = normalize_text(f"{title} {seniority_hint} {' '.join(labels)}")
    body = normalize_text(description)

    def find_levels(text: str) -> set[str]:
        found: set[str] = set()
        if re.search(
            r"\b(?:junior|jr\.?|trainee|entry[\s-]*level|associado|associate|new\s+grad)\b",
            text,
        ):
            found.add("junior")
        if re.search(r"\b(?:pleno|pl\.?|mid[\s-]*level|intermediario)\b", text):
            found.add("pleno")
        if re.search(
            r"\b(?:staff|principal|especialista|tech\s*lead|lider\s*tecnico|coordenador|gerente|arquiteto|architect)\b",
            text,
        ):
            found.add("lideranca")
        if re.search(r"\b(?:senior|sr\.?)\b", text):
            found.add("senior")
        if re.search(r"\b(?:estagio|estagiario|intern|internship|jovem\s*aprendiz)\b", text):
            found.add("estagio")
        return found

    def top_level(levels: set[str]) -> str | None:
        if "lideranca" in levels:
            return "lideranca"
        if "senior" in levels:
            return "senior"
        return None

    header_levels = find_levels(header)
    if header_levels:
        top = top_level(header_levels)
        if top and "junior" not in header_levels:
            return top
        if "junior" in header_levels:
            return "junior"
        if "pleno" in header_levels:
            return "pleno"
        if "estagio" in header_levels:
            return "estagio"
        if top:
            return top

    body_levels = find_levels(body)
    if body_levels:
        if "junior" in body_levels:
            return "junior"
        top = top_level(body_levels)
        if "pleno" in body_levels and not top:
            return "pleno"
        if "estagio" in body_levels and len(body_levels) == 1:
            return "estagio"
        if top and "pleno" not in body_levels:
            return top

    return "nao_informado"


def extract_min_years_experience(text: str) -> int | None:
    """Extrai exigência mínima explícita de anos de experiência, se houver."""
    norm = normalize_text(text)
    if not norm:
        return None

    patterns = (
        r"(?:entre|de)\s*(\d{1,2})\s*(?:a|e|-)\s*\d{1,2}\s*anos?\s*(?:de\s+)?(?:experiencia|atuacao|pratica)",
        r"(?:minimo\s+(?:de\s+)?|pelo\s+menos\s+|acima\s+de\s+|mais\s+de\s+|a\s+partir\s+de\s+)?(\d{1,2})\s*\+?\s*anos?\s*(?:de\s+)?(?:experiencia|atuacao|pratica|vivencia)",
        r"experiencia\s*(?:minima\s*)?(?:de\s+)?(\d{1,2})\s*\+?\s*anos?",
        r"(?:minimum\s+(?:of\s+)?|at\s+least\s+)?(\d{1,2})\s*\+?\s*(?:to\s+\d{1,2}\s+)?years?\s*(?:of\s+)?experience",
    )
    found: list[int] = []
    for pattern in patterns:
        for match in re.finditer(pattern, norm):
            val = int(match.group(1))
            if 1 <= val <= 12:
                found.append(val)
    return min(found) if found else None




def is_seniority_allowed(
    seniority: str,
    title: str,
    preferences: dict[str, Any] | None = None,
    description: str = "",
) -> tuple[bool, str]:
    """Verifica se o nível e os anos exigidos são compatíveis com os níveis escolhidos no perfil."""
    resolved = resolve_preferences(preferences)
    if seniority != "nao_informado" and seniority not in resolved.target_levels:
        label = LEVEL_LABELS.get(seniority, seniority)
        return False, f"Nível {label} fora dos níveis escolhidos"

    max_years = resolved.max_required_years
    if max_years > 0 and description:
        min_years = extract_min_years_experience(description)
        if min_years is not None and min_years > max_years:
            return (
                False,
                f"Exige {min_years}+ anos de experiência (acima do limite de {max_years} anos)",
            )

    return True, ""


def extract_tags(text: str, tracks: list[Track] | tuple[Track, ...] | None = None) -> list[str]:
    """Tags padronizadas: rótulos das tecnologias das trilhas que aparecem no texto."""
    norm = normalize_text(text)
    tags: list[str] = []
    for track in tracks if tracks is not None else resolve_tracks([]):
        for skill in track.skills:
            if skill.label not in tags and skill.pattern.search(norm):
                tags.append(skill.label)
    return tags


_AMOUNT = r"\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})?(?:\s*[kK])?"
_SALARY_PATTERNS = (
    # R$ 4.000 | R$ 4.000 - R$ 6.000 | R$ 5k
    rf"R\$\s*{_AMOUNT}(?:\s*(?:-|a|até)\s*R?\$?\s*{_AMOUNT})?",
    # US$ 5,000 | USD 4k - 6k | $4k-$6k | € 3.500 | EUR 3500 | 3.500 €
    rf"(?:US\$|USD|EUR|€|\$)\s*{_AMOUNT}(?:\s*(?:-|a|até|to)\s*(?:US\$|USD|EUR|€|\$)?\s*{_AMOUNT})?",
    rf"{_AMOUNT}\s*(?:€|\bEUR\b|\bUSD\b)",
    r"\b\d{1,2}\s*[kK]\s*(?:-|a|até)\s*\d{1,2}\s*[kK]\b",
)


def extract_salary(text: str) -> str:
    """Extrai faixa salarial em reais, dólares ou euros, se presente."""
    if not text:
        return ""
    for pattern in _SALARY_PATTERNS:
        match = re.search(pattern, text)
        if match:
            return " ".join(match.group(0).split())
    return ""


def _relevant_tracks(
    title: str, description: str, tracks: list[Track] | tuple[Track, ...]
) -> tuple[list[Track], str]:
    title_norm = normalize_text(title)
    combined_norm = normalize_text(f"{title} {description}")

    if _matches_any(_NON_DEV_TITLE_ROLES, title_norm):
        return [], "Cargo fora da área de tecnologia"
    design_active = any(t.id == DESIGN_TRACK_ID for t in tracks)
    if _matches_any(_DESIGN_TITLE_ROLES, title_norm) and not design_active:
        return [], "Cargo fora da área de tecnologia"

    title_hits = [t for t in tracks if any(p.search(title_norm) for p in t.titles)]

    accepted: list[Track] = []
    for track in tracks:
        if any(p.search(title_norm) for p in track.title_exclude):
            continue
        if track in title_hits or any(p.search(combined_norm) for p in track.relevance):
            accepted.append(track)
    if not accepted:
        names = ", ".join(t.name for t in tracks)
        return [], f"Fora das trilhas escolhidas ({names})"
    return accepted, ""


def match_tracks(
    title: str, description: str, tracks: list[Track] | tuple[Track, ...]
) -> list[Track]:
    """Trilhas escolhidas que aceitam a vaga (título não excluído e cargo ou tecnologia da área)."""
    accepted, _reason = _relevant_tracks(title, description, tracks)
    return accepted


def evaluate_filters(
    raw_job: RawJob, preferences: dict[str, Any] | None = None
) -> tuple[bool, str, dict[str, Any]]:
    """Executa todos os filtros e retorna metadados normalizados para persistência."""
    prefs = preferences or {}
    resolved = resolve_preferences(prefs)
    tracks = resolve_tracks(resolved.tracks)
    labels_text = " ".join(raw_job.labels)
    combined_text = f"{raw_job.title}\n{raw_job.location}\n{labels_text}\n{raw_job.description}"

    tags = extract_tags(combined_text, tracks)
    accepted_tracks, reason = _relevant_tracks(
        raw_job.title, f"{labels_text}\n{raw_job.description}", tracks
    )
    if not accepted_tracks:
        return False, reason, {}

    seniority = detect_seniority(
        raw_job.title,
        raw_job.description,
        labels=raw_job.labels,
        seniority_hint=raw_job.seniority_hint,
    )
    seniority_ok, reason = is_seniority_allowed(
        seniority, raw_job.title, prefs, description=raw_job.description
    )
    if not seniority_ok:
        return False, reason, {}

    modality, reason, location_label = _classify(
        title=raw_job.title,
        location=raw_job.location,
        description=raw_job.description,
        is_remote_hint=raw_job.is_remote_hint,
        city=raw_job.city,
        state=raw_job.state,
        modality_hint=raw_job.modality_hint,
        labels=raw_job.labels,
        preferences=prefs,
    )
    if modality is None:
        return False, reason, {}

    salary = raw_job.salary.strip() or extract_salary(raw_job.description)
    location = raw_job.location.strip() or location_label

    metadata = {
        "modality": modality,
        "seniority": seniority,
        "tags": tags,
        "salary": salary,
        "location": location,
        "tracks": [t.id for t in accepted_tracks],
    }
    return True, "", metadata
