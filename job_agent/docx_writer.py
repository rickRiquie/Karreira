"""CV em .docx legível por ATS, só com stdlib (zipfile + XML escrito à mão).

Uma coluna, sem tabelas, imagens, caixas de texto, cabeçalho ou rodapé. Marcadores "•" literais
(sem numbering.xml). ZIP determinístico: mesma entrada → mesmos bytes.
"""

from __future__ import annotations

import io
import re
import zipfile
from typing import Any, Iterable
from xml.sax.saxutils import escape

from job_agent.filters import normalize_text

MAX_DOCUMENT_XML_BYTES = 256 * 1024
_FIXED_DATE = (1980, 1, 1, 0, 0, 0)
# Fora do XML 1.0: controles (exceto \t \n \r), substitutos e U+FFFE/U+FFFF.
_INVALID_XML_RE = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff￾￿]")
_W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
_DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

CONTENT_TYPES = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    '<Default Extension="xml" ContentType="application/xml"/>'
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
    "</Relationships>"
)
# Sem esta relação o Word ignora o styles.xml.
DOCUMENT_RELS = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    '<Relationship Id="rId1" '
    'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" '
    'Target="styles.xml"/>'
    "</Relationships>"
)
_FONTS = '<w:rFonts w:ascii="Liberation Sans" w:hAnsi="Liberation Sans" w:eastAsia="Liberation Sans" w:cs="Arial"/>'
STYLES = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    f'<w:styles xmlns:w="{_W_NS}">'
    f'<w:docDefaults><w:rPrDefault><w:rPr>{_FONTS}<w:sz w:val="22"/><w:szCs w:val="22"/>'
    '<w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault>'
    '<w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault>'
    "</w:docDefaults>"
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>'
    f'<w:qFormat/><w:rPr>{_FONTS}<w:sz w:val="22"/></w:rPr></w:style>'
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/>'
    '<w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/></w:pPr>'
    f'<w:rPr>{_FONTS}<w:b/><w:sz w:val="36"/></w:rPr></w:style>'
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>'
    '<w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/>'
    f'<w:outlineLvl w:val="0"/></w:pPr><w:rPr>{_FONTS}<w:b/><w:sz w:val="28"/></w:rPr></w:style>'
    '<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/><w:basedOn w:val="Normal"/>'
    '<w:pPr><w:ind w:left="360" w:hanging="216"/><w:spacing w:after="40"/></w:pPr></w:style>'
    "</w:styles>"
)


def clean_xml_text(value: Any) -> str:
    """Texto pronto para o XML: remove o que o XML 1.0 não aceita e escapa < & > \"."""
    text = _INVALID_XML_RE.sub("", str(value if value is not None else ""))
    return escape(text, {'"': "&quot;"})


def _paragraph(text: str, style: str = "", bold: bool = False) -> str:
    clean = clean_xml_text(" ".join(str(text).split()))
    if not clean:
        return ""
    ppr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
    rpr = "<w:rPr><w:b/></w:rPr>" if bold else ""
    return f'<w:p>{ppr}<w:r>{rpr}<w:t xml:space="preserve">{clean}</w:t></w:r></w:p>'


def _field_text(value: Any) -> str:
    if isinstance(value, dict):
        return str(value.get("text") or "")
    return str(value or "")


def _items_text(value: Any) -> Iterable[str]:
    """Formação/certificações: aceita textos e objetos (valores unidos por " — ")."""
    if isinstance(value, dict):
        yield " — ".join(str(v) for v in value.values() if isinstance(v, (str, int, float)) and str(v).strip())
        return
    if isinstance(value, list):
        for item in value[:40]:
            if isinstance(item, dict):
                yield " — ".join(
                    str(v) for v in item.values() if isinstance(v, (str, int, float)) and str(v).strip()
                )
            elif isinstance(item, (str, int, float)) and str(item).strip():
                yield str(item)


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


def _format_language_entry(lang: Any, level: Any) -> str:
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


def build_document_xml(cv: dict[str, Any], contact: dict[str, Any] | None, name: str) -> str:
    parts: list[str] = [_paragraph(name, "Title")]
    contact_line = " · ".join(
        str(v).strip() for v in (contact or {}).values() if isinstance(v, (str, int)) and str(v).strip()
    )
    parts.append(_paragraph(contact_line))
    parts.append(_paragraph(_field_text(cv.get("headline")), bold=True))

    summary = _field_text(cv.get("summary"))
    if summary.strip():
        parts += [_paragraph("Resumo", "Heading1"), _paragraph(summary)]

    skills = [str(s).strip() for s in cv.get("skills") or [] if str(s or "").strip()]
    if skills:
        parts += [_paragraph("Competências", "Heading1"), _paragraph(" · ".join(skills))]

    experience = [e for e in cv.get("experience") or [] if isinstance(e, dict)]
    if experience:
        parts.append(_paragraph("Experiência", "Heading1"))
        for exp in experience:
            head = " — ".join(str(exp.get(k) or "").strip() for k in ("role", "company", "period") if str(exp.get(k) or "").strip())
            parts.append(_paragraph(head, bold=True))
            for h in exp.get("highlights") or []:
                text = _field_text(h).strip()
                if text:
                    parts.append(_paragraph(f"• {text}", "ListBullet"))

    for title, key in (("Formação", "education"), ("Certificações", "certifications")):
        lines = [t for t in _items_text(cv.get(key)) if t.strip()]
        if lines:
            parts.append(_paragraph(title, "Heading1"))
            parts += [_paragraph(f"• {line}", "ListBullet") for line in lines]

    languages = cv.get("languages")
    if isinstance(languages, dict) and languages:
        parts.append(_paragraph("Idiomas", "Heading1"))
        parts += [_paragraph(f"• {_format_language_entry(k, v)}", "ListBullet") for k, v in languages.items()]

    body = "".join(p for p in parts if p)
    xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:document xmlns:w="{_W_NS}"><w:body>{body}'
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>'
        '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="0" w:footer="0" w:gutter="0"/>'
        "</w:sectPr></w:body></w:document>"
    )
    if len(xml.encode("utf-8")) > MAX_DOCUMENT_XML_BYTES:
        raise ValueError("O CV passa do limite de 256 KB.")
    return xml


def _zip_entry(zf: zipfile.ZipFile, name: str, data: str) -> None:
    info = zipfile.ZipInfo(name, date_time=_FIXED_DATE)
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = 0o600 << 16
    info.create_system = 3
    zf.writestr(info, data.encode("utf-8"))


def build_cv_docx(cv: dict[str, Any], contact: dict[str, Any] | None, name: str) -> bytes:
    """Bytes do .docx do CV (conteúdo = cv do pacote salvo, já revisado pelo usuário)."""
    document = build_document_xml(cv, contact, name)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        _zip_entry(zf, "[Content_Types].xml", CONTENT_TYPES)
        _zip_entry(zf, "_rels/.rels", ROOT_RELS)
        _zip_entry(zf, "word/document.xml", document)
        _zip_entry(zf, "word/_rels/document.xml.rels", DOCUMENT_RELS)
        _zip_entry(zf, "word/styles.xml", STYLES)
    return buf.getvalue()


def safe_slug(value: Any, max_len: int = 40) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", normalize_text(str(value or ""))).strip("-")[:max_len].strip("-")
    return slug or "vaga"


def cv_filename(company: Any, job_id: int) -> str:
    return f"CV-{safe_slug(company)}-{int(job_id)}.docx"


DOCX_MIME = _DOCX_MIME
