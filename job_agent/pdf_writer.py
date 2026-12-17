"""CV em PDF 1.4 legível por ATS, 100% Python stdlib (sem dependências externas).

Fontes padrão Type1 (Helvetica / Helvetica-Bold) com WinAnsiEncoding (cobre 100% PT-BR),
métricas AFM para quebra de linha precisa em A4, streams comprimidos com FlateDecode,
Info Dictionary em UTF-16BE e saída determinística (mesma entrada → mesmos bytes).
"""

from __future__ import annotations

import unicodedata
import zlib
from dataclasses import dataclass
from typing import Any

from job_agent.docx_writer import (
    CvMetadata,
    default_cv_metadata,
    field_text,
    format_certification_items,
    contact_lines,
    format_education_items,
    format_language_entry,
)

PDF_MIME = "application/pdf"
PAGE_WIDTH = 595.28   # A4 em pontos (210 mm)
PAGE_HEIGHT = 841.89  # A4 em pontos (297 mm)
MARGIN_X = 54.0       # ~1,9 cm
MARGIN_TOP = 54.0
MARGIN_BOTTOM = 54.0
CONTENT_WIDTH = PAGE_WIDTH - 2 * MARGIN_X

MAX_PDF_PAGES = 10
MAX_PDF_BYTES = 512 * 1024

_COLOR_INK = (0.086, 0.086, 0.078)       # #161614
_COLOR_CONTACT = (0.290, 0.282, 0.259)   # #4A4842
_COLOR_SUBTITLE = (0.176, 0.169, 0.157)  # #2D2B28
_COLOR_BODY = (0.122, 0.118, 0.110)      # #1F1E1C
_COLOR_RULE = (0.784, 0.769, 0.737)      # #C8C4BC

# Larguras AFM oficiais (em 1/1000 em) para WinAnsiEncoding (códigos 0x20..0xFF, 224 entradas).
_HELVETICA_WIDTHS: tuple[int, ...] = (
    # 0x20..0x2F
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    # 0x30..0x3F
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    # 0x40..0x4F
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    # 0x50..0x5F
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    # 0x60..0x6F
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    # 0x70..0x7F
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 350,
    # 0x80..0x8F (CP1252)
    556, 350, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350,
    # 0x90..0x9F (CP1252: 0x95=• 350, 0x96=– 556, 0x97=— 1000)
    350, 222, 222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 350, 500, 667,
    # 0xA0..0xAF
    278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333,
    # 0xB0..0xBF (0xB7=· 278, 0xBA=º 365)
    400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611,
    # 0xC0..0xCF (À..Ï)
    667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
    # 0xD0..0xDF (Ð..ß)
    722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
    # 0xE0..0xEF (à..ï)
    556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278,
    # 0xF0..0xFF (ð..ÿ)
    556, 556, 556, 556, 556, 556, 556, 584, 556, 556, 556, 556, 556, 500, 556, 500,
)

_HELVETICA_BOLD_WIDTHS: tuple[int, ...] = (
    # 0x20..0x2F
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
    # 0x30..0x3F
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
    # 0x40..0x4F
    975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
    # 0x50..0x5F
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
    # 0x60..0x6F
    333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
    # 0x70..0x7F
    611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584, 350,
    # 0x80..0x8F
    556, 350, 278, 556, 500, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350,
    # 0x90..0x9F
    350, 278, 278, 500, 500, 350, 556, 1000, 333, 1000, 556, 333, 944, 350, 500, 667,
    # 0xA0..0xAF
    278, 333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333,
    # 0xB0..0xBF
    400, 584, 333, 333, 333, 611, 556, 278, 333, 333, 365, 556, 834, 834, 834, 611,
    # 0xC0..0xCF
    722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
    # 0xD0..0xDF
    722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
    # 0xE0..0xEF
    556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278,
    # 0xF0..0xFF
    611, 611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556,
)

