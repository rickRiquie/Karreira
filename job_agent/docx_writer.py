"""CV em .docx legível por ATS, só com stdlib (zipfile + XML escrito à mão).

Uma coluna, sem tabelas, imagens, caixas de texto, cabeçalho ou rodapé. Marcadores "•" literais
(sem numbering.xml). ZIP determinístico: mesma entrada → mesmos bytes.
"""

from __future__ import annotations

import io
import re
import zipfile
from dataclasses import dataclass
from typing import Any
from urllib.parse import unquote, urlsplit, urlunsplit
from xml.sax.saxutils import escape

from job_agent.filters import normalize_text

MAX_DOCUMENT_XML_BYTES = 256 * 1024
_FIXED_DATE = (1980, 1, 1, 0, 0, 0)
# Fora do XML 1.0: controles (exceto \t \n \r), substitutos e U+FFFE/U+FFFF.
_INVALID_XML_RE = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]")
_W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
_DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

_CANONICAL_CONTACT_ORDER = ("email", "phone", "linkedin", "github", "portfolio")

CONTENT_TYPES = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    '<Default Extension="xml" ContentType="application/xml"/>'
    '<Override PartName="/docProps/core.xml" '
    'ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
    '<Override PartName="/word/document.xml" '
    'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
    '<Override PartName="/word/styles.xml" '
    'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
    "</Types>"
)
ROOT_RELS = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    '<Relationship Id="rId1" '
    'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
    'Target="word/document.xml"/>'
    '<Relationship Id="rId2" '
    'Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" '
    'Target="docProps/core.xml"/>'
    "</Relationships>"
)
_R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_HYPERLINK_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink"
# Sem esta relação o Word ignora o styles.xml.
DOCUMENT_RELS = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    '<Relationship Id="rId1" '
    'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" '
    'Target="styles.xml"/>'
    "</Relationships>"
)


def document_rels(links: list[str] | tuple[str, ...] = ()) -> str:
    """Relações do document.xml: estilos (rId1) e um link externo por endereço de contato (rIdL1...)."""
    if not links:
        return DOCUMENT_RELS
    extra = "".join(
        f'<Relationship Id="rIdL{i}" Type="{_HYPERLINK_REL}" '
        f'Target="{clean_xml_text(url)}" TargetMode="External"/>'
        for i, url in enumerate(links, start=1)
    )
    return DOCUMENT_RELS.replace("</Relationships>", extra + "</Relationships>")


_FONTS = '<w:rFonts w:ascii="Liberation Sans" w:hAnsi="Liberation Sans" w:eastAsia="Liberation Sans" w:cs="Arial"/>'
STYLES = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    f'<w:styles xmlns:w="{_W_NS}">'
    f'<w:docDefaults><w:rPrDefault><w:rPr>{_FONTS}<w:color w:val="1F1E1C"/>'
    '<w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault>'
    '<w:pPrDefault><w:pPr><w:spacing w:after="60" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>'
    "</w:docDefaults>"
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>'
    f'<w:qFormat/><w:rPr>{_FONTS}<w:color w:val="1F1E1C"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:style>'
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/>'
    '<w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="40"/></w:pPr>'
    f'<w:rPr>{_FONTS}<w:b/><w:color w:val="161614"/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style>'
    '<w:style w:type="paragraph" w:styleId="ContactLine"><w:name w:val="Contact Line"/>'
    '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:spacing w:after="80"/></w:pPr>'
    f'<w:rPr>{_FONTS}<w:color w:val="4A4842"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr></w:style>'
    '<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/>'
    '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="120"/></w:pPr>'
    f'<w:rPr>{_FONTS}<w:b/><w:color w:val="2D2B28"/><w:sz w:val="23"/><w:szCs w:val="23"/></w:rPr></w:style>'
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/>'
    '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>'
    '<w:pPr><w:keepNext/>'
    '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="C8C4BC"/></w:pBdr>'
    '<w:spacing w:before="220" w:after="80"/><w:outlineLvl w:val="0"/></w:pPr>'
    f'<w:rPr>{_FONTS}<w:b/><w:caps/><w:color w:val="161614"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>'
    '<w:style w:type="paragraph" w:styleId="JobHeader"><w:name w:val="Job Header"/>'
    '<w:basedOn w:val="Normal"/><w:next w:val="ListBullet"/>'
    '<w:pPr><w:keepNext/><w:spacing w:before="120" w:after="40"/></w:pPr>'
    f'<w:rPr>{_FONTS}<w:b/><w:color w:val="161614"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:style>'
    '<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/>'
    '<w:basedOn w:val="Normal"/>'
    '<w:pPr><w:ind w:left="360" w:hanging="216"/><w:spacing w:after="40" w:line="276" w:lineRule="auto"/></w:pPr>'
    "</w:style>"
    "</w:styles>"
)


