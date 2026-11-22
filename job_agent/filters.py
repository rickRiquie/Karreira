"""Filtros geográficos, de modalidade, senioridade e relevância técnica."""

from __future__ import annotations

import re
import unicodedata
from typing import Any

from job_agent.models import RawJob

_FALSE_POSITIVE_SANTOS = (
    "espirito santo",
    "santos dumont",
    "todos os santos",
    "santo andre",
    "santo amaro",
    "santo antonio",
    "feira de santana",
    "silvio santos",
    "lulu santos",
)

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

_TECH_SIGNALS = (
    "node",
    "node.js",
    "nodejs",
    "typescript",
    "javascript",
    "back-end",
    "backend",
    "api rest",
    "restful",
    "apis",
    "microsservico",
    "microservice",
    "express",
    "nestjs",
    "fastify",
    "sequelize",
    "mongoose",
    "prisma",
    "mysql",
    "postgresql",
    "mongodb",
    "docker",
    "aws",
    "python",
    "deluge",
    "zoho",
    "integrac",
    "fullstack",
    "full-stack",
    "full stack",
    "desenvolvedor",
    "developer",
    "engenharia de software",
    "engenheiro de software",
    "programador",
)

_CORE_NODE_STACK = (
    "node",
    "nodejs",
    "node.js",
    "typescript",
    "javascript",
    "express",
    "nestjs",
    "fastify",
    "sequelize",
    "mongoose",
    "prisma",
    "zoho",
    "deluge",
)

_NON_TARGET_TITLE_STACKS = (
    r"\bjava\b",
    r"\bc#\b",
    r"\b\.net\b",
    r"\bdotnet\b",
    r"\bphp\b",
    r"\blaravel\b",
    r"\bruby\b",
    r"\brails\b",
    r"\bgolang\b",
    r"\bgo\s*(?=[/|,&+-]|$|\)|developer|engineer|dev|backend|back-end|fullstack|pleno|junior|senior)",
    r"\b(?:developer|engineer|desenvolvedor|programador|backend|back-end|fullstack)\b[^a-z0-9]{1,3}go\b",
    r"\brust\b",
    r"\belixir\b",
    r"\bkotlin\b",
    r"\bswift\b",
    r"\bios\b",
    r"\bandroid\b",
    r"\bflutter\b",
    r"\breact\s+native\b",
    r"\bsap\b",
    r"\babap\b",
    r"\bcobol\b",
    r"\bsalesforce\b",
    r"\bdelphi\b",
    r"\bwordpress\b",
)

_NON_TARGET_SPECIALIST_TITLES = (
    r"\bforward\s+deployed\b",
    r"\bsolutions?\s+architect\b",
    r"\bdata\s+engineer\b",
    r"\bml\s+engineer\b",
    r"\bmachine\s+learning\s+engineer\b",
)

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
    r"\bdesigner\b",
    r"\bux/ui\b",
    r"\bui/ux\b",
)

_TAG_PATTERNS: list[tuple[str, str]] = [
    ("Node.js", r"\bnode(?:\.js|js)?\b"),
    ("TypeScript", r"\btypescript\b"),
    ("JavaScript", r"\bjavascript\b"),
    ("APIs REST", r"\b(?:api\s*rest|apis?\s*rest|restful)\b"),
    ("Microsserviços", r"\bmicros?servi[cç]os?\b|\bmicroservices?\b"),
    ("Express", r"\bexpress(?:\.js|js)?\b"),
    ("NestJS", r"\bnest(?:\.js|js)?\b"),
    ("Fastify", r"\bfastify\b"),
    ("MySQL", r"\bmysql\b"),
    ("PostgreSQL", r"\bpostgres(?:ql)?\b"),
    ("MongoDB", r"\bmongo(?:db)?\b"),
    ("Sequelize", r"\bsequelize\b"),
    ("Mongoose", r"\bmongoose\b"),
    ("Prisma", r"\bprisma\b"),
    ("Docker", r"\bdocker\b"),
    ("AWS", r"\baws\b|amazon\s+web\s+services"),
    ("Segurança / OWASP", r"\bowasp\b|\bseguranca\b|\bsecurity\b|\brbac\b"),
    ("Python", r"\bpython\b"),
    ("Zoho / Deluge", r"\bzoho\b|\bdeluge\b"),
    ("Git", r"\bgit(?:hub)?\b"),
    ("Linux", r"\blinux\b"),
    ("Redis", r"\bredis\b"),
    ("GraphQL", r"\bgraphql\b"),
    ("Kubernetes", r"\bkubernetes\b|\bk8s\b"),
    ("IA / LLMs", r"\b(?:llm|gemini|openai|inteligencia\s+artificial|generative\s+ai)\b"),
]