_TYPOGRAPHIC_FALLBACK: dict[str, str] = {
    "\u00a0": " ",   # NBSP
    "\u2002": " ",
    "\u2003": " ",
    "\u2009": " ",
    "\u2010": "-",   # hyphen
    "\u2011": "-",   # non-breaking hyphen
    "\u2012": "-",   # figure dash
    "\u2015": "—",   # horizontal bar
    "\u2212": "-",   # minus sign
    "\u2043": "•",   # hyphen bullet
    "\u25aa": "•",
    "\u25cf": "•",
    "\u25e6": "•",
    "\u2192": "->",  # arrow
}
_FORBIDDEN_PDF_CATS = frozenset({"Cc", "Cf", "Zl", "Zp", "Cs"})


def sanitize_pdf_text(value: Any) -> str:
    """Converte texto livre para string segura compatível com WinAnsiEncoding (CP1252).

    Aplica NFC primeiro (preserva acentos PT-BR vindos em NFD, ex.: macOS/Word); normaliza ou
    remove silenciosamente caracteres fora de CP1252 (emojis, CJK, controles) sem quebrar o stream.
    """
    raw = unicodedata.normalize("NFC", str(value if value is not None else ""))
    out: list[str] = []
    for ch in raw:
        if ch in ("\r", "\n", "\t"):
            out.append(" ")
            continue
        if unicodedata.category(ch) in _FORBIDDEN_PDF_CATS:
            continue
        mapped = _TYPOGRAPHIC_FALLBACK.get(ch, ch)
        try:
            encoded = mapped.encode("cp1252")
            if all(b >= 0x20 and b != 0x7F for b in encoded):
                out.append(mapped)
                continue
        except UnicodeEncodeError:
            pass
        # Degradação segura via NFKD (ex.: letras latinas estendidas → base ASCII; emojis → removidos).
        decomposed = unicodedata.normalize("NFKD", mapped)
        for sub in decomposed:
            if unicodedata.category(sub).startswith("M"):
                continue
            try:
                enc = sub.encode("cp1252")
                if all(b >= 0x20 and b != 0x7F for b in enc):
                    out.append(sub)
            except UnicodeEncodeError:
                continue
    return " ".join("".join(out).split())


def encode_pdf_literal(text: str) -> bytes:
    """Codifica texto em string literal PDF (...) escapando \\, (, ) e bytes não-ASCII em octal."""
    raw = text.encode("cp1252", errors="ignore")
    parts: list[bytes] = [b"("]
    for b in raw:
        if b == 0x5C:  # backslash
            parts.append(b"\\\\")
        elif b == 0x28:  # (
            parts.append(b"\\(")
        elif b == 0x29:  # )
            parts.append(b"\\)")
        elif 0x20 <= b <= 0x7E:
            parts.append(bytes([b]))
        else:
            parts.append(f"\\{b:03o}".encode("ascii"))
    parts.append(b")")
    return b"".join(parts)


def encode_pdf_utf16_hex(value: Any, max_len: int) -> bytes:
    """Codifica metadado no Info Dictionary como hex UTF-16BE com BOM (<FEFF...>)."""
    raw_nfc = unicodedata.normalize("NFC", str(value if value is not None else ""))
    cleaned = "".join(
        " " if ch in ("\r", "\n", "\t") else ch
        for ch in raw_nfc
        if ch in ("\r", "\n", "\t") or unicodedata.category(ch) not in _FORBIDDEN_PDF_CATS
    )
    collapsed = " ".join(cleaned.split())[:max_len]
    payload = b"\xfe\xff" + collapsed.encode("utf-16-be", errors="ignore")
    return b"<" + payload.hex().upper().encode("ascii") + b">"


def _measure_text_pt(text: str, font_size: float, bold: bool) -> float:
    widths = _HELVETICA_BOLD_WIDTHS if bold else _HELVETICA_WIDTHS
    total = 0
    for b in text.encode("cp1252", errors="ignore"):
        if 0x20 <= b <= 0xFF:
            total += widths[b - 0x20]
        else:
            total += 556
    return total * font_size / 1000.0