@dataclass(frozen=True)
class CvMetadata:
    """Metadados honestos do currículo (docProps/core.xml no DOCX e Info Dictionary no PDF)."""

    title: str = ""
    creator: str = ""
    description: str = ""
    keywords: tuple[str, ...] = ()
    category: str = "Currículo"


def clean_xml_text(value: Any) -> str:
    """Texto pronto para o XML: remove o que o XML 1.0 não aceita e escapa < & > \"."""
    text = _INVALID_XML_RE.sub("", str(value if value is not None else ""))
    return escape(text, {'"': "&quot;"})


def _collapse_ws(value: Any) -> str:
    return " ".join(str(value if value is not None else "").split())


def _paragraph(text: str, style: str = "", bold: bool = False) -> str:
    clean = clean_xml_text(_collapse_ws(text))
    if not clean:
        return ""
    ppr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
    rpr = "<w:rPr><w:b/></w:rPr>" if bold else ""
    return f'<w:p>{ppr}<w:r>{rpr}<w:t xml:space="preserve">{clean}</w:t></w:r></w:p>'


def field_text(value: Any) -> str:
    """Extrai texto de um KitField ({text: ...}) ou string direta."""
    if isinstance(value, dict):
        return str(value.get("text") or "")
    return str(value or "")


_field_text = field_text


def build_base_cv(profile: dict[str, Any]) -> dict[str, Any]:
    """Converte o perfil do candidato para o mesmo contrato `cv` usado pelo pacote de candidatura."""
    target_role = str(profile.get("target_role") or "").strip()
    summary = str(profile.get("summary") or "").strip()
    experience_out: list[dict[str, Any]] = []
    for entry in profile.get("experience") or []:
        if not isinstance(entry, dict):
            continue
        highlights = [
            {
                "text": str(h).strip(),
                "origin": "profile",
                "edited": False,
                "flags": [],
                "original": str(h).strip(),
            }
            for h in (entry.get("highlights") or [])
            if str(h or "").strip()
        ]
        experience_out.append(
            {
                "role": str(entry.get("role") or "").strip(),
                "company": str(entry.get("company") or "").strip(),
                "period": str(entry.get("period") or "").strip(),
                "highlights": highlights,
            }
        )
    return {
        "headline": {
            "text": target_role,
            "origin": "profile",
            "edited": False,
            "flags": [],
            "original": target_role,
        },
        "summary": {
            "text": summary,
            "origin": "profile",
            "edited": False,
            "flags": [],
            "original": summary,
        },
        "skills": [str(s).strip() for s in (profile.get("core_skills") or []) if str(s or "").strip()],
        "experience": experience_out,
        "education": list(profile.get("education") or []),
        "certifications": list(profile.get("certifications") or []),
        "languages": dict(profile.get("languages") or {}) if isinstance(profile.get("languages"), dict) else {},
    }


def default_cv_metadata(cv: dict[str, Any], name: str) -> CvMetadata:
    """Deriva metadados honestos a partir do próprio conteúdo do currículo (modo currículo base)."""
    title = _collapse_ws(field_text(cv.get("headline"))) or "Currículo"
    creator = _collapse_ws(name)
    description = _collapse_ws(field_text(cv.get("summary")))[:500]
    skills = [
        _collapse_ws(s)
        for s in (cv.get("skills") or [])
        if _collapse_ws(s)
    ]
    deduped = tuple(dict.fromkeys(skills))[:25]
    return CvMetadata(
        title=title[:200],
        creator=creator[:200],
        description=description,
        keywords=deduped,
        category="Currículo",
    )


