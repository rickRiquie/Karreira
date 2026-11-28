"""Barreira determinística contra fatos inventados pela IA no pacote de candidatura (stdlib apenas).

`check` encontra o que é verificável e não está no perfil (números, tecnologias, certificações,
idiomas/níveis, nomes próprios). `flag_overclaims` só SINALIZA exageros qualitativos; não bloqueia.
Nenhuma função daqui registra o conteúdo analisado em log.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Any, Iterable

from job_agent.tracks import get_tracks

OVERCLAIM_VERSION = 1
OVERCLAIM_MESSAGE = "verifique se é verdade"

# Grupos de termos de exagero (texto já sem acento e minúsculo). Um termo do grupo só vira flag
# se NENHUM termo do mesmo grupo aparecer no perfil.
OVERCLAIM_TERMS: tuple[tuple[str, str], ...] = (
    ("lideranca", r"\blider(?:ei|ar|anca|ando|ou|ado|ada|es)?\b"),
    ("coordenacao", r"\bcoorden(?:ei|acao|ar|ando|ou|ador|adora)\b"),
    ("gestao", r"\bgerenci(?:ei|ar|ando|ou)\b|\bgestao\s+de\s+(?:equipe|equipes|time|times|pessoas)\b|\bgerente\b"),
    ("arquitetura", r"\barquitet(?:ei|ar|ou|o|a)\b"),
    ("responsabilidade", r"\bfui\s+responsavel\s+(?:por|pela|pelo)\b|\bresponsavel\s+(?:pela|pelo|por)\b"),
    ("mentoria", r"\bmentor(?:ia|ei|ar|ando|ou)\b"),
    ("senioridade", r"\bsenior\b"),
    ("especialista", r"\bespecialista\b"),
    ("head", r"\bhead\b"),
    ("tech_lead", r"\btech\s*lead\b"),
    ("principal", r"\bprincipal\b"),
    ("referencia", r"\breferencia\s+tecnica\b"),
    ("do_zero", r"\bdo\s+zero\b"),
    ("sozinho", r"\bsozinh[oa]s?\b"),
)
_OVERCLAIM_RES = tuple((group, re.compile(pattern)) for group, pattern in OVERCLAIM_TERMS)

_NUMBER_RE = re.compile(r"\d+(?:[.,]\d+)?%?")
_CERT_RE = re.compile(r"\bcertific\w*|\bcertified\b")

# Numerais por extenso (texto folded) -> valor numérico canônico.
_SPELLED_UNITS: dict[str, int] = {
    "dois": 2, "duas": 2, "tres": 3, "quatro": 4, "cinco": 5,
    "seis": 6, "sete": 7, "oito": 8, "nove": 9,
    "dez": 10, "onze": 11, "doze": 12, "treze": 13, "quatorze": 14, "catorze": 14,
    "quinze": 15, "dezesseis": 16, "dezessete": 17, "dezoito": 18, "dezenove": 19,
}
_SPELLED_TENS: dict[str, int] = {
    "vinte": 20, "trinta": 30, "quarenta": 40, "cinquenta": 50,
    "sessenta": 60, "setenta": 70, "oitenta": 80, "noventa": 90,
}
_SPELLED_HUNDREDS: dict[str, int] = {
    "cem": 100, "cento": 100,
    "duzentos": 200, "duzentas": 200, "trezentos": 300, "trezentas": 300,
    "quatrocentos": 400, "quatrocentas": 400, "quinhentos": 500, "quinhentas": 500,
    "seiscentos": 600, "seiscentas": 600, "setecentos": 700, "setecentas": 700,
    "oitocentos": 800, "oitocentas": 800, "novecentos": 900, "novecentas": 900,
}
_SPELLED_SCALE: dict[str, int] = {
    "mil": 1000, "milhao": 1000000, "milhoes": 1000000, "bilhao": 1000000000, "bilhoes": 1000000000,
}
_SPELLED_UNIT_ALT = "|".join(sorted(_SPELLED_UNITS, key=len, reverse=True))
_SPELLED_TENS_ALT = "|".join(sorted(_SPELLED_TENS, key=len, reverse=True))
_SPELLED_HUNDREDS_ALT = "|".join(sorted(_SPELLED_HUNDREDS, key=len, reverse=True))
_SPELLED_SCALE_ALT = "|".join(sorted(_SPELLED_SCALE, key=len, reverse=True))
_SPELLED_COMPOUND_RE = re.compile(
    rf"\b(?:({_SPELLED_HUNDREDS_ALT})(?:\s+e\s+({_SPELLED_TENS_ALT}))?(?:\s+e\s+({_SPELLED_UNIT_ALT}))?"
    rf"|({_SPELLED_TENS_ALT})(?:\s+e\s+({_SPELLED_UNIT_ALT}))?"
    rf"|({_SPELLED_UNIT_ALT})"
    rf"|({_SPELLED_SCALE_ALT}))\b"
)
_MEIA_DUZIA_RE = re.compile(r"\bmeia\s+duzia\b")
_POR_CENTO_RE = re.compile(r"\bpor\s+cento\b")

# Algarismos romanos em contexto numérico (ex.: "equipe de X pessoas", "há V anos").
_ROMAN_UNITS = (
    r"anos?|meses?|semanas?|dias?|horas?|pessoas?|devs?|desenvolvedores?|engenheiros?|"
    r"profissionais?|integrantes?|membros?|projetos?|sistemas?|clientes?|equipes?|"
    r"times?|squads?|empresas?|servicos?|apis?|vezes|mil|milhoes?"
)
_ROMAN_CONTEXT_RE = re.compile(
    rf"(?:\b(?:ha|com|de|mais\s+de|cerca\s+de|aproximadamente|entre|ate|uns|umas|por)\s+)?\b([ivxlc]+)\s+(?:{_ROMAN_UNITS})\b",
    re.IGNORECASE,
)
_ROMAN_VALUES = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100}

_LANGUAGES: dict[str, tuple[str, ...]] = {
    "ingles": ("ingles", "english"),
    "espanhol": ("espanhol", "spanish", "castelhano"),
    "frances": ("frances", "french"),
    "alemao": ("alemao", "german"),
    "italiano": ("italiano", "italian"),
    "mandarim": ("mandarim", "chines", "chinese", "mandarin"),
    "cantones": ("cantones", "cantonese"),
    "japones": ("japones", "japanese"),
    "portugues": ("portugues", "portuguese"),
    "coreano": ("coreano", "korean"),
    "russo": ("russo", "russian"),
    "arabe": ("arabe", "arabic"),
    "hindi": ("hindi",),
    "holandes": ("holandes", "neerlandes", "dutch"),
    "sueco": ("sueco", "swedish"),
    "turco": ("turco", "turkish"),
    "polones": ("polones", "polish"),
    "hebraico": ("hebraico", "hebrew"),
    "libras": ("libras",),
    "noruegues": ("noruegues", "norwegian"),
    "dinamarques": ("dinamarques", "danish"),
    "finlandes": ("finlandes", "finnish"),
    "grego": ("grego", "greek"),
    "tcheco": ("tcheco", "checo", "czech"),
    "romeno": ("romeno", "romanian"),
    "hungaro": ("hungaro", "hungarian"),
    "ucraniano": ("ucraniano", "ukrainian"),
    "vietnamita": ("vietnamita", "vietnamese"),
    "tailandes": ("tailandes", "thai"),
    "indonesio": ("indonesio", "indonesian"),
    "latim": ("latim", "latin"),
    "esperanto": ("esperanto",),
    "catalao": ("catalao", "catalan"),
    "persa": ("persa", "farsi", "persian"),
    "swahili": ("swahili", "suaili"),
}
_GENERIC_LANG_RE = re.compile(
    r"\b(?:falo|fluente\s+em|dominio\s+(?:de|do|da|em)|nivel\s+[a-z0-9]+\s+(?:de|do|da|em))\s+([a-z]{3,})\b"
)
# Termos comuns que podem seguir "domínio de / fluente em / nível X em" sem serem idiomas.
_NON_LANGUAGE_TERMS: frozenset[str] = frozenset(
    {
        "reunioes", "reuniao", "equipe", "equipes", "time", "times", "projetos", "projeto",
        "sistemas", "sistema", "codigo", "testes", "dados", "nuvem", "cloud", "seguranca",
        "arquitetura", "desenvolvimento", "tecnologia", "tecnologias", "ferramentas", "ferramenta",
        "processos", "processo", "negocio", "negocios", "producao", "software", "hardware",
        "backend", "frontend", "fullstack", "apis", "api", "bancos", "banco", "redes", "rede",
        "infraestrutura", "automacao", "integracao", "integracoes", "microsservicos", "mensageria",
        "linguagens", "idiomas", "linguas", "estruturas", "algoritmos", "boas", "praticas",
        "gestao", "lideranca", "comunicacao", "resolucao", "analise", "modelagem", "manutencao",
        "operacao", "suporte", "qualidade", "performance", "escalabilidade", "web", "mobile",
        "ambientes", "ambiente", "servicos", "servico", "aplicacoes", "aplicacao", "plataformas",
    }
)
# nível -> grupo de equivalência (fluente == fluent etc.)
_LEVELS: dict[str, str] = {
    "fluente": "fluente", "fluent": "fluente", "fluencia": "fluente",
    "avancado": "avancado", "advanced": "avancado",
    "nativo": "nativo", "native": "nativo", "nativa": "nativo",
    "bilingue": "nativo", "bilingual": "nativo",
    "intermediario": "intermediario", "intermediate": "intermediario",
    "basico": "basico", "basic": "basico",
    "proficiente": "avancado", "proficient": "avancado",
    "a1": "a1", "a2": "a2", "b1": "b1", "b2": "b2", "c1": "c1", "c2": "c2",
}
_LANG_WORD_RE = re.compile(r"\b(" + "|".join(sorted({w for ws in _LANGUAGES.values() for w in ws})) + r")\b")
_LEVEL_WORD_RE = re.compile(r"\b(" + "|".join(sorted(_LEVELS)) + r")\b")
_LEVEL_WINDOW = 40

# Palavras capitalizadas comuns que não são nomes de empresa (em qualquer posição).
_PROPER_ALLOWLIST: frozenset[str] = frozenset(
    {
        "ola", "oi", "prezado", "prezada", "prezados", "atenciosamente", "obrigado", "obrigada",
        "brasil", "brasileiro", "brasileira", "linkedin", "gupy", "curriculo", "cv", "rh",
        "time", "equipe", "recrutador", "recrutadora", "vaga", "empresa", "abraco", "abracos",
        "eu", "sou", "tenho", "estou", "atuo", "trabalhei", "fiz", "desenvolvi",
        "remoto", "hibrido", "presencial", "junior", "pleno", "estagio", "estagiario", "estagiaria",
        "back-end", "backend", "front-end", "frontend", "full-stack", "fullstack",
        "segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo",
        "janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto",
        "setembro", "outubro", "novembro", "dezembro",
    }
)
# Palavras comuns em PT-BR/EN aceitas apenas no início real de frase (evita falsos positivos em CV
# sem liberar nomes próprios como "Nubank" ou "Google" no começo da frase).
_SENTENCE_START_COMMON_WORDS: frozenset[str] = _PROPER_ALLOWLIST | frozenset(
    {
        # Artigos, preposições, pronomes, conjunções e advérbios PT-BR
        "os", "as", "um", "uma", "uns", "umas", "de", "do", "da", "dos", "das",
        "em", "no", "na", "nos", "nas", "ao", "aos", "com", "por", "para", "pelo", "pela",
        "pelos", "pelas", "sobre", "entre", "apos", "antes", "desde", "durante", "atraves",
        "alem", "tambem", "sempre", "atualmente", "hoje", "aqui", "onde", "quando", "como",
        "porque", "pois", "mas", "porem", "contudo", "entretanto", "portanto", "assim",
        "meu", "minha", "meus", "minhas", "nosso", "nossa", "nossos", "nossas",
        "seu", "sua", "seus", "suas", "este", "esta", "estes", "estas", "esse", "essa",
        "esses", "essas", "isso", "isto", "aquilo", "cada", "todo", "toda", "todos", "todas",
        "outro", "outra", "outros", "outras", "mesmo", "mesma", "muito", "muita", "muitos",
        "muitas", "mais", "menos", "bem", "bom", "boa", "grande", "forte", "solida", "solido",
        "tanto", "quanto", "ainda", "agora", "logo", "ja", "nao", "sim", "se", "caso", "que",
        # Verbos comuns em CV e mensagens ao recrutador (inclui verbos de overclaim para não mascarar flag)
        "atuei", "atuacao", "atuando", "trabalho", "trabalhando", "desenvolvimento", "desenvolvendo",
        "construi", "construcao", "criei", "criacao", "implementei", "implementacao",
        "participei", "participacao", "colaborei", "colaboracao", "contribui", "contribuicao",
        "mantive", "manutencao", "otimizei", "otimizacao", "automatizei", "automacao",
        "integrei", "integracao", "integracoes", "estruturei", "estruturacao",
        "melhorei", "melhoria", "melhorias", "reduzi", "reducao", "aumentei", "aumento",
        "migrei", "migracao", "implantei", "implantacao", "configurei", "configuracao",
        "testei", "testes", "teste", "documentei", "documentacao", "apoiei", "apoio",
        "auxiliei", "auxilio", "suporte", "suportei", "analisei", "analise", "modelei", "modelagem",
        "revisei", "revisao", "monitorei", "monitoramento", "resolvi", "resolucao", "entreguei", "entrega",
        "liderei", "lideranca", "coordenei", "coordenacao", "gerenciei", "gestao", "arquitetei", "arquitetura",
        "mentorei", "mentoria", "fui", "era", "estive", "tive", "possuo", "busco", "procuro",
        "quero", "gostaria", "espero", "aguardo", "agradeco", "fico", "posso", "acredito",
        "considero", "vejo", "notei", "acompanho", "admiro", "conheco", "conhecimento", "conhecimentos",
        "utilizei", "utilizo", "uso", "usando", "apliquei", "aplicacao", "aplicacoes",
        "foquei", "foco", "focado", "focada", "visando", "garantindo", "garanti", "assegurei",
        "passei", "iniciei", "comecei", "realizei", "executei", "conduzi", "organizei", "planejei",
        "defini", "criando", "mantendo", "atuando", "buscando", "querendo", "trazendo", "levando",
        # Substantivos/adjetivos comuns de CV
        "experiencia", "experiencias", "perfil", "profissional", "carreira", "trajetoria",
        "formacao", "graduacao", "curso", "cursos", "projeto", "projetos", "sistema", "sistemas",
        "servico", "servicos", "plataforma", "plataformas", "ferramenta", "ferramentas",
        "solucao", "solucoes", "processo", "processos", "rotina", "rotinas", "codigo",
        "qualidade", "seguranca", "performance", "escalabilidade", "disponibilidade", "confiabilidade",
        "dominio", "nocoes", "base", "vivencia", "pratica", "praticas", "habilidade", "habilidades",
        "competencia", "competencias", "diferencial", "diferenciais", "objetivo", "resumo",
        "interesse", "motivacao", "disponibilidade", "pretensao", "salario", "faixa",
        "candidato", "candidata", "candidatura", "oportunidade", "posicao", "funcao", "cargo",
        "area", "setor", "mercado", "produto", "produtos", "dados", "infraestrutura", "operacao",
        "engenharia", "tecnologia", "tecnologias", "software", "web", "mobile", "nuvem", "cloud",
        "responsavel", "especialista", "senior", "principal", "referencia", "sozinho", "sozinha",
        "desenvolvedor", "desenvolvedora", "engenheiro", "engenheira", "analista", "programador",
        "programadora", "arquiteto", "arquiteta", "gerente", "coordenador", "coordenadora",
        "boas", "novas", "novos", "diversos", "diversas", "varios", "varias", "principais",
        "importante", "interessado", "interessada", "disponivel", "pronto", "pronta", "aberto", "aberta",
        "conforme", "segundo", "mediante", "diante", "frente", "junto", "dentro", "fora",
        "apis", "api", "rest", "sql", "nosql", "bancos", "banco", "microsservicos", "mensageria",
        "automacoes", "pipelines", "containers", "scripts", "padroes", "regras", "fluxos",
        "acao", "acoes", "resultados", "resultado", "entregas", "metas", "desafios", "desafio",
        # Comuns em inglês
        "the", "and", "for", "with", "from", "this", "that", "these", "those", "my", "our", "your",
        "in", "on", "at", "to", "by", "as", "of", "if", "when", "where", "how", "while", "during",
        "hello", "hi", "dear", "thank", "thanks", "best", "regards", "sincerely",
        "developed", "built", "implemented", "worked", "designed", "created", "maintained",
        "improved", "optimized", "automated", "integrated", "deployed", "tested", "documented",
        "supported", "managed", "led", "coordinated", "architected", "mentored", "helped",
        "experience", "experienced", "skilled", "proficient", "familiar", "passionate", "focused",
        "strong", "solid", "good", "currently", "looking", "seeking", "excited", "interested",
        "using", "working", "building", "creating", "developing", "helping", "supporting",
        "software", "backend", "frontend", "fullstack", "engineer", "developer", "engineering",
    }
)
# Termos genéricos que podem aparecer após "trabalhei na / atuei no / experiência em" sem serem empresas.
_GENERIC_WORK_TERMS: frozenset[str] = _SENTENCE_START_COMMON_WORDS | frozenset(
    {
        "companhia", "organizacao", "startup", "startups", "consultoria", "consultorias",
        "agencia", "agencias", "banco", "bancos", "fintech", "fintechs", "varejo", "saude",
        "educacao", "industria", "ramo", "segmento", "squad", "squads", "tribo", "tribos",
        "camada", "stack", "linguagem", "linguagens", "sustentacao", "evolucao", "observabilidade",
        "faculdade", "universidade", "escola", "instituicao", "tempo", "regime", "formato", "modelo",
        "ambiente", "ambientes", "parte", "dia", "ultima", "ultimo", "anterior", "primeira", "primeiro",
        "pequena", "pequenas", "media", "medias", "grandes", "multiplos", "multiplas", "diferentes",
        "alta", "alto", "baixa", "baixo", "longo", "curto", "full", "back", "front", "ti", "devops",
        "sre", "qa", "ux", "ui", "ia", "ai", "ml", "bi", "erp", "crm", "saas", "b2b", "b2c",
        "definicao", "organizacao", "planejamento", "execucao", "conducao", "entendimento",
    }
)
_COMPANY_QUALIFIER = r"(?:(?:empresa|companhia|startup|consultoria|agencia|fintech|banco|organizacao)\s+)?"
_EXPERIENCE_VERB_RE = re.compile(
    rf"\b(?:trabalhei|atuei|fui\s+contratad[oa]|passei|experiencia)\s+(na|no|em|pela|pelo)\s+{_COMPANY_QUALIFIER}([a-z0-9][a-z0-9._-]{{1,}})"
)
_EXPERIENCE_CHAIN_RE = re.compile(
    rf"^\s*(?:,|e)\s+(?:(na|no|em|pela|pelo)\s+)?{_COMPANY_QUALIFIER}([a-z0-9][a-z0-9._-]{{1,}})"
)
_EX_COMPANY_RE = re.compile(r"\bex-([a-z0-9][a-z0-9._-]{1,})\b")
_EX_ROLE_ALLOWLIST: frozenset[str] = _GENERIC_WORK_TERMS | frozenset(
    {
        "aluno", "aluna", "colega", "funcionario", "funcionaria", "colaborador", "colaboradora",
        "membro", "socio", "socia", "fundador", "fundadora", "diretor", "diretora", "lider",
        "consultor", "consultora", "bolsista", "voluntario", "voluntaria", "militar",
        "professor", "professora", "empreendedor", "empreendedora", "freelancer",
    }
)
_PROPER_RE = re.compile(r"(?<![\w-])([A-ZÀ-Ý][\wÀ-ÿ&.+-]*[\wÀ-ÿ])")
_SENTENCE_BREAK = set(".!?\n")


def _strip_format_chars(text: str) -> str:
    """Remove caracteres invisíveis Unicode da categoria Cf (zero-width, bidi, BOM etc.)."""
    return "".join(ch for ch in text if unicodedata.category(ch) != "Cf")


@dataclass(frozen=True)
class Violation:
    kind: str  # "number" | "technology" | "certification" | "language" | "proper_noun"
    term: str


def fold(text: str) -> str:
    """Minúsculas e sem acento, preservando o comprimento (offsets 1:1 com o texto original)."""
    out: list[str] = []
    for ch in text or "":
        base = "".join(c for c in unicodedata.normalize("NFKD", ch) if not unicodedata.combining(c)).lower()
        out.append(base if len(base) == 1 else ch.lower()[:1] or " ")
    return "".join(out)


def _flatten(value: Any, depth: int = 0) -> Iterable[str]:
    if depth > 4 or value is None:
        return
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for k, v in value.items():
            yield str(k)
            yield from _flatten(v, depth + 1)
    elif isinstance(value, (list, tuple)):
        for item in value:
            yield from _flatten(item, depth + 1)
    elif isinstance(value, (int, float)) and not isinstance(value, bool):
        yield str(value)


def profile_text(profile: dict[str, Any]) -> str:
    """Todo o texto factual do perfil (sem preferências de busca)."""
    keys = ("name", "location", "target_role", "summary", "core_skills", "differentials",
            "experience", "education", "certifications", "languages")
    return "\n".join(part for key in keys for part in _flatten(profile.get(key)))


def _claims_text(profile: dict[str, Any]) -> str:
    """Texto que libera termos de exagero: o que o próprio candidato escreveu sobre si."""
    parts: list[str] = [str(profile.get("summary") or ""), str(profile.get("target_role") or "")]
    parts.extend(_flatten(profile.get("differentials")))
    for exp in profile.get("experience") or []:
        if isinstance(exp, dict):
            parts.append(str(exp.get("role") or ""))
            parts.extend(_flatten(exp.get("highlights")))
    return fold("\n".join(parts))


def _norm_number(token: str) -> str:
    return token.rstrip("%").replace(",", ".")


def _roman_to_int(token: str) -> int | None:
    """Converte algarismo romano válido (I..C) em inteiro; rejeita sequências inválidas."""
    if not token or not all(ch in _ROMAN_VALUES for ch in token):
        return None
    total = 0
    prev = 0
    for ch in reversed(token):
        val = _ROMAN_VALUES[ch]
        if val < prev:
            total -= val
        else:
            total += val
            prev = val
    if total <= 0 or total > 399:
        return None
    # Valida forma canônica reconstruindo o romano.
    pairs = ((100, "C"), (90, "XC"), (50, "L"), (40, "XL"), (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I"))
    rem, rebuilt = total, []
    for v, sym in pairs:
        while rem >= v:
            rebuilt.append(sym)
            rem -= v
    return total if "".join(rebuilt) == token else None


def _extract_spelled_numbers(folded: str) -> list[tuple[str, str]]:
    """Retorna [(trecho, valor_canônico)] para numerais por extenso e expressões numéricas em PT-BR."""
    out: list[tuple[str, str]] = []
    for m in _MEIA_DUZIA_RE.finditer(folded):
        out.append((m.group(0), "6"))
    for m in _SPELLED_COMPOUND_RE.finditer(folded):
        h, t1, u1, t2, u2, u3, scale = m.groups()
        if h:
            val = _SPELLED_HUNDREDS[h] + (_SPELLED_TENS[t1] if t1 else 0) + (_SPELLED_UNITS[u1] if u1 else 0)
        elif t2:
            val = _SPELLED_TENS[t2] + (_SPELLED_UNITS[u2] if u2 else 0)
        elif u3:
            val = _SPELLED_UNITS[u3]
        else:
            val = _SPELLED_SCALE[scale]
        out.append((m.group(0), str(val)))
    return out


def _extract_roman_numbers(text: str) -> list[tuple[str, str]]:
    """Extrai algarismos romanos em maiúsculas em contexto numérico (ex.: 'equipe de X pessoas', 'há V anos')."""
    # Preserva maiúsculas nos romanos mas dobra acentos no contexto ao redor para casar 'há'/'serviços'.
    out: list[tuple[str, str]] = []
    folded_ctx = "".join(
        c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c)
    )
    # Mantém apenas os romanos em maiúsculas; coloca o resto em minúsculas para o regex de contexto.
    # Fazemos o regex case-insensitive só fora do grupo? Mais simples: normalizamos tudo para minúsculas
    # e checamos se o slice original no `folded_ctx` estava em maiúsculas.
    for m in _ROMAN_CONTEXT_RE.finditer(folded_ctx):
        roman = m.group(1)
        if roman != roman.upper():
            continue
        val = _roman_to_int(roman)
        if val is not None:
            out.append((roman, str(val)))
    return out


def _allowed_company_tokens(profile: dict[str, Any], job: dict[str, Any]) -> set[str]:
    """Tokens normalizados das empresas do perfil e da vaga."""
    companies: list[str] = []
    for exp in profile.get("experience") or []:
        if isinstance(exp, dict) and exp.get("company"):
            companies.append(str(exp["company"]))
    if job.get("company"):
        companies.append(str(job["company"]))
    tokens: set[str] = set()
    for comp in companies:
        cf = fold(unicodedata.normalize("NFKC", comp))
        for tok in re.findall(r"[a-z0-9][a-z0-9._-]*", cf):
            tokens.add(tok)
    return tokens


def _is_sentence_start(text: str, pos: int) -> bool:
    i = pos - 1
    while i >= 0 and text[i] in " \t":
        i -= 1
    return i < 0 or text[i] in _SENTENCE_BREAK


def check(text: str, profile: dict[str, Any], job: dict[str, Any] | None = None) -> list[Violation]:
    """Fatos verificáveis do texto da IA que não estão no perfil. Lista vazia = texto aceito."""
    if not text:
        return []
    job = job or {}
    text = _strip_format_chars(unicodedata.normalize("NFKC", text))
    raw_profile = _strip_format_chars(unicodedata.normalize("NFKC", profile_text(profile)))
    prof = fold(raw_profile)
    folded = fold(text)
    found: list[Violation] = []

    # 1. Números: dígitos, numerais por extenso e algarismos romanos precisam existir no perfil.
    profile_numbers = {_norm_number(n) for n in _NUMBER_RE.findall(prof)}
    profile_numbers.update(val for _, val in _extract_spelled_numbers(prof))
    profile_numbers.update(val for _, val in _extract_roman_numbers(raw_profile))
    for token in _NUMBER_RE.findall(folded):
        if _norm_number(token) not in profile_numbers:
            found.append(Violation("number", token))
    for raw_tok, val in _extract_spelled_numbers(folded):
        if val not in profile_numbers:
            found.append(Violation("number", raw_tok))
    if _POR_CENTO_RE.search(folded) and "%" not in raw_profile and not _POR_CENTO_RE.search(prof):
        found.append(Violation("number", "por cento"))
    for raw_tok, val in _extract_roman_numbers(text):
        if val not in profile_numbers:
            found.append(Violation("number", raw_tok))

    # 2. Tecnologias: todo padrão de trilha que bate no texto precisa bater no perfil.
    seen_labels: set[str] = set()
    for track in get_tracks().values():
        for skill in track.skills:
            if skill.label in seen_labels:
                continue
            if skill.pattern.search(folded) and not skill.pattern.search(prof):
                seen_labels.add(skill.label)
                found.append(Violation("technology", skill.label))

    # 3. Certificações: o perfil precisa ter certificação e o nome citado precisa bater.
    cert_sources = [fold(unicodedata.normalize("NFKC", s)) for s in _flatten(profile.get("certifications"))]
    cert_sources += [
        fold(unicodedata.normalize("NFKC", s))
        for s in _flatten(profile.get("differentials"))
        if _CERT_RE.search(fold(unicodedata.normalize("NFKC", s)))
    ]
    cert_words = {w for s in cert_sources for w in re.findall(r"[a-z0-9]{3,}", s)} - {
        "certificacao", "certificado", "certificada", "certified", "certification", "exemplo", "com", "para"
    }
    for match in _CERT_RE.finditer(folded):
        window = folded[max(0, match.start() - 60) : match.end() + 60]
        if not cert_words or not any(re.search(rf"\b{re.escape(w)}\b", window) for w in cert_words):
            found.append(Violation("certification", match.group(0)))

    # 4. Idiomas e níveis: precisam bater com profile.languages.
    found.extend(_language_violations(folded, profile, prof))

    # 5. Nomes próprios: só empresa/título da vaga ou o que está no perfil.
    # No início real de frase, aceita apenas palavras comuns em PT-BR/EN.
    job_company = unicodedata.normalize("NFKC", str(job.get("company") or ""))
    job_title = unicodedata.normalize("NFKC", str(job.get("title") or ""))
    allowed_text = fold(" ".join([raw_profile, job_company, job_title]))
    for match in _PROPER_RE.finditer(text):
        word = match.group(1)
        key = fold(word).strip(".")
        if not key or key in _PROPER_ALLOWLIST or key in _LANG_WORD_TERMS or key in _LEVELS:
            continue
        if _is_sentence_start(text, match.start()) and key in _SENTENCE_START_COMMON_WORDS:
            continue
        if re.search(rf"(?<![\w]){re.escape(key)}(?![\w])", allowed_text):
            continue
        found.append(Violation("proper_noun", word))

    # 6. Empresas em minúsculas após verbos de experiência (ex.: "atuei na nubank e no itau",
    # "atuei na empresa nubank", "atuei na acme e nubank") e prefixo "ex-<empresa>".
    allowed_companies = _allowed_company_tokens(profile, job)
    for match in _EXPERIENCE_VERB_RE.finditer(folded):
        last_prep = match.group(1)
        pairs = [(last_prep, match.group(2))]
        pos = match.end()
        while True:
            nxt = _EXPERIENCE_CHAIN_RE.match(folded[pos:])
            if not nxt:
                break
            last_prep = nxt.group(1) or last_prep
            pairs.append((last_prep, nxt.group(2)))
            pos += nxt.end()
        for prep, term in pairs:
            clean = term.strip(".")
            if not clean or clean in allowed_companies or clean in _GENERIC_WORK_TERMS:
                continue
            if clean in _LANG_WORD_TERMS or clean in _LEVELS:
                continue
            if prep == "em" and re.search(rf"(?<![\w]){re.escape(clean)}(?![\w])", allowed_text):
                continue
            found.append(Violation("proper_noun", clean))

    for match in _EX_COMPANY_RE.finditer(folded):
        clean = match.group(1).strip(".")
        if not clean or clean in allowed_companies or clean in _EX_ROLE_ALLOWLIST:
            continue
        if clean in _LANG_WORD_TERMS or clean in _LEVELS:
            continue
        found.append(Violation("proper_noun", clean))
    return found


_LANG_WORD_TERMS = frozenset(w for ws in _LANGUAGES.values() for w in ws)


def _profile_languages(profile: dict[str, Any]) -> dict[str, set[str]]:
    """{idioma canônico: {grupos de nível}} a partir de profile.languages."""
    result: dict[str, set[str]] = {}
    languages = profile.get("languages") or {}
    if not isinstance(languages, dict):
        return result
    for key, value in languages.items():
        key_f = fold(unicodedata.normalize("NFKC", str(key))).strip()
        levels = {_LEVELS[m] for m in _LEVEL_WORD_RE.findall(fold(unicodedata.normalize("NFKC", str(value))))}
        matched = False
        for canon, words in _LANGUAGES.items():
            if any(re.search(rf"\b{w}\b", key_f) for w in words):
                result.setdefault(canon, set()).update(levels)
                matched = True
        if not matched and key_f:
            result.setdefault(key_f, set()).update(levels)
    return result


def _canon_language(word: str) -> str:
    for canon, words in _LANGUAGES.items():
        if word in words:
            return canon
    return word


def _language_violations(folded: str, profile: dict[str, Any], prof: str = "") -> list[Violation]:
    known = _profile_languages(profile)
    all_levels = {lvl for levels in known.values() for lvl in levels}
    out: list[Violation] = []
    mentions = [(m.start(), m.end(), _canon_language(m.group(1))) for m in _LANG_WORD_RE.finditer(folded)]
    for _s, _e, canon in mentions:
        if canon not in known:
            out.append(Violation("language", canon))
    for gen_match in _GENERIC_LANG_RE.finditer(folded):
        term = gen_match.group(1)
        if term in _LANG_WORD_TERMS or term in _LEVELS or term in _NON_LANGUAGE_TERMS or term in known:
            continue
        if prof and re.search(rf"(?<![\w]){re.escape(term)}(?![\w])", prof):
            continue
        out.append(Violation("language", term))
    for level_match in _LEVEL_WORD_RE.finditer(folded):
        level = _LEVELS[level_match.group(1)]
        near = [c for s, e, c in mentions if abs(s - level_match.start()) <= _LEVEL_WINDOW
                or abs(level_match.end() - e) <= _LEVEL_WINDOW]
        if near:
            if not any(level in known.get(c, set()) for c in near):
                out.append(Violation("language", level_match.group(1)))
        elif level not in all_levels:
            out.append(Violation("language", level_match.group(1)))
    return out


def flag_overclaims(text: str, profile: dict[str, Any]) -> list[dict[str, Any]]:
    """Trechos de exagero que o perfil não sustenta, com offsets sobre `text` (não bloqueia)."""
    if not text:
        return []
    folded = fold(text)
    claims = _claims_text(profile)
    flags: list[dict[str, Any]] = []
    for group, pattern in _OVERCLAIM_RES:
        if pattern.search(claims):
            continue  # o próprio perfil usa um termo do grupo
        for match in pattern.finditer(folded):
            flags.append(
                {
                    "field_path": "",
                    "start": match.start(),
                    "end": match.end(),
                    "term": text[match.start() : match.end()],
                    "group": group,
                    "message": OVERCLAIM_MESSAGE,
                }
            )
    flags.sort(key=lambda f: (f["start"], f["end"]))
    return flags