def _wrap_text(text: str, max_width: float, font_size: float, bold: bool) -> list[str]:
    """Quebra texto em linhas respeitando max_width em pontos, inclusive palavras muito longas (URLs)."""
    clean = sanitize_pdf_text(text)
    if not clean:
        return []
    words = clean.split(" ")
    lines: list[str] = []
    current = ""

    def _break_long_word(word: str) -> list[str]:
        chunks: list[str] = []
        buf = ""
        for ch in word:
            cand = buf + ch
            if buf and _measure_text_pt(cand, font_size, bold) > max_width:
                chunks.append(buf)
                buf = ch
            else:
                buf = cand
        if buf:
            chunks.append(buf)
        return chunks

    for word in words:
        cand = f"{current} {word}" if current else word
        if _measure_text_pt(cand, font_size, bold) <= max_width:
            current = cand
            continue
        if current:
            lines.append(current)
            current = ""
        if _measure_text_pt(word, font_size, bold) <= max_width:
            current = word
        else:
            pieces = _break_long_word(word)
            lines.extend(pieces[:-1])
            current = pieces[-1] if pieces else ""
    if current:
        lines.append(current)
    return lines


@dataclass(frozen=True)
class _Block:
    kind: str  # "title" | "contact" | "subtitle" | "heading" | "job_header" | "body" | "bullet"
    lines: tuple[str, ...]
    font_name: str  # "/F1" | "/F2"
    font_size: float
    leading: float
    color: tuple[float, float, float]
    space_before: float
    space_after: float
    indent_x: float = 0.0
    continuation_indent_x: float = 0.0
    draw_rule: bool = False
    keep_with_next: bool = False
    links: tuple[tuple[str, str], ...] = ()  # (texto impresso, endereço) que vira área clicável