_LINK_CONTACT_KEYS = ("linkedin", "github", "portfolio")
# Valor sem domínio (só o usuário) vira o endereço do perfil na rede certa.
_PROFILE_PREFIX = {"linkedin": "linkedin.com/in/", "github": "github.com/"}
_HANDLE_RE = re.compile(r"^@?[A-Za-z0-9][A-Za-z0-9_-]{0,99}$")
_SCHEME_RE = re.compile(r"^[a-z][a-z0-9+.-]*://", re.IGNORECASE)


@dataclass(frozen=True)
class ContactItem:
    """Um item da linha de contato: o texto impresso e, para links, o endereço clicável."""

    text: str
    url: str = ""


def pretty_contact_link(key: str, value: Any) -> ContactItem | None:
    """`https://www.linkedin.com/in/ana/` vira `linkedin.com/in/ana`, com o endereço completo no link."""
    raw = _collapse_ws(value)
    if not raw:
        return None
    prefix = _PROFILE_PREFIX.get(key.lower())
    if prefix and _HANDLE_RE.match(raw):
        raw = prefix + raw.lstrip("@")
    candidate = raw if _SCHEME_RE.match(raw) else f"https://{raw}"
    try:
        parts = urlsplit(candidate)
        host = (parts.hostname or "").lower()
    except ValueError:
        return ContactItem(raw)
    if parts.scheme.lower() not in ("http", "https") or "." not in host or " " in raw or parts.username:
        return ContactItem(raw)
    shown_host = host[4:] if host.startswith("www.") else host
    path = unquote(parts.path).rstrip("/")
    url = urlunsplit((parts.scheme.lower(), parts.netloc, parts.path or "/", parts.query, parts.fragment))
    return ContactItem(f"{shown_host}{path}"[:120], url[:2048])


def format_phone(value: Any) -> str:
    """Telefone brasileiro só com dígitos ganha espaços e hífen; qualquer outro formato fica como veio."""
    raw = _collapse_ws(value)
    digits = re.sub(r"\D", "", raw)
    if not raw or not re.fullmatch(r"\+?[\d\s().-]+", raw) or re.search(r"[\s().-]", raw.lstrip("+")):
        return raw
    if len(digits) in (12, 13) and digits.startswith("55"):
        ddd, num = digits[2:4], digits[4:]
        return f"+55 {ddd} {num[:-4]}-{num[-4:]}"
    if len(digits) in (10, 11) and not raw.startswith("+"):
        ddd, num = digits[:2], digits[2:]
        return f"({ddd}) {num[:-4]}-{num[-4:]}"
    return raw


def contact_lines(contact: dict[str, Any] | None, location: str = "") -> list[list[ContactItem]]:
    """Contato em até 2 linhas: local, e-mail e telefone; depois links (sem https://) e extras."""
    seen: set[str] = set()
    first: list[ContactItem] = []
    second: list[ContactItem] = []

    def _add(target: list[ContactItem], item: ContactItem | None) -> None:
        if item is None or not item.text:
            return
        key = item.text.lower()
        if key not in seen:
            seen.add(key)
            target.append(item)

    loc = _collapse_ws(location)
    if loc:
        _add(first, ContactItem(loc))
    if isinstance(contact, dict):
        lower_map: dict[str, str] = {}
        for k, v in contact.items():
            if isinstance(k, str) and isinstance(v, (str, int, float)) and not isinstance(v, bool):
                lower_map.setdefault(k.lower(), str(v))
        email = _collapse_ws(lower_map.get("email"))
        if email:
            _add(first, ContactItem(email))
        phone = format_phone(lower_map.get("phone"))
        if phone:
            _add(first, ContactItem(phone))
        for key in _LINK_CONTACT_KEYS:
            if key in lower_map:
                _add(second, pretty_contact_link(key, lower_map[key]))
        for k, v in contact.items():
            if (
                isinstance(k, str)
                and k.lower() not in _CANONICAL_CONTACT_ORDER
                and isinstance(v, (str, int, float))
                and not isinstance(v, bool)
            ):
                clean = _collapse_ws(v)
                _add(second, ContactItem(clean) if clean else None)
    return [line for line in (first, second) if line]


def format_contact_line(contact: dict[str, Any] | None, location: str = "") -> str:
    """Linha de contato em texto simples, na ordem canônica: location, email, phone, links, extras."""
    return " · ".join(item.text for line in contact_lines(contact, location) for item in line)