def normalize_text(text: str) -> str:
    """Remove acentos, converte para minúsculas e normaliza espaços."""
    if not text:
        return ""
    decomposed = unicodedata.normalize("NFKD", text)
    ascii_only = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return " ".join(ascii_only.lower().split())


def _strip_santos_false_positives(normalized: str) -> str:
    cleaned = normalized
    for phrase in _FALSE_POSITIVE_SANTOS:
        cleaned = cleaned.replace(phrase, " ")
    return " ".join(cleaned.split())


def is_santos_sp(city: str = "", state: str = "", text: str = "") -> bool:
    """Verifica se a localização se refere especificamente a Santos - SP."""
    city_clean = _strip_santos_false_positives(normalize_text(city))
    state_clean = normalize_text(state)
    text_clean = _strip_santos_false_positives(normalize_text(text))

    if city_clean == "santos" and state_clean in ("", "sp", "sao paulo"):
        return True

    if re.search(r"\bsantos\s*[-/,|]\s*(?:sp|sao paulo)\b", text_clean):
        return True

    if re.search(
        r"\b(?:presencial|hibrid[oa]|atuacao|escritorio|unidade|em|para)\s+(?:em\s+)?santos\b",
        text_clean,
    ):
        if "sao paulo" in text_clean or re.search(r"\bsp\b", text_clean) or "baixada santista" in text_clean:
            return True

    if "baixada santista" in text_clean and re.search(r"\bsantos\b", text_clean):
        return True

    return False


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
    """Classifica modalidade e valida restrição geográfica (Remoto BR ou Santos-SP)."""
    prefs = preferences or {}
    allow_remote = prefs.get("allow_remote_brazil", True)
    allow_hybrid_local = prefs.get("accept_hybrid_in_allowed_cities", True)
    allow_onsite_local = prefs.get("accept_onsite_in_allowed_cities", True)

    labels_norm = normalize_text(" ".join(labels))
    header_norm = normalize_text(f"{title} {location} {city} {state} {labels_norm}")
    desc_norm = normalize_text(description)
    combined_norm = f"{header_norm} {desc_norm}".strip()

    if _matches_any(_FOREIGN_ONLY_PATTERNS, combined_norm):
        return None, "Vaga restrita a candidatos fora do Brasil"

    if is_spanish_only_latam(f"{title}\n{location}\n{description}", combined_norm):
        return None, "Vaga em espanhol (Latam fora do foco Brasil)"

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
        if not allow_remote:
            return None, "Modalidade remota desabilitada nas preferências"
        return "remoto", ""

    santos_match = is_santos_sp(city=city, state=state, text=f"{location} {title} {description}")
    if santos_match:
        is_hybrid = hint_norm in ("hibrido", "hybrid") or _matches_any(_HYBRID_PATTERNS, combined_norm)
        if is_hybrid:
            if not allow_hybrid_local:
                return None, "Modalidade híbrida em Santos desabilitada nas preferências"
            return "hibrido_santos", ""
        if not allow_onsite_local:
            return None, "Modalidade presencial em Santos desabilitada nas preferências"
        return "presencial_santos", ""

    return None, "Fora da área permitida (nem Remoto Brasil nem Santos-SP)"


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
            r"\b(?:senior|sr\.?|staff|principal|especialista|tech\s*lead|lider\s*tecnico|coordenador|gerente|arquiteto|architect)\b",
            text,
        ):
            found.add("senior")
        if re.search(r"\b(?:estagio|estagiario|intern|internship|jovem\s*aprendiz)\b", text):
            found.add("estagio")
        return found

    header_levels = find_levels(header)
    if header_levels:
        if "senior" in header_levels and "junior" not in header_levels:
            return "senior"
        if "junior" in header_levels:
            return "junior"
        if "pleno" in header_levels:
            return "pleno"
        if "estagio" in header_levels:
            return "estagio"
        if "senior" in header_levels:
            return "senior"

    body_levels = find_levels(body)
    if body_levels:
        if "junior" in body_levels:
            return "junior"
        if "pleno" in body_levels and "senior" not in body_levels:
            return "pleno"
        if "estagio" in body_levels and len(body_levels) == 1:
            return "estagio"
        if "senior" in body_levels and "junior" not in body_levels and "pleno" not in body_levels:
            return "senior"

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
    """Verifica se a senioridade e anos exigidos são compatíveis com o perfil."""
    prefs = preferences or {}
    excluded = {normalize_text(item) for item in prefs.get("exclude_seniority", [])}
    title_norm = normalize_text(title)

    if seniority == "estagio" and "estagio" in excluded:
        return False, "Vaga de estágio (excluída nas preferências)"

    if seniority == "pleno" and "pleno" in excluded:
        return False, "Vaga de nível Pleno (acima do filtro Júnior atual)"

    if seniority == "senior" and (
        "senior" in excluded
        or "staff" in excluded
        or "principal" in excluded
        or "tech lead" in excluded
        or "especialista" in excluded
    ):
        return False, "Vaga exclusiva para nível Sênior/Liderança"

    for term in ("staff", "principal", "tech lead", "especialista", "coordenador", "gerente"):
        if term in excluded and re.search(rf"\b{re.escape(term)}\b", title_norm):
            return False, f"Vaga de nível incompatível ({term})"

    max_years = int(prefs.get("max_required_years", 2) or 0)
    if max_years > 0 and description:
        min_years = extract_min_years_experience(description)
        if min_years is not None and min_years > max_years:
            return (
                False,
                f"Exige {min_years}+ anos de experiência (acima do limite de {max_years} anos)",
            )

    return True, ""