def _build_blocks(
    cv: dict[str, Any],
    contact: dict[str, Any] | None,
    name: str,
    *,
    location: str = "",
) -> list[_Block]:
    blocks: list[_Block] = []

    def _add(
        kind: str,
        text: str,
        *,
        bold: bool = False,
        size: float = 10.5,
        leading: float = 14.0,
        color: tuple[float, float, float] = _COLOR_BODY,
        before: float = 0.0,
        after: float = 4.0,
        indent: float = 0.0,
        cont_indent: float = 0.0,
        rule: bool = False,
        keep_next: bool = False,
        uppercase: bool = False,
        links: tuple[tuple[str, str], ...] = (),
    ) -> None:
        clean = sanitize_pdf_text(text)
        if not clean:
            return
        if uppercase:
            clean = clean.upper()
        max_w = max(80.0, CONTENT_WIDTH - max(indent, cont_indent))
        wrapped = _wrap_text(clean, max_w, size, bold)
        if not wrapped:
            return
        blocks.append(
            _Block(
                kind=kind,
                lines=tuple(wrapped),
                font_name="/F2" if bold else "/F1",
                font_size=size,
                leading=leading,
                color=color,
                space_before=before,
                space_after=after,
                indent_x=indent,
                continuation_indent_x=cont_indent,
                draw_rule=rule,
                keep_with_next=keep_next,
                links=links,
            )
        )

    def _add_bullet(text: str) -> None:
        clean = sanitize_pdf_text(text)
        if not clean:
            return
        bullet_prefix = "• "
        indent = 6.0
        cont_indent = 15.0
        wrapped = _wrap_text(clean, CONTENT_WIDTH - cont_indent, 10.5, False)
        if not wrapped:
            return
        lines = (f"{bullet_prefix}{wrapped[0]}", *wrapped[1:])
        blocks.append(
            _Block(
                kind="bullet",
                lines=lines,
                font_name="/F1",
                font_size=10.5,
                leading=14.0,
                color=_COLOR_BODY,
                space_before=0.0,
                space_after=3.0,
                indent_x=indent,
                continuation_indent_x=cont_indent,
            )
        )

    _add("title", name, bold=True, size=18.0, leading=22.0, color=_COLOR_INK, after=4.0)

    lines = contact_lines(contact, location=location)
    for idx, line in enumerate(lines):
        _add(
            "contact",
            " · ".join(item.text for item in line),
            size=9.5,
            leading=13.0,
            color=_COLOR_CONTACT,
            after=6.0 if idx == len(lines) - 1 else 0.0,
            links=tuple((sanitize_pdf_text(item.text), item.url) for item in line if item.url),
        )

    headline = field_text(cv.get("headline"))
    if headline.strip():
        _add("subtitle", headline, bold=True, size=11.5, leading=15.0, color=_COLOR_SUBTITLE, after=10.0)

    summary = field_text(cv.get("summary"))
    if summary.strip():
        _add(
            "heading",
            "Resumo",
            bold=True,
            size=11.0,
            leading=15.0,
            color=_COLOR_INK,
            before=12.0,
            after=6.0,
            rule=True,
            keep_next=True,
            uppercase=True,
        )
        _add("body", summary)

    skills = [str(s).strip() for s in cv.get("skills") or [] if str(s or "").strip()]
    if skills:
        _add(
            "heading",
            "Competências",
            bold=True,
            size=11.0,
            leading=15.0,
            color=_COLOR_INK,
            before=12.0,
            after=6.0,
            rule=True,
            keep_next=True,
            uppercase=True,
        )
        _add("body", " · ".join(skills))

    experience = [e for e in cv.get("experience") or [] if isinstance(e, dict)]
    if experience:
        _add(
            "heading",
            "Experiência",
            bold=True,
            size=11.0,
            leading=15.0,
            color=_COLOR_INK,
            before=12.0,
            after=6.0,
            rule=True,
            keep_next=True,
            uppercase=True,
        )
        for idx, exp in enumerate(experience):
            head = " — ".join(
                str(exp.get(k) or "").strip()
                for k in ("role", "company", "period")
                if str(exp.get(k) or "").strip()
            )
            if head:
                _add(
                    "job_header",
                    head,
                    bold=True,
                    size=10.5,
                    leading=14.0,
                    color=_COLOR_INK,
                    before=8.0 if idx > 0 else 2.0,
                    after=3.0,
                    keep_next=True,
                )
            for h in exp.get("highlights") or []:
                text = field_text(h).strip()
                if text:
                    _add_bullet(text)

    edu_lines = format_education_items(cv.get("education"))
    if edu_lines:
        _add(
            "heading",
            "Formação",
            bold=True,
            size=11.0,
            leading=15.0,
            color=_COLOR_INK,
            before=12.0,
            after=6.0,
            rule=True,
            keep_next=True,
            uppercase=True,
        )
        for line in edu_lines:
            _add_bullet(line)

    cert_lines = format_certification_items(cv.get("certifications"))
    if cert_lines:
        _add(
            "heading",
            "Certificações",
            bold=True,
            size=11.0,
            leading=15.0,
            color=_COLOR_INK,
            before=12.0,
            after=6.0,
            rule=True,
            keep_next=True,
            uppercase=True,
        )
        for line in cert_lines:
            _add_bullet(line)

    languages = cv.get("languages")
    if isinstance(languages, dict) and languages:
        _add(
            "heading",
            "Idiomas",
            bold=True,
            size=11.0,
            leading=15.0,
            color=_COLOR_INK,
            before=12.0,
            after=6.0,
            rule=True,
            keep_next=True,
            uppercase=True,
        )
        for k, v in languages.items():
            _add_bullet(format_language_entry(k, v))

    return blocks


def _block_height(block: _Block, at_top: bool) -> float:
    before = 0.0 if at_top else block.space_before
    return before + len(block.lines) * block.leading + block.space_after


def _keep_group_height(blocks: list[_Block], start_idx: int, at_top: bool, usable_height: float) -> float:
    """Altura para manter toda a cadeia consecutiva keep_with_next + o bloco seguinte."""
    total = _block_height(blocks[start_idx], at_top)
    cur = start_idx
    while blocks[cur].keep_with_next and cur + 1 < len(blocks):
        cur += 1
        nxt = blocks[cur]
        nxt_h = _block_height(nxt, at_top=False)
        if nxt.keep_with_next:
            total += nxt_h
        else:
            total += nxt_h if nxt_h <= usable_height else (nxt.space_before + nxt.leading)
            break
    return total