def _pick_first_key(item: dict[str, Any], keys: tuple[str, ...], used: set[str]) -> str:
    for key in keys:
        if key in item:
            val = _collapse_ws(item.get(key))
            if val:
                used.add(key)
                return val
    return ""


def _extra_scalar_values(item: dict[str, Any], used: set[str]) -> list[str]:
    extras: list[str] = []
    for k, v in item.items():
        if k in used:
            continue
        if isinstance(v, (str, int, float)) and not isinstance(v, bool):
            val = _collapse_ws(v)
            if val:
                extras.append(val)
    return extras


def format_education_items(value: Any) -> list[str]:
    """Formata formação preservando campos canônicos, aliases legados e chaves extras."""
    raw_items = [value] if isinstance(value, dict) else (value[:40] if isinstance(value, list) else [])
    lines: list[str] = []
    for item in raw_items:
        if isinstance(item, dict):
            used: set[str] = set()
            course = _pick_first_key(item, ("course", "curso", "degree", "title"), used)
            institution = _pick_first_key(item, ("institution", "instituicao", "school"), used)
            period = _pick_first_key(item, ("period", "periodo", "year", "date"), used)
            status = _pick_first_key(item, ("status",), used)
            extras = _extra_scalar_values(item, used)

            main = " — ".join(part for part in (course, institution) if part)
            if period:
                main = f"{main} ({period})" if main else period
            tail = [part for part in (status, *extras) if part]
            if tail:
                suffix = " · ".join(tail)
                main = f"{main} · {suffix}" if main else suffix
            if main:
                lines.append(main)
        elif isinstance(item, (str, int, float)) and not isinstance(item, bool) and _collapse_ws(item):
            lines.append(_collapse_ws(item))
    return lines


def format_certification_items(value: Any) -> list[str]:
    """Formata certificações preservando campos canônicos, aliases legados e chaves extras."""
    raw_items = [value] if isinstance(value, dict) else (value[:40] if isinstance(value, list) else [])
    lines: list[str] = []
    for item in raw_items:
        if isinstance(item, dict):
            used: set[str] = set()
            cert_name = _pick_first_key(item, ("name", "nome", "title"), used)
            issuer = _pick_first_key(item, ("issuer", "emissor", "institution"), used)
            year = _pick_first_key(item, ("year", "ano", "date", "period"), used)
            extras = _extra_scalar_values(item, used)

            main = " — ".join(part for part in (cert_name, issuer) if part)
            if year:
                main = f"{main} ({year})" if main else year
            if extras:
                suffix = " · ".join(extras)
                main = f"{main} · {suffix}" if main else suffix
            if main:
                lines.append(main)
        elif isinstance(item, (str, int, float)) and not isinstance(item, bool) and _collapse_ws(item):
            lines.append(_collapse_ws(item))
    return lines


_LANGUAGE_DISPLAY: dict[str, str] = {
    "portugues": "Português",
    "ingles": "Inglês",
    "espanhol": "Espanhol",
    "frances": "Francês",
    "alemao": "Alemão",
    "italiano": "Italiano",
    "japones": "Japonês",
    "mandarim": "Mandarim",
    "chines": "Chinês",
    "cantones": "Cantonês",
    "coreano": "Coreano",
    "russo": "Russo",
    "arabe": "Árabe",
    "holandes": "Holandês",
    "sueco": "Sueco",
    "turco": "Turco",
    "polones": "Polonês",
    "hebraico": "Hebraico",
    "libras": "Libras",
    "noruegues": "Norueguês",
    "dinamarques": "Dinamarquês",
    "finlandes": "Finlandês",
    "grego": "Grego",
    "hungaro": "Húngaro",
    "ucraniano": "Ucraniano",
    "tailandes": "Tailandês",
    "indonesio": "Indonésio",
    "catalao": "Catalão",
}
_LEVEL_DISPLAY: dict[str, str] = {
    "nativo": "Nativo",
    "nativa": "Nativa",
    "bilingue": "Bilíngue",
    "fluente": "Fluente",
    "avancado": "Avançado",
    "proficiente": "Proficiente",
    "intermediario": "Intermediário",
    "basico": "Básico",
    "tecnico": "Técnico",
    "leitura": "Leitura",
    "conversacao": "Conversação",
}
_CEFR_LEVELS = frozenset({"a1", "a2", "b1", "b2", "c1", "c2"})