def extract_tags(text: str) -> list[str]:
    """Extrai tags técnicas padronizadas a partir do texto da vaga."""
    norm = normalize_text(text)
    tags: list[str] = []
    for label, pattern in _TAG_PATTERNS:
        if re.search(pattern, norm):
            tags.append(label)
    return tags


def extract_salary(text: str) -> str:
    """Extrai menção a faixa salarial em reais (R$) se presente."""
    if not text:
        return ""
    match = re.search(
        r"(R\$\s*\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})?(?:\s*(?:-|a|até)\s*R?\$?\s*\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})?)?(?:\s*[kK])?)",
        text,
    )
    if match:
        return " ".join(match.group(1).split())
    match_k = re.search(r"\b(\d{1,2}\s*[kK]\s*(?:-|a|até)\s*\d{1,2}\s*[kK])\b", text)
    if match_k:
        return " ".join(match_k.group(1).split())
    return ""


def is_tech_relevant(title: str, description: str, tags: list[str]) -> tuple[bool, str]:
    """Filtra vagas fora da área de desenvolvimento back-end/Node/TypeScript."""
    title_norm = normalize_text(title)
    combined_norm = normalize_text(f"{title} {description}")

    if _matches_any(_NON_DEV_TITLE_ROLES, title_norm):
        return False, "Cargo fora da área de desenvolvimento"

    if _matches_any(_NON_TARGET_SPECIALIST_TITLES, title_norm) and not re.search(
        r"\b(?:back[\s-]*end|backend|node(?:\.js|js)?)\b", title_norm
    ):
        return False, "Especialidade fora do foco Back-end Júnior"

    # Se o título exige outra linguagem principal (Java, Go, C#, PHP, Ruby, etc.), descarta mesmo com Node junto
    if _matches_any(_NON_TARGET_TITLE_STACKS, title_norm):
        return False, "Stack principal no título exige outra linguagem (Java/Go/C#/PHP/etc.)"

    if tags:
        return True, ""

    if any(sig in combined_norm for sig in _TECH_SIGNALS):
        return True, ""

    return False, "Sem aderência mínima ao perfil técnico Back-end"


def evaluate_filters(
    raw_job: RawJob, preferences: dict[str, Any] | None = None
) -> tuple[bool, str, dict[str, Any]]:
    """Executa todos os filtros e retorna metadados normalizados para persistência."""
    prefs = preferences or {}
    combined_text = f"{raw_job.title}\n{raw_job.location}\n{' '.join(raw_job.labels)}\n{raw_job.description}"

    tags = extract_tags(combined_text)
    relevant, reason = is_tech_relevant(raw_job.title, raw_job.description, tags)
    if not relevant:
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

    modality, reason = classify_modality(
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
    location = raw_job.location.strip()
    if not location:
        if modality == "remoto":
            location = "Remoto (Brasil)"
        elif modality in ("hibrido_santos", "presencial_santos"):
            location = "Santos - SP"

    metadata = {
        "modality": modality,
        "seniority": seniority,
        "tags": tags,
        "salary": salary,
        "location": location,
    }
    return True, "", metadata