def _render_pages(blocks: list[_Block]) -> list[bytes]:
    """Pagina os blocos em A4 respeitando cadeia keep_with_next e MAX_PDF_PAGES."""
    return _render_pages_with_links(blocks)[0]


_LinkRect = tuple[float, float, float, float, str]


def _render_pages_with_links(blocks: list[_Block]) -> tuple[list[bytes], list[list[_LinkRect]]]:
    """Como _render_pages, mais as áreas clicáveis (x0, y0, x1, y1, endereço) de cada página."""
    pages: list[list[bytes]] = [[]]
    page_links: list[list[_LinkRect]] = [[]]
    y = PAGE_HEIGHT - MARGIN_TOP
    at_top = True
    usable_height = PAGE_HEIGHT - MARGIN_TOP - MARGIN_BOTTOM

    def _new_page() -> None:
        nonlocal y, at_top
        if len(pages) >= MAX_PDF_PAGES:
            raise ValueError(f"O CV em PDF passa do limite de {MAX_PDF_PAGES} páginas.")
        pages.append([])
        page_links.append([])
        y = PAGE_HEIGHT - MARGIN_TOP
        at_top = True

    for idx, block in enumerate(blocks):
        needed = _keep_group_height(blocks, idx, at_top, usable_height)
        if not at_top:
            if needed <= usable_height and y - needed < MARGIN_BOTTOM:
                _new_page()
            elif y - _block_height(block, at_top=False) < MARGIN_BOTTOM:
                _new_page()

        if not at_top:
            y -= block.space_before

        r, g, b = block.color
        for line_idx, line in enumerate(block.lines):
            if not at_top and y - block.leading < MARGIN_BOTTOM:
                _new_page()
            x = MARGIN_X + (block.indent_x if line_idx == 0 else block.continuation_indent_x)
            baseline_y = y - block.font_size
            cmd = (
                f"BT {r:.3f} {g:.3f} {b:.3f} rg "
                f"{block.font_name} {block.font_size:.2f} Tf "
                f"1 0 0 1 {x:.2f} {baseline_y:.2f} Tm "
            ).encode("ascii") + encode_pdf_literal(line) + b" Tj ET\n"
            pages[-1].append(cmd)
            bold = block.font_name == "/F2"
            for shown, url in block.links:
                pos = line.find(shown)
                if pos < 0 or not shown:
                    continue
                x0 = x + _measure_text_pt(line[:pos], block.font_size, bold)
                x1 = x0 + _measure_text_pt(shown, block.font_size, bold)
                page_links[-1].append((x0, baseline_y - 2.0, x1, baseline_y + block.font_size, url))
            y -= block.leading
            at_top = False

        if block.draw_rule:
            rule_y = y + 2.0
            rr, rg, rb = _COLOR_RULE
            rule_cmd = (
                f"q {rr:.3f} {rg:.3f} {rb:.3f} RG 0.50 w "
                f"{MARGIN_X:.2f} {rule_y:.2f} m "
                f"{PAGE_WIDTH - MARGIN_X:.2f} {rule_y:.2f} l S Q\n"
            ).encode("ascii")
            pages[-1].append(rule_cmd)

        y -= block.space_after

    return [b"".join(cmds) for cmds in pages], page_links


def _pdf_uri(url: str) -> bytes:
    """Endereço como string literal PDF: só ASCII (o resto vira %XX) e parênteses/barras escapados."""
    ascii_url = "".join(ch if 0x21 <= ord(ch) < 0x7F else "".join(f"%{b:02X}" for b in ch.encode("utf-8")) for ch in url)
    escaped = ascii_url.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    return b"(" + escaped.encode("ascii") + b")"