def format_language_entry(lang: Any, level: Any) -> str:
    """Formata um par idioma/nível com acentuação PT-BR correta."""
    lang_raw = str(lang or "").strip()
    lang_label = _LANGUAGE_DISPLAY.get(normalize_text(lang_raw)) or (
        lang_raw[:1].upper() + lang_raw[1:] if lang_raw else ""
    )
    lvl_raw = str(level or "").strip()
    lvl_norm = normalize_text(lvl_raw)
    if lvl_norm in _LEVEL_DISPLAY:
        lvl_label = _LEVEL_DISPLAY[lvl_norm]
    elif lvl_norm in _CEFR_LEVELS:
        lvl_label = lvl_norm.upper()
    elif lvl_raw:
        first, sep, rest = lvl_raw.partition(" ")
        first_norm = normalize_text(first)
        if first_norm in _LEVEL_DISPLAY:
            lvl_label = f"{_LEVEL_DISPLAY[first_norm]}{sep}{rest}"
        else:
            lvl_label = lvl_raw[:1].upper() + lvl_raw[1:]
    else:
        lvl_label = ""
    if not lang_label:
        return lvl_label
    return f"{lang_label}: {lvl_label}" if lvl_label else lang_label


_format_language_entry = format_language_entry


def build_core_xml(metadata: CvMetadata) -> str:
    """Gera docProps/core.xml sanitizado contra XML injection e caracteres inválidos XML 1.0."""
    title = clean_xml_text(_collapse_ws(metadata.title)[:200])
    creator = clean_xml_text(_collapse_ws(metadata.creator)[:200])
    description = clean_xml_text(_collapse_ws(metadata.description)[:500])
    kw_joined = ", ".join(_collapse_ws(k) for k in metadata.keywords if _collapse_ws(k))
    keywords = clean_xml_text(kw_joined[:500])
    category = clean_xml_text((_collapse_ws(metadata.category) or "Currículo")[:100])
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<cp:coreProperties '
        'xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
        'xmlns:dc="http://purl.org/dc/elements/1.1/" '
        'xmlns:dcterms="http://purl.org/dc/terms/" '
        'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
        f"<dc:title>{title}</dc:title>"
        f"<dc:creator>{creator}</dc:creator>"
        f"<dc:description>{description}</dc:description>"
        f"<cp:keywords>{keywords}</cp:keywords>"
        f"<cp:category>{category}</cp:category>"
        "</cp:coreProperties>"
    )


def _contact_paragraph(items: list[ContactItem], links: list[str], *, last: bool) -> str:
    runs: list[str] = []
    for idx, item in enumerate(items):
        if idx:
            runs.append('<w:r><w:t xml:space="preserve"> · </w:t></w:r>')
        text = clean_xml_text(item.text)
        if item.url:
            links.append(item.url)
            runs.append(f'<w:hyperlink r:id="rIdL{len(links)}"><w:r><w:t xml:space="preserve">{text}</w:t></w:r></w:hyperlink>')
        else:
            runs.append(f'<w:r><w:t xml:space="preserve">{text}</w:t></w:r>')
    spacing = "" if last else '<w:spacing w:after="0"/>'
    return f'<w:p><w:pPr><w:pStyle w:val="ContactLine"/>{spacing}</w:pPr>{"".join(runs)}</w:p>'


def build_document_xml(
    cv: dict[str, Any],
    contact: dict[str, Any] | None,
    name: str,
    *,
    location: str = "",
) -> str:
    return _build_document(cv, contact, name, location=location)[0]


def _build_document(
    cv: dict[str, Any],
    contact: dict[str, Any] | None,
    name: str,
    *,
    location: str = "",
) -> tuple[str, list[str]]:
    parts: list[str] = [_paragraph(name, "Title")]
    links: list[str] = []
    lines = contact_lines(contact, location=location)
    for idx, line in enumerate(lines):
        parts.append(_contact_paragraph(line, links, last=idx == len(lines) - 1))
    headline = field_text(cv.get("headline"))
    if headline.strip():
        parts.append(_paragraph(headline, "Subtitle"))

    summary = field_text(cv.get("summary"))
    if summary.strip():
        parts += [_paragraph("Resumo", "Heading1"), _paragraph(summary)]

    skills = [str(s).strip() for s in cv.get("skills") or [] if str(s or "").strip()]
    if skills:
        parts += [_paragraph("Competências", "Heading1"), _paragraph(" · ".join(skills))]

    experience = [e for e in cv.get("experience") or [] if isinstance(e, dict)]
    if experience:
        parts.append(_paragraph("Experiência", "Heading1"))
        for exp in experience:
            head = " — ".join(
                str(exp.get(k) or "").strip()
                for k in ("role", "company", "period")
                if str(exp.get(k) or "").strip()
            )
            if head:
                parts.append(_paragraph(head, "JobHeader"))
            for h in exp.get("highlights") or []:
                text = field_text(h).strip()
                if text:
                    parts.append(_paragraph(f"• {text}", "ListBullet"))

    edu_lines = format_education_items(cv.get("education"))
    if edu_lines:
        parts.append(_paragraph("Formação", "Heading1"))
        parts += [_paragraph(f"• {line}", "ListBullet") for line in edu_lines]

    cert_lines = format_certification_items(cv.get("certifications"))
    if cert_lines:
        parts.append(_paragraph("Certificações", "Heading1"))
        parts += [_paragraph(f"• {line}", "ListBullet") for line in cert_lines]

    languages = cv.get("languages")
    if isinstance(languages, dict) and languages:
        parts.append(_paragraph("Idiomas", "Heading1"))
        parts += [_paragraph(f"• {format_language_entry(k, v)}", "ListBullet") for k, v in languages.items()]

    body = "".join(p for p in parts if p)
    xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:document xmlns:w="{_W_NS}" xmlns:r="{_R_NS}"><w:body>{body}'
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>'
        '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="0" w:footer="0" w:gutter="0"/>'
        "</w:sectPr></w:body></w:document>"
    )
    if len(xml.encode("utf-8")) > MAX_DOCUMENT_XML_BYTES:
        raise ValueError("O CV passa do limite de 256 KB.")
    return xml, links


def _zip_entry(zf: zipfile.ZipFile, name: str, data: str) -> None:
    info = zipfile.ZipInfo(name, date_time=_FIXED_DATE)
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = 0o600 << 16
    info.create_system = 3
    zf.writestr(info, data.encode("utf-8"))


def build_cv_docx(
    cv: dict[str, Any],
    contact: dict[str, Any] | None,
    name: str,
    *,
    location: str = "",
    metadata: CvMetadata | None = None,
) -> bytes:
    """Bytes do .docx do CV (1 coluna, ATS-safe, com docProps/core.xml determinístico)."""
    document, links = _build_document(cv, contact, name, location=location)
    meta = metadata if metadata is not None else default_cv_metadata(cv, name)
    core_xml = build_core_xml(meta)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        _zip_entry(zf, "[Content_Types].xml", CONTENT_TYPES)
        _zip_entry(zf, "_rels/.rels", ROOT_RELS)
        _zip_entry(zf, "docProps/core.xml", core_xml)
        _zip_entry(zf, "word/document.xml", document)
        _zip_entry(zf, "word/_rels/document.xml.rels", document_rels(links))
        _zip_entry(zf, "word/styles.xml", STYLES)
    return buf.getvalue()


def safe_slug(value: Any, max_len: int = 40, fallback: str = "vaga") -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", normalize_text(str(value or ""))).strip("-")[:max_len].strip("-")
    return slug or fallback


def _safe_ext(ext: str) -> str:
    clean = re.sub(r"[^a-z0-9]", "", str(ext or "docx").lower())
    return clean if clean in ("docx", "pdf") else "docx"


def cv_filename(company: Any, job_id: int, ext: str = "docx") -> str:
    return f"CV-{safe_slug(company)}-{int(job_id)}.{_safe_ext(ext)}"


def base_cv_filename(name: Any, ext: str = "docx") -> str:
    return f"CV-{safe_slug(name, fallback='curriculo')}.{_safe_ext(ext)}"


DOCX_MIME = _DOCX_MIME