def _assemble_pdf(
    page_streams: list[bytes],
    metadata: CvMetadata,
    page_links: list[list[_LinkRect]] | None = None,
) -> bytes:
    """Monta arquivo PDF 1.4 válido com tabela xref exata e Info Dictionary UTF-16BE."""
    # Objetos fixos: 1=Catalog, 2=Pages, 3=Helvetica, 4=Helvetica-Bold
    objects: dict[int, bytes] = {
        3: b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        4: b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    }
    page_ids: list[int] = []
    next_id = 5
    for page_idx, stream_bytes in enumerate(page_streams):
        compressed = zlib.compress(stream_bytes, level=6)
        content_id = next_id
        page_id = next_id + 1
        next_id += 2
        annot_ids: list[int] = []
        links_here = page_links[page_idx] if page_links and page_idx < len(page_links) else []
        for x0, y0, x1, y1, url in links_here:
            objects[next_id] = (
                f"<< /Type /Annot /Subtype /Link /Rect [{x0:.2f} {y0:.2f} {x1:.2f} {y1:.2f}] "
                "/Border [0 0 0] /A << /S /URI /URI "
            ).encode("ascii") + _pdf_uri(url) + b" >> >>"
            annot_ids.append(next_id)
            next_id += 1
        annots = f" /Annots [{' '.join(f'{a} 0 R' for a in annot_ids)}]" if annot_ids else ""
        objects[content_id] = (
            f"<< /Length {len(compressed)} /Filter /FlateDecode >>\nstream\n".encode("ascii")
            + compressed
            + b"\nendstream"
        )
        objects[page_id] = (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {PAGE_WIDTH:.2f} {PAGE_HEIGHT:.2f}] "
            f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {content_id} 0 R{annots} >>"
        ).encode("ascii")
        page_ids.append(page_id)

    kids_ref = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects[1] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objects[2] = f"<< /Type /Pages /Kids [{kids_ref}] /Count {len(page_ids)} >>".encode("ascii")

    info_id = next_id
    kw_text = ", ".join(str(k).strip() for k in metadata.keywords if str(k or "").strip())
    objects[info_id] = (
        b"<< /Title " + encode_pdf_utf16_hex(metadata.title, 200)
        + b" /Author " + encode_pdf_utf16_hex(metadata.creator, 200)
        + b" /Subject " + encode_pdf_utf16_hex(metadata.description, 500)
        + b" /Keywords " + encode_pdf_utf16_hex(kw_text, 500)
        + b" /Creator " + encode_pdf_utf16_hex("Karreira", 60)
        + b" /Producer " + encode_pdf_utf16_hex("Karreira PDF 1.4", 60)
        + b" >>"
    )

    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    total_objs = info_id
    offsets: list[int] = [0] * (total_objs + 1)

    for obj_num in range(1, total_objs + 1):
        offsets[obj_num] = len(out)
        out.extend(f"{obj_num} 0 obj\n".encode("ascii"))
        out.extend(objects[obj_num])
        out.extend(b"\nendobj\n")

    xref_offset = len(out)
    out.extend(f"xref\n0 {total_objs + 1}\n".encode("ascii"))
    out.extend(b"0000000000 65535 f \n")
    for obj_num in range(1, total_objs + 1):
        out.extend(f"{offsets[obj_num]:010d} 00000 n \n".encode("ascii"))

    out.extend(
        (
            f"trailer\n<< /Size {total_objs + 1} /Root 1 0 R /Info {info_id} 0 R >>\n"
            f"startxref\n{xref_offset}\n%%EOF\n"
        ).encode("ascii")
    )

    pdf_bytes = bytes(out)
    if len(pdf_bytes) > MAX_PDF_BYTES:
        raise ValueError(f"O CV em PDF passa do limite de {MAX_PDF_BYTES // 1024} KB.")
    return pdf_bytes


def build_cv_pdf(
    cv: dict[str, Any],
    contact: dict[str, Any] | None,
    name: str,
    *,
    location: str = "",
    metadata: CvMetadata | None = None,
) -> bytes:
    """Gera bytes de um PDF 1.4 ATS-ready (1 coluna, A4, WinAnsiEncoding, FlateDecode)."""
    blocks = _build_blocks(cv, contact, name, location=location)
    page_streams, page_links = _render_pages_with_links(blocks)
    meta = metadata if metadata is not None else default_cv_metadata(cv, name)
    return _assemble_pdf(page_streams, meta, page_links)
