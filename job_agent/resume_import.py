"""Import de currículo: valida o arquivo, lê o Word localmente e monta uma proposta de perfil.

Nada aqui grava em disco nem registra o conteúdo do currículo: o arquivo vive só na memória
da requisição, e as mensagens de erro nunca repetem o conteúdo recebido.
"""

from __future__ import annotations

import base64
import binascii
import io
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import unicodedata
import xml.etree.ElementTree as ET
import xml.parsers.expat as expat
import zipfile
import zlib
from dataclasses import dataclass, field
from http import HTTPStatus
from pathlib import Path
from typing import Any, Callable, Literal

from job_agent.ai_providers import (
    PROVIDER_LABELS,
    AIProviderError,
    fallback_warning,
    get_provider,
    resolve_provider_id,
)
from job_agent.config import AppSettings, _clean_str_list, _clean_text
from job_agent.filters import _UF_NAMES, normalize_text
from job_agent.models import LEVELS
from job_agent.tracks import get_tracks

MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_TEXT_CHARS = 30_000
MAX_DOCX_XML_BYTES = 5 * 1024 * 1024
MAX_COMPRESSION_RATIO = 100
# A taxa de compressão só importa quando o XML descompactado é grande (zip bomb).
RATIO_CHECK_MIN_BYTES = 1024 * 1024
MAX_FILENAME_CHARS = 200
MAX_PDF_STREAMS = 400
MAX_PDF_STREAM_BYTES = 2 * 1024 * 1024
MAX_PDF_TOTAL_BYTES = 10 * 1024 * 1024
MAX_XML_DEPTH = 256
MAX_CMAP_BYTES = 128 * 1024
MAX_CMAP_RANGE = 4096
MAX_CMAP_ENTRIES = 16_384
MAX_CMAP_SRC_HEX = 8
MAX_CMAP_DST_HEX = 32
MAX_OBJSTM_TOTAL_BYTES = 2 * 1024 * 1024
MIN_PDF_ALPHA_CHARS = 15
OCR_SKIP_MIN_ALPHA_CHARS = 80
OCR_SKIP_MIN_WORDS = 12
MAX_PDF_TOOL_OUTPUT_BYTES = 256 * 1024
PDFTOTEXT_TIMEOUT_SECONDS = 10.0
PDFTOPPM_TIMEOUT_SECONDS = 15.0
TESSERACT_LANGS_TIMEOUT_SECONDS = 5.0
TESSERACT_PAGE_TIMEOUT_SECONDS = 15.0
OCR_TOTAL_BUDGET_SECONDS = 45.0
MAX_OCR_PAGES = 4
OCR_DPI = 200

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_MC = "{http://schemas.openxmlformats.org/markup-compatibility/2006}"
_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_DANGEROUS_XML = re.compile(rb"<!\s*(DOCTYPE|ENTITY)", re.IGNORECASE)

ResumeKind = Literal["pdf", "docx"]

PROPOSAL_KEYS = (
    "name",
    "target_role",
    "location",
    "summary",
    "core_skills",
    "differentials",
    "languages",
    "experience",
    "education",
    "certifications",
    "tracks",
    "target_levels",
)
MAX_SUGGESTED_TRACKS = 3
MIN_SKILLS_PER_TRACK = 2
# Uma trilha só é sugerida se o currículo tiver ao menos uma tecnologia central dela
# (peso alto no catálogo), não só tecnologias de apoio como Python ou Docker.
CORE_SKILL_WEIGHT = 12
MAX_SUMMARY_CHARS = 600


class ResumeImportError(Exception):
    """Erro de import com o status HTTP correspondente e uma mensagem segura para exibir."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = int(status)
        self.message = message


def detect_kind(filename: str, data: bytes) -> ResumeKind:
    """Confere nome, tamanho e se o conteúdo bate com a extensão (.pdf ou .docx)."""
    name = str(filename or "").strip()
    if not name or len(name) > MAX_FILENAME_CHARS or "/" in name or "\\" in name or "\x00" in name:
        raise ResumeImportError(HTTPStatus.BAD_REQUEST, "Nome de arquivo inválido.")
    if len(data) > MAX_FILE_BYTES:
        raise ResumeImportError(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "O arquivo passa de 5 MB.")

    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext == "pdf" and data.startswith(b"%PDF-"):
        return "pdf"
    if ext == "docx" and _is_docx(data):
        return "docx"
    raise ResumeImportError(
        HTTPStatus.UNSUPPORTED_MEDIA_TYPE,
        "Envie um currículo em PDF ou Word (.docx). O conteúdo precisa corresponder à extensão.",
    )


def _is_docx(data: bytes) -> bool:
    if not data.startswith(b"PK"):
        return False
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            return "word/document.xml" in zf.namelist()
    except zipfile.BadZipFile:
        return False


def _invalid_docx() -> ResumeImportError:
    return ResumeImportError(
        HTTPStatus.UNSUPPORTED_MEDIA_TYPE, "Não consegui ler este Word. Tente salvar de novo como .docx."
    )


def extract_docx_text(data: bytes) -> str:
    """Extrai o texto do corpo de um .docx, com defesas contra zip bomb e XML malicioso."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            try:
                info = zf.getinfo("word/document.xml")
            except KeyError:
                raise _invalid_docx() from None
            if info.file_size > MAX_DOCX_XML_BYTES:
                raise _invalid_docx()
            ratio = info.file_size / max(info.compress_size, 1)
            if info.file_size > RATIO_CHECK_MIN_BYTES and ratio > MAX_COMPRESSION_RATIO:
                raise _invalid_docx()
            with zf.open(info) as fh:
                raw = fh.read(MAX_DOCX_XML_BYTES + 1)
            actual_ratio = len(raw) / max(info.compress_size, 1)
            if len(raw) > RATIO_CHECK_MIN_BYTES and actual_ratio > MAX_COMPRESSION_RATIO:
                raise _invalid_docx()
    except (zipfile.BadZipFile, zlib.error, EOFError, NotImplementedError, RuntimeError, ValueError):
        raise _invalid_docx() from None
    if len(raw) > MAX_DOCX_XML_BYTES or _DANGEROUS_XML.search(raw):
        raise _invalid_docx()
    root = _parse_without_doctype(raw)
    paragraphs: list[str] = []
    _collect_paragraphs(root, None, paragraphs)

    text = "\n".join(paragraphs)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text[:MAX_TEXT_CHARS]


class _DoctypeFound(Exception):
    pass


def _reject_doctype(*_args: Any) -> None:
    raise _DoctypeFound


def _parse_without_doctype(raw: bytes) -> ET.Element:
    """Faz o parse recusando DOCTYPE/ENTITY em qualquer codificação (o filtro de bytes só vê UTF-8)."""
    checker = expat.ParserCreate()
    checker.StartDoctypeDeclHandler = _reject_doctype
    checker.EntityDeclHandler = _reject_doctype
    try:
        checker.Parse(raw, True)
        return ET.fromstring(raw)
    except (_DoctypeFound, expat.ExpatError, ET.ParseError):
        raise _invalid_docx() from None


def _is_docx_list_paragraph(p_el: ET.Element) -> bool:
    """Detecta parágrafo de lista automática do Word/LibreOffice (w:numPr ou estilo List*)."""
    for child in p_el:
        if child.tag != f"{_W}pPr":
            continue
        for prop in child:
            if prop.tag == f"{_W}numPr":
                return True
            if prop.tag == f"{_W}pStyle":
                val = str(prop.attrib.get(f"{_W}val") or "").lower()
                if "list" in val:
                    return True
    return False


def _collect_paragraphs(el: ET.Element, current: list[str] | None, out: list[str]) -> None:
    """Junta o texto de cada w:p iterativamente (sem RecursionError) respeitando MAX_XML_DEPTH.
    Parágrafos aninhados (caixas de texto) viram linhas próprias, e mc:Fallback é ignorado."""
    stack: list[tuple[str, Any, list[str] | None, int]] = [("visit", el, current, 0)]
    while stack:
        action, payload, cur, depth = stack.pop()
        if action == "close_p":
            parts_list, is_list = payload
            line = "".join(parts_list)
            if is_list:
                trimmed = line.lstrip("\t ")
                if trimmed:
                    line = trimmed if _BULLET_PREFIX_RE.match(trimmed) else f"• {trimmed}"
                else:
                    line = ""
            out.append(line)
            continue
        if action == "text":
            if cur is not None:
                cur.append(payload)
            continue
        if depth > MAX_XML_DEPTH:
            raise _invalid_docx()
        for child in reversed(list(payload)):
            tag = child.tag
            if tag == f"{_MC}Fallback":
                continue
            if tag == f"{_W}p":
                parts: list[str] = []
                is_list = _is_docx_list_paragraph(child)
                stack.append(("close_p", (parts, is_list), None, depth + 1))
                stack.append(("visit", child, parts, depth + 1))
            elif cur is not None and tag == f"{_W}t":
                stack.append(("text", child.text or "", cur, depth + 1))
            elif cur is not None and tag == f"{_W}tab":
                stack.append(("text", "\t", cur, depth + 1))
            elif cur is not None and tag in (f"{_W}br", f"{_W}cr"):
                stack.append(("text", "\n", cur, depth + 1))
            else:
                stack.append(("visit", child, cur, depth + 1))


_PDF_SKIP_STREAM_RE = re.compile(
    rb"/Subtype\s*/(?:Image|Type1C|CIDFontType0C|OpenType)\b"
    rb"|/(?:DCTDecode|JPXDecode|CCITTFaxDecode|JBIG2Decode|Crypt|ASCII85Decode|ASCIIHexDecode|LZWDecode|RunLengthDecode)\b"
    rb"|/Length1\b"
)
_PDF_FILTER_RE = re.compile(rb"/Filter\b")
_PDF_FLATE_RE = re.compile(rb"/(?:FlateDecode|Fl)(?![A-Za-z0-9_])")
_PDF_LENGTH_INT_RE = re.compile(rb"/Length\s+(\d{1,9})(?!\s+\d+\s+R\b)")
_PDF_OBJ_RE = re.compile(rb"(\d{1,9})\s+\d{1,9}\s+obj\b")
_PDF_OBJSTM_RE = re.compile(rb"/Type\s*/ObjStm\b")
_PDF_TOUNICODE_RE = re.compile(rb"/ToUnicode\s+(\d{1,9})\s+\d{1,9}\s+R\b")
_PDF_FONT_REF_RE = re.compile(rb"/([A-Za-z0-9_+.-]{1,128})\s+(\d{1,9})\s+\d{1,9}\s+R\b")
_PDF_DELIMITERS = frozenset(b"()<>[]{}/%")
_PDF_WHITESPACE = frozenset(b" \t\r\n\f\x00")
_PDF_NUM_RE = re.compile(r"^[+-]?(?:\d+\.?\d*|\.\d+)$")


def _find_pdf_dict_and_obj(header: bytes) -> tuple[bytes, int | None]:
    """Localiza o dicionário << ... >> logo antes de 'stream' e o número do objeto."""
    end = len(header)
    while end > 0 and header[end - 1] in _PDF_WHITESPACE:
        end -= 1
    dict_bytes = b""
    search_before = end
    if end >= 2 and header[end - 2 : end] == b">>":
        depth = 0
        pos = end - 2
        while pos >= 0:
            if header[pos : pos + 2] == b">>":
                depth += 1
                pos -= 2
            elif header[pos : pos + 2] == b"<<":
                depth -= 1
                if depth == 0:
                    dict_bytes = header[pos:end]
                    search_before = pos
                    break
                pos -= 2
            else:
                pos -= 1
    obj_num: int | None = None
    matches = list(_PDF_OBJ_RE.finditer(header[:search_before]))
    if matches:
        obj_num = int(matches[-1].group(1))
    return dict_bytes, obj_num


def _inflate_pdf_stream(dict_bytes: bytes, raw_stream: bytes, limit: int) -> bytes | None:
    """Descomprime stream PDF respeitando teto de memória (mitiga zlib bomb)."""
    if limit <= 0 or _PDF_SKIP_STREAM_RE.search(dict_bytes):
        return None
    if _PDF_FLATE_RE.search(dict_bytes):
        for wbits in (zlib.MAX_WBITS, -zlib.MAX_WBITS):
            try:
                decomp = zlib.decompressobj(wbits)
                return decomp.decompress(raw_stream, limit)
            except zlib.error:
                continue
        return None
    if _PDF_FILTER_RE.search(dict_bytes):
        return None
    return raw_stream[:limit]


def _hex_to_bytes(hex_str: str) -> bytes:
    cleaned = hex_str.strip()
    if len(cleaned) % 2 == 1:
        cleaned += "0"
    try:
        return bytes.fromhex(cleaned)
    except ValueError:
        return b""


def _hex_to_utf16(hex_str: str) -> str:
    cleaned = hex_str.strip()
    if len(cleaned) % 2 == 1:
        cleaned = "0" + cleaned
    try:
        return bytes.fromhex(cleaned).decode("utf-16-be", errors="ignore")
    except ValueError:
        return ""


_CMAP_BFCHAR_PAIR_RE = re.compile(r"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>")
_CMAP_RANGE_HEAD_RE = re.compile(r"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*([\[<])")
_CMAP_HEX_RE = re.compile(r"<([0-9A-Fa-f]+)>")
_HEX_CHARS = frozenset("0123456789abcdefABCDEF")


def _iter_cmap_blocks(text: str, start_marker: str, end_marker: str):
    """Itera blocos delimitados em tempo linear; para ao não encontrar o fim."""
    pos = 0
    start_len = len(start_marker)
    end_len = len(end_marker)
    text_len = len(text)
    while pos < text_len:
        start_idx = text.find(start_marker, pos)
        if start_idx == -1:
            break
        after_start = start_idx + start_len
        if after_start < text_len and (text[after_start].isalnum() or text[after_start] == "_"):
            pos = after_start
            continue
        end_idx = text.find(end_marker, after_start)
        if end_idx == -1:
            break
        yield text[after_start:end_idx]
        pos = end_idx + end_len


def _parse_cmap(stream_bytes: bytes) -> dict[bytes, str]:
    """Lê tabelas beginbfchar / beginbfrange de um stream /ToUnicode em tempo linear com tetos anti-DoS."""
    if len(stream_bytes) > MAX_CMAP_BYTES:
        stream_bytes = stream_bytes[:MAX_CMAP_BYTES]
    text = stream_bytes.decode("latin-1")
    cmap: dict[bytes, str] = {}
    for block in _iter_cmap_blocks(text, "beginbfchar", "endbfchar"):
        for pair_m in _CMAP_BFCHAR_PAIR_RE.finditer(block):
            if len(cmap) >= MAX_CMAP_ENTRIES:
                return cmap
            src_hex, dst_hex = pair_m.groups()
            if len(src_hex) > MAX_CMAP_SRC_HEX or len(dst_hex) > MAX_CMAP_DST_HEX:
                continue
            src_padded = src_hex if len(src_hex) % 2 == 0 else "0" + src_hex
            try:
                src_bytes = bytes.fromhex(src_padded)
            except ValueError:
                continue
            dst_text = _hex_to_utf16(dst_hex)
            if src_bytes and dst_text:
                cmap[src_bytes] = dst_text

    for block in _iter_cmap_blocks(text, "beginbfrange", "endbfrange"):
        pos = 0
        block_len = len(block)
        while pos < block_len and len(cmap) < MAX_CMAP_ENTRIES:
            m = _CMAP_RANGE_HEAD_RE.search(block, pos)
            if not m:
                break
            s_hex, e_hex, kind = m.groups()
            if kind == "[":
                close_idx = block.find("]", m.end())
                if close_idx == -1:
                    break
                arr_body: str | None = block[m.end() : close_idx]
                d_hex: str | None = None
                pos = close_idx + 1
            else:
                close_idx = block.find(">", m.end())
                if close_idx == -1:
                    break
                d_hex = block[m.end() : close_idx]
                arr_body = None
                pos = close_idx + 1
                if not d_hex or not all(ch in _HEX_CHARS for ch in d_hex):
                    continue

            if len(s_hex) > MAX_CMAP_SRC_HEX or len(e_hex) > MAX_CMAP_SRC_HEX:
                continue
            s_pad = s_hex if len(s_hex) % 2 == 0 else "0" + s_hex
            key_len = max(1, len(s_pad) // 2)
            start = int(s_hex, 16)
            end = int(e_hex, 16)
            if end < start or (end - start) > MAX_CMAP_RANGE:
                continue
            remaining = MAX_CMAP_ENTRIES - len(cmap)
            span = min(end - start + 1, remaining)
            if arr_body is not None:
                items = _CMAP_HEX_RE.findall(arr_body)
                for offset, item_hex in enumerate(items[: min(len(items), span)]):
                    if len(item_hex) > MAX_CMAP_DST_HEX:
                        continue
                    dst_text = _hex_to_utf16(item_hex)
                    if dst_text:
                        try:
                            cmap[(start + offset).to_bytes(key_len, "big")] = dst_text
                        except OverflowError:
                            break
            elif d_hex and len(d_hex) <= MAX_CMAP_DST_HEX:
                dst_int = int(d_hex, 16)
                dst_len = max(2, (len(d_hex) + 1) // 2)
                for offset in range(span):
                    try:
                        src_b = (start + offset).to_bytes(key_len, "big")
                        dst_b = (dst_int + offset).to_bytes(dst_len, "big")
                    except OverflowError:
                        break
                    decoded = dst_b.decode("utf-16-be", errors="ignore")
                    if decoded:
                        cmap[src_b] = decoded
    return cmap


def _extract_font_cmap_links(
    raw_sources: list[bytes],
) -> tuple[dict[int, int], dict[str, int]]:
    """Mapeia objeto de fonte -> objeto ToUnicode e /FontName -> objeto de fonte."""
    font_obj_to_cmap: dict[int, int] = {}
    font_name_to_obj: dict[str, int] = {}

    for blob in raw_sources:
        for obj_m in _PDF_OBJ_RE.finditer(blob):
            obj_num = int(obj_m.group(1))
            snippet = blob[obj_m.end() : obj_m.end() + 2048]
            endobj_pos = snippet.find(b"endobj")
            if endobj_pos != -1:
                snippet = snippet[:endobj_pos]
            tu_m = _PDF_TOUNICODE_RE.search(snippet)
            if tu_m:
                font_obj_to_cmap[obj_num] = int(tu_m.group(1))

        for font_m in re.finditer(rb"/Font\s*<<", blob):
            start = font_m.end()
            depth = 1
            pos = start
            limit = min(len(blob), start + 4096)
            while pos < limit and depth > 0:
                if blob[pos : pos + 2] == b"<<":
                    depth += 1
                    pos += 2
                elif blob[pos : pos + 2] == b">>":
                    depth -= 1
                    pos += 2
                else:
                    pos += 1
            block = blob[start : pos - 2 if depth == 0 else pos]
            for name_b, target_b in _PDF_FONT_REF_RE.findall(block):
                font_name_to_obj[name_b.decode("latin-1")] = int(target_b)

    return font_obj_to_cmap, font_name_to_obj


def _read_objstm_blobs(dict_bytes: bytes, stm: bytes) -> list[bytes]:
    """Extrai objetos sintéticos de um stream /ObjStm para localizar dicionários de fonte."""
    n_m = re.search(rb"/N\s+(\d{1,9})", dict_bytes)
    first_m = re.search(rb"/First\s+(\d{1,9})", dict_bytes)
    if not n_m or not first_m:
        return []
    count = min(int(n_m.group(1)), 500)
    first = int(first_m.group(1))
    if first <= 0 or first > len(stm):
        return []
    nums = [int(x) for x in re.findall(rb"\d{1,9}", stm[:first])[: count * 2]]
    if len(nums) < 2:
        return []
    pairs = [(nums[i], nums[i + 1]) for i in range(0, len(nums) - 1, 2)]
    out: list[bytes] = []
    total_bytes = 0
    prev_off = -1
    for idx, (obj_num, rel_off) in enumerate(pairs):
        if rel_off < prev_off:
            continue
        prev_off = rel_off
        start = first + rel_off
        end = first + pairs[idx + 1][1] if idx + 1 < len(pairs) else len(stm)
        if 0 <= start < end <= len(stm):
            chunk_len = end - start
            if total_bytes + chunk_len > MAX_OBJSTM_TOTAL_BYTES:
                break
            total_bytes += chunk_len
            out.append(f"{obj_num} 0 obj\n".encode("ascii") + stm[start:end] + b"\nendobj")
    return out


def _read_pdf_literal(data: bytes, start: int) -> tuple[bytes, int]:
    """Lê string literal (...) com parênteses aninhados e escapes."""
    n = len(data)
    i = start + 1
    depth = 1
    out = bytearray()
    escapes = {
        ord("n"): 0x0A,
        ord("r"): 0x0D,
        ord("t"): 0x09,
        ord("b"): 0x08,
        ord("f"): 0x0C,
        ord("("): 0x28,
        ord(")"): 0x29,
        ord("\\"): 0x5C,
    }
    while i < n and depth > 0:
        b = data[i]
        if b == ord("\\"):
            i += 1
            if i >= n:
                break
            esc = data[i]
            if esc in escapes:
                out.append(escapes[esc])
                i += 1
            elif esc == ord("\r"):
                i += 2 if i + 1 < n and data[i + 1] == ord("\n") else 1
            elif esc == ord("\n"):
                i += 1
            elif ord("0") <= esc <= ord("7"):
                oct_digits = bytes([esc])
                for _ in range(2):
                    if i + 1 < n and ord("0") <= data[i + 1] <= ord("7"):
                        i += 1
                        oct_digits += bytes([data[i]])
                    else:
                        break
                out.append(int(oct_digits, 8) & 0xFF)
                i += 1
            else:
                out.append(esc)
                i += 1
        elif b == ord("("):
            depth += 1
            out.append(b)
            i += 1
        elif b == ord(")"):
            depth -= 1
            if depth > 0:
                out.append(b)
            i += 1
        else:
            out.append(b)
            i += 1
    return bytes(out), i


def _tokenize_pdf_content(data: bytes) -> list[tuple[str, Any]]:
    """Tokenizador linear para streams de conteúdo PDF (BT/Tf/Tj/TJ/Td/Tm)."""
    tokens: list[tuple[str, Any]] = []
    n = len(data)
    i = 0
    array_stack: list[list[Any]] | None = None

    def _emit(tok: tuple[str, Any]) -> None:
        if array_stack is not None:
            array_stack[-1].append(tok)
        else:
            tokens.append(tok)

    while i < n:
        b = data[i]
        if b in _PDF_WHITESPACE:
            i += 1
            continue
        if b == ord("%"):
            while i < n and data[i] not in (0x0A, 0x0D):
                i += 1
            continue
        if b == ord("("):
            raw, i = _read_pdf_literal(data, i)
            _emit(("bytes", raw, False))
            continue
        if data[i : i + 2] in (b"<<", b">>"):
            i += 2
            continue
        if b == ord("<"):
            end = data.find(b">", i + 1)
            if end == -1:
                i += 1
                continue
            hex_only = re.sub(rb"\s+", b"", data[i + 1 : end]).decode("ascii", errors="ignore")
            _emit(("bytes", _hex_to_bytes(hex_only), True))
            i = end + 1
            continue
        if b == ord("["):
            if array_stack is None:
                array_stack = [[]]
            else:
                array_stack.append([])
            i += 1
            continue
        if b == ord("]"):
            if array_stack is not None:
                done = array_stack.pop()
                if not array_stack:
                    array_stack = None
                    tokens.append(("array", done))
            i += 1
            continue
        if b == ord("/"):
            j = i + 1
            while j < n and data[j] not in _PDF_WHITESPACE and data[j] not in _PDF_DELIMITERS:
                j += 1
            _emit(("name", data[i + 1 : j].decode("latin-1")))
            i = j
            continue

        j = i
        while j < n and data[j] not in _PDF_WHITESPACE and data[j] not in _PDF_DELIMITERS:
            j += 1
        word = data[i:j].decode("latin-1")
        i = j if j > i else i + 1
        if _PDF_NUM_RE.fullmatch(word):
            _emit(("num", float(word)))
        else:
            _emit(("op", word))
    return tokens


def _decode_pdf_bytes(
    raw: bytes,
    is_hex: bool,
    cmap: dict[bytes, str] | None,
    key_lens: tuple[int, ...],
    fallback_cmap: dict[bytes, str] | None,
    fallback_lens: tuple[int, ...],
) -> str:
    active_cmap = cmap
    active_lens = key_lens
    if not active_cmap and fallback_cmap and (is_hex or any(b < 0x20 and b not in (9, 10, 13) for b in raw)):
        active_cmap = fallback_cmap
        active_lens = fallback_lens

    if active_cmap and active_lens:
        parts: list[str] = []
        matched = 0
        pos = 0
        while pos < len(raw):
            hit = None
            for klen in active_lens:
                chunk = raw[pos : pos + klen]
                if len(chunk) == klen and chunk in active_cmap:
                    parts.append(active_cmap[chunk])
                    pos += klen
                    matched += 1
                    hit = True
                    break
            if not hit:
                b = raw[pos]
                if 32 <= b <= 126 or b in (9, 10, 13):
                    parts.append(chr(b))
                pos += 1
        if matched > 0:
            return "".join(parts)

    if raw.startswith(b"\xfe\xff"):
        return raw[2:].decode("utf-16-be", errors="ignore")
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        try:
            return raw.decode("cp1252")
        except UnicodeDecodeError:
            return raw.decode("latin-1")


def _extract_text_from_content_stream(
    stream_bytes: bytes,
    font_cmaps: dict[str, dict[bytes, str]],
    fallback_cmap: dict[bytes, str] | None,
) -> str:
    tokens = _tokenize_pdf_content(stream_bytes)
    font_lens = {name: tuple(sorted({len(k) for k in cmap}, reverse=True)) for name, cmap in font_cmaps.items()}
    fallback_lens = tuple(sorted({len(k) for k in fallback_cmap}, reverse=True)) if fallback_cmap else ()

    out: list[str] = []
    stack: list[tuple[str, Any]] = []
    current_font = ""
    prev_x: float | None = None
    prev_y: float | None = None

    def _ends_ws() -> bool:
        return not out or out[-1].endswith((" ", "\n", "\t"))

    def _append_newline() -> None:
        if out and not out[-1].endswith("\n"):
            out.append("\n")

    def _decode(raw: bytes, is_hex: bool) -> str:
        return _decode_pdf_bytes(
            raw,
            is_hex,
            font_cmaps.get(current_font),
            font_lens.get(current_font, ()),
            fallback_cmap,
            fallback_lens,
        )

    for tok in tokens:
        kind = tok[0]
        if kind != "op":
            stack.append(tok)
            if len(stack) > 64:
                stack = stack[-32:]
            continue

        op = tok[1]
        if op == "BT":
            prev_x = None
            prev_y = None
            stack.clear()
        elif op == "ET":
            _append_newline()
            prev_x = None
            prev_y = None
            stack.clear()
        elif op == "Tf" and len(stack) >= 2 and stack[-2][0] == "name":
            current_font = stack[-2][1]
            stack.clear()
        elif op == "Tj" and stack and stack[-1][0] == "bytes":
            out.append(_decode(stack[-1][1], stack[-1][2]))
            stack.clear()
        elif op == "'" and stack and stack[-1][0] == "bytes":
            _append_newline()
            out.append(_decode(stack[-1][1], stack[-1][2]))
            stack.clear()
        elif op == '"' and len(stack) >= 3 and stack[-1][0] == "bytes":
            _append_newline()
            out.append(_decode(stack[-1][1], stack[-1][2]))
            stack.clear()
        elif op == "TJ" and stack and stack[-1][0] == "array":
            for item in stack[-1][1]:
                if item[0] == "bytes":
                    out.append(_decode(item[1], item[2]))
                elif item[0] == "num" and item[1] < -100 and not _ends_ws():
                    out.append(" ")
            stack.clear()
        elif op in ("Td", "TD") and len(stack) >= 2 and stack[-1][0] == "num" and stack[-2][0] == "num":
            tx, ty = stack[-2][1], stack[-1][1]
            if abs(ty) > 1:
                _append_newline()
            elif tx > 0 and not _ends_ws():
                out.append(" ")
            stack.clear()
        elif op == "Tm" and len(stack) >= 6 and stack[-1][0] == "num" and stack[-2][0] == "num":
            x, y = stack[-2][1], stack[-1][1]
            if prev_y is not None and abs(y - prev_y) > 2:
                _append_newline()
            elif prev_x is not None and x > prev_x and not _ends_ws():
                out.append(" ")
            prev_x, prev_y = x, y
            stack.clear()
        elif op == "T*":
            _append_newline()
            stack.clear()
        else:
            stack.clear()

    return "".join(out)


def _normalize_extracted_pdf_text(text: str) -> str:
    """Normaliza texto extraído de PDF em Unicode NFC, sem controles e limitado a MAX_TEXT_CHARS."""
    clean = unicodedata.normalize("NFC", text or "")
    clean = _CONTROL_RE.sub("", clean)
    clean = re.sub(r"[ \t]+\n", "\n", clean)
    clean = re.sub(r"\n{3,}", "\n\n", clean).strip()
    return clean[:MAX_TEXT_CHARS]


_ALPHA_WORD_RE = re.compile(r"[A-Za-zÀ-ÿ]{3,}")


def _alpha_count(text: str) -> int:
    return sum(ch.isalpha() for ch in text)


def _useful_word_count(text: str) -> int:
    return len(_ALPHA_WORD_RE.findall(text))


def _has_useful_digital_text(text: str) -> bool:
    """Critério para pular OCR: texto digital substancial (não apenas 1 linha de rodapé/URL)."""
    return (
        _alpha_count(text) >= OCR_SKIP_MIN_ALPHA_CHARS
        and _useful_word_count(text) >= OCR_SKIP_MIN_WORDS
    )


def _clean_subprocess_env() -> dict[str, str]:
    """Ambiente mínimo para utilitários locais de PDF, sem expor chaves/tokens do processo."""
    env: dict[str, str] = {}
    for key in ("PATH", "LANG", "LC_ALL", "LC_CTYPE", "TESSDATA_PREFIX", "TMPDIR", "HOME"):
        val = os.environ.get(key)
        if val is not None:
            env[key] = val
    return env


def _run_bounded_command(
    argv: list[str],
    *,
    timeout: float,
    input_bytes: bytes | None = None,
    max_output_bytes: int = MAX_PDF_TOOL_OUTPUT_BYTES,
) -> tuple[int, bytes]:
    """Executa comando local (shell=False) com timeout rígido e teto de leitura em stdout."""
    if timeout <= 0:
        return -1, b""
    try:
        proc = subprocess.Popen(
            argv,
            stdin=subprocess.PIPE if input_bytes is not None else subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            shell=False,
            env=_clean_subprocess_env(),
        )
    except OSError:
        return -1, b""

    timed_out = False

    def _on_timeout() -> None:
        nonlocal timed_out
        timed_out = True
        try:
            proc.kill()
        except OSError:
            pass

    timer = threading.Timer(timeout, _on_timeout)
    timer.daemon = True
    timer.start()

    writer_thread: threading.Thread | None = None
    if input_bytes is not None and proc.stdin is not None:
        def _feed_stdin() -> None:
            assert proc.stdin is not None
            try:
                proc.stdin.write(input_bytes)
                proc.stdin.flush()
            except OSError:
                pass
            finally:
                try:
                    proc.stdin.close()
                except OSError:
                    pass

        writer_thread = threading.Thread(target=_feed_stdin, daemon=True)
        writer_thread.start()

    chunks: list[bytes] = []
    total = 0
    truncated = False
    try:
        assert proc.stdout is not None
        while True:
            remaining = max_output_bytes - total
            if remaining <= 0:
                truncated = True
                try:
                    proc.kill()
                except OSError:
                    pass
                break
            chunk = proc.stdout.read(min(16384, remaining))
            if not chunk:
                break
            chunks.append(chunk)
            total += len(chunk)
    except OSError:
        pass
    finally:
        try:
            if proc.stdout is not None:
                proc.stdout.close()
        except OSError:
            pass
        try:
            proc.wait(timeout=2.0)
        except (subprocess.TimeoutExpired, OSError):
            try:
                proc.kill()
                proc.wait(timeout=1.0)
            except (subprocess.TimeoutExpired, OSError):
                pass
        timer.cancel()
        if writer_thread is not None:
            writer_thread.join(timeout=1.0)

    if timed_out:
        return -1, b""
    rc = 0 if truncated else (proc.returncode if proc.returncode is not None else -1)
    return rc, b"".join(chunks)


def extract_pdf_text_pure(data: bytes) -> str:
    """Camada 1: extrai texto de PDF digital usando apenas a biblioteca padrão (sem binários externos)."""
    if not data or not data.startswith(b"%PDF-"):
        return ""

    pos = 0
    streams_seen = 0
    budget = MAX_PDF_TOTAL_BYTES
    cmaps_by_obj: dict[int, dict[bytes, str]] = {}
    content_streams: list[bytes] = []
    extra_obj_blobs: list[bytes] = []

    while streams_seen < MAX_PDF_STREAMS and budget > 0:
        idx = data.find(b"stream", pos)
        if idx == -1:
            break
        if idx > 0 and data[idx - 1] not in b" \t\r\n\f\x00>":
            pos = idx + 6
            continue
        after = idx + 6
        if data[after : after + 2] == b"\r\n":
            stream_start = after + 2
        elif data[after : after + 1] in (b"\n", b"\r"):
            stream_start = after + 1
        else:
            pos = after
            continue

        header = data[max(0, idx - 4096) : idx]
        dict_bytes, obj_num = _find_pdf_dict_and_obj(header)

        end_idx = -1
        len_m = _PDF_LENGTH_INT_RE.search(dict_bytes)
        if len_m:
            declared = int(len_m.group(1))
            if 0 <= declared <= len(data) - stream_start:
                probe_pos = stream_start + declared
                near = data.find(b"endstream", probe_pos, min(len(data), probe_pos + 32))
                if near != -1:
                    end_idx = near
                    raw_end = probe_pos
        if end_idx == -1:
            end_idx = data.find(b"endstream", stream_start)
            if end_idx == -1:
                break
            raw_end = end_idx
            if data[raw_end - 2 : raw_end] == b"\r\n":
                raw_end -= 2
            elif raw_end > stream_start and data[raw_end - 1 : raw_end] in (b"\n", b"\r"):
                raw_end -= 1

        streams_seen += 1
        pos = end_idx + 9
        raw_stream = data[stream_start:raw_end]
        decompressed = _inflate_pdf_stream(dict_bytes, raw_stream, min(MAX_PDF_STREAM_BYTES, budget))
        if not decompressed:
            continue
        budget -= len(decompressed)

        if _PDF_OBJSTM_RE.search(dict_bytes):
            extra_obj_blobs.extend(_read_objstm_blobs(dict_bytes, decompressed))
            continue

        if b"beginbfchar" in decompressed or b"beginbfrange" in decompressed:
            parsed_cmap = _parse_cmap(decompressed)
            if obj_num is not None and parsed_cmap:
                cmaps_by_obj[obj_num] = parsed_cmap
            continue

        if b"Tj" in decompressed or b"TJ" in decompressed or b"BT" in decompressed:
            content_streams.append(decompressed)

    if not content_streams:
        return ""

    font_obj_to_cmap, font_name_to_obj = _extract_font_cmap_links([data, *extra_obj_blobs])
    font_cmaps: dict[str, dict[bytes, str]] = {}
    for fname, fobj in font_name_to_obj.items():
        cmap_obj = font_obj_to_cmap.get(fobj)
        if cmap_obj is not None and cmap_obj in cmaps_by_obj:
            font_cmaps[fname] = cmaps_by_obj[cmap_obj]

    fallback_cmap: dict[bytes, str] = {}
    for cmap in cmaps_by_obj.values():
        for k, v in cmap.items():
            fallback_cmap.setdefault(k, v)

    chunks = [
        _extract_text_from_content_stream(stm, font_cmaps, fallback_cmap or None)
        for stm in content_streams
    ]
    return _normalize_extracted_pdf_text("\n".join(c for c in chunks if c))


def _extract_pdf_with_pdftotext(data: bytes) -> str:
    """Camada 2: fallback local via Poppler `pdftotext` usando stdin/stdout sem gravar em disco."""
    pdftotext_bin = shutil.which("pdftotext")
    if not pdftotext_bin:
        return ""
    rc, out = _run_bounded_command(
        [pdftotext_bin, "-enc", "UTF-8", "-nopgbrk", "-", "-"],
        timeout=PDFTOTEXT_TIMEOUT_SECONDS,
        input_bytes=data,
    )
    if rc != 0 or not out:
        return ""
    return _normalize_extracted_pdf_text(out.decode("utf-8", errors="replace"))


def _detect_tesseract_lang(tesseract_bin: str) -> str:
    """Seleciona por+eng, por ou eng conforme idiomas instalados no Tesseract."""
    rc, out = _run_bounded_command(
        [tesseract_bin, "--list-langs"],
        timeout=TESSERACT_LANGS_TIMEOUT_SECONDS,
        max_output_bytes=32 * 1024,
    )
    if rc != 0 or not out:
        return "eng"
    lines = [line.strip().lower() for line in out.decode("utf-8", errors="ignore").splitlines() if line.strip()]
    langs = {line for line in lines[1:] if re.fullmatch(r"[a-z0-9_-]{2,20}", line)}
    if "por" in langs and "eng" in langs:
        return "por+eng"
    if "por" in langs:
        return "por"
    return "eng"


def _extract_pdf_with_ocr(data: bytes) -> str:
    """Camada 3: fallback OCR 100% offline via `pdftoppm` + `tesseract` em tmpdir 0o700."""
    pdftoppm_bin = shutil.which("pdftoppm")
    tesseract_bin = shutil.which("tesseract")
    if not pdftoppm_bin or not tesseract_bin:
        return ""

    deadline = time.monotonic() + OCR_TOTAL_BUDGET_SECONDS
    lang = _detect_tesseract_lang(tesseract_bin)

    tmpdir = tempfile.mkdtemp(prefix="karreira-ocr-")
    try:
        os.chmod(tmpdir, 0o700)
        input_pdf = os.path.join(tmpdir, "input.pdf")
        fd = os.open(input_pdf, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            fh = os.fdopen(fd, "wb")
        except BaseException:
            os.close(fd)
            raise
        with fh:
            fh.write(data)

        prefix = os.path.join(tmpdir, "page")
        ppm_timeout = min(PDFTOPPM_TIMEOUT_SECONDS, deadline - time.monotonic())
        rc, _ = _run_bounded_command(
            [
                pdftoppm_bin,
                "-png",
                "-r",
                str(OCR_DPI),
                "-f",
                "1",
                "-l",
                str(MAX_OCR_PAGES),
                input_pdf,
                prefix,
            ],
            timeout=ppm_timeout,
            max_output_bytes=8192,
        )
        if rc != 0:
            return ""

        pngs = sorted(str(p) for p in Path(tmpdir).glob("page-*.png"))[:MAX_OCR_PAGES]
        if not pngs:
            return ""

        page_texts: list[str] = []
        chars_collected = 0
        for img_path in pngs:
            page_timeout = min(TESSERACT_PAGE_TIMEOUT_SECONDS, deadline - time.monotonic())
            if page_timeout <= 0 or chars_collected >= MAX_TEXT_CHARS:
                break
            rc_ocr, out_ocr = _run_bounded_command(
                [tesseract_bin, img_path, "stdout", "-l", lang, "--psm", "6"],
                timeout=page_timeout,
            )
            if rc_ocr == 0 and out_ocr:
                decoded = out_ocr.decode("utf-8", errors="replace").strip()
                if decoded:
                    page_texts.append(decoded)
                    chars_collected += len(decoded)
        return _normalize_extracted_pdf_text("\n\n".join(page_texts))
    except OSError:
        return ""
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def extract_pdf_text(data: bytes, *, allow_ocr: bool = True) -> str:
    """Extrai texto de PDF em cascata local: pdftotext (Poppler) → parser Python puro → OCR offline."""
    if not data or not data.startswith(b"%PDF-"):
        return ""

    best = _extract_pdf_with_pdftotext(data)
    if _has_useful_digital_text(best):
        return best

    # Fallback 100% Python puro quando pdftotext não está no PATH ou não extraiu texto suficiente.
    if _alpha_count(best) < MIN_PDF_ALPHA_CHARS:
        pure = extract_pdf_text_pure(data)
        if _has_useful_digital_text(pure):
            return pure
        if (_useful_word_count(pure), _alpha_count(pure)) > (_useful_word_count(best), _alpha_count(best)):
            best = pure

    if not allow_ocr:
        return best

    # Texto digital ausente ou muito curto (ex.: PDF escaneado com linha de rodapé): tenta OCR offline.
    ocr = _extract_pdf_with_ocr(data)
    if (_useful_word_count(ocr), _alpha_count(ocr)) > (_useful_word_count(best), _alpha_count(best)):
        best = ocr
    return best


_VALID_UFS = frozenset(uf.upper() for uf in _UF_NAMES)
_LOCAL_LANG_RE = re.compile(
    r"\b(ingles|english|espanhol|spanish)\s*(?:[:-]|\s+nivel)?\s*"
    r"(basico|basic|intermediario|intermediate|avancado|advanced|fluente|fluent|nativo|native|b2|c1|c2)\b"
)
_LANG_NAME_MAP = {
    "ingles": "Inglês",
    "english": "Inglês",
    "espanhol": "Espanhol",
    "spanish": "Espanhol",
}
_LANG_LEVEL_MAP = {
    "basico": "Básico",
    "basic": "Básico",
    "intermediario": "Intermediário",
    "intermediate": "Intermediário",
    "avancado": "Avançado",
    "advanced": "Avançado",
    "fluente": "Fluente",
    "fluent": "Fluente",
    "nativo": "Nativo",
    "native": "Nativo",
    "b2": "B2",
    "c1": "C1",
    "c2": "C2",
}
_LOCAL_CITY_RE = re.compile(
    r"([A-ZÀ-Ý][A-Za-zÀ-ÿ]+(?:[\s'-](?:da|de|do|das|dos|e|[A-ZÀ-Ý][A-Za-zÀ-ÿ]+)){0,4})\s*[-–,/]\s*([A-Z]{2})\b"
)
_NON_CITY_WORDS = frozenset(
    {
        "java",
        "git",
        "node",
        "react",
        "python",
        "devops",
        "backend",
        "frontend",
        "fullstack",
        "mobile",
        "dados",
        "cloud",
        "windows",
        "linux",
        "docker",
        "api",
        "rest",
        "sql",
        "design",
        "ux",
        "ui",
        "qa",
        "scrum",
        "agile",
        "senior",
        "pleno",
        "junior",
        "estagio",
        "desenvolvedor",
        "desenvolvedora",
        "engenheiro",
        "engenheira",
        "analista",
        "sistemas",
        "tecnologia",
        "empresa",
        "projeto",
        "curso",
        "faculdade",
        "universidade",
        "brasil",
        "brazil",
        "remoto",
        "remote",
    }
)


def _extract_local_languages(norm: str) -> dict[str, str]:
    languages: dict[str, str] = {}
    for lang_key, level_key in _LOCAL_LANG_RE.findall(norm):
        lang = _LANG_NAME_MAP.get(lang_key)
        level = _LANG_LEVEL_MAP.get(level_key)
        if lang and level and lang not in languages:
            languages[lang] = level
    return languages


_NON_NAME_WORDS = _NON_CITY_WORDS | frozenset(
    {
        "curriculo",
        "curriculum",
        "vitae",
        "resume",
        "cv",
        "perfil",
        "objetivo",
        "resumo",
        "competencias",
        "habilidades",
        "experiencia",
        "formacao",
        "certificacoes",
        "idiomas",
        "projetos",
        "summary",
        "objective",
        "skills",
        "experience",
        "education",
        "languages",
        "trabalhei",
        "atuo",
        "busco",
        "desenvolvimento",
    }
)

_OBJECTIVE_HEADERS = frozenset(
    {
        "objetivo",
        "objetivo profissional",
        "cargo",
        "cargo desejado",
        "area de atuacao",
        "professional objective",
        "objective",
        "target role",
    }
)
_SUMMARY_HEADERS = frozenset(
    {
        "resumo",
        "resumo profissional",
        "sobre",
        "sobre mim",
        "perfil",
        "perfil profissional",
        "professional summary",
        "summary",
        "profile",
    }
)
_EXPERIENCE_HEADERS = frozenset(
    {
        "experiencia",
        "experiencia profissional",
        "experiencias",
        "experiencias profissionais",
        "historico profissional",
        "professional experience",
        "work experience",
        "experience",
    }
)
_EDUCATION_HEADERS = frozenset(
    {
        "formacao",
        "formacao academica",
        "educacao",
        "escolaridade",
        "academic background",
        "education",
    }
)
_CERTIFICATION_HEADERS = frozenset(
    {
        "certificacoes",
        "certificacoes e cursos",
        "cursos e certificacoes",
        "cursos",
        "certificados",
        "certifications",
        "certifications & courses",
        "certifications and courses",
        "courses",
        "licenses & certifications",
    }
)
_OTHER_SECTION_HEADERS = frozenset(
    {
        "competencias",
        "competencias tecnicas",
        "habilidades",
        "tecnologias",
        "conhecimentos",
        "technical skills",
        "skills",
        "idiomas",
        "languages",
        "projetos",
        "projects",
        "applied ai project",
        "diferenciais",
    }
)
_BULLET_PREFIX_RE = re.compile(r"^(?:[•▪●○◦‣▸►\uf0b7\uf0a7\uf076\uf0d8]\s*|[–—*-]\s+)")
_SEP_SPLIT_RE = re.compile(r"\s*(?:\||—|–|\s-\s)\s*")
_PERIOD_RE = re.compile(
    r"(?:\b(?:19|20)\d{2}\b|\b(?:0?[1-9]|1[0-2])/(?:19|20)\d{2}\b|"
    r"\b(?:presente|atual|atualmente|current|present)\b)",
    re.IGNORECASE,
)
_TRAILING_PAREN_RE = re.compile(r"^(.*?)\s*\(([^()]{2,40})\)\s*$")
_YEAR_RE = re.compile(r"\b(?:19|20)\d{2}\b")
_STATUS_RE = re.compile(
    r"\b(?:em\s+andamento|cursando|conclu[ií]d[oa]|completo|trancad[oa]|incompleto|"
    r"in\s+progress|ongoing|completed|expected)\b",
    re.IGNORECASE,
)
_NAME_CONNECTORS = frozenset({"da", "de", "do", "das", "dos", "e"})


def _extract_local_location(text: str) -> str:
    for raw_line in (text or "").splitlines():
        for seg in re.split(r"[|•·]", raw_line):
            line = " ".join(seg.split())
            if not line or len(line) > 80:
                continue
            for m in _LOCAL_CITY_RE.finditer(line):
                city = m.group(1).strip()
                uf = m.group(2).strip()
                if uf not in _VALID_UFS:
                    continue
                words = [normalize_text(w) for w in re.split(r"[\s'-]+", city) if w]
                if not words or any(w in _NON_CITY_WORDS for w in words):
                    continue
                return f"{city} - {uf}"
    return ""


def _extract_local_name(text: str) -> str:
    checked = 0
    for raw_line in (text or "").splitlines():
        line = " ".join(raw_line.split())
        if not line:
            continue
        checked += 1
        if checked > 6:
            break
        if len(line) < 5 or len(line) > 70:
            continue
        if any(ch in line for ch in "@|:/\\•*") or any(ch.isdigit() for ch in line):
            continue
        if "http" in line.lower() or "www." in line.lower():
            continue
        words = line.split()
        if not (2 <= len(words) <= 6):
            continue
        norm_words = [normalize_text(w) for w in words]
        if any(nw in _NON_NAME_WORDS for nw in norm_words):
            continue
        if not all(re.fullmatch(r"[A-Za-zÀ-ÿ'-]+", w) for w in words):
            continue
        cap_count = sum(1 for w, nw in zip(words, norm_words) if nw not in _NAME_CONNECTORS and w[0].isupper())
        if cap_count >= 2:
            return line
    return ""


def _split_local_sections(text: str) -> dict[str, list[str]]:
    """Separa linhas do currículo por cabeçalhos conhecidos (PT/EN, com ou sem acento)."""
    sections: dict[str, list[str]] = {
        "objetivo": [],
        "resumo": [],
        "experience": [],
        "education": [],
        "certifications": [],
    }
    section: str | None = None
    for raw_line in (text or "").splitlines():
        line = " ".join(raw_line.split())
        if not line:
            continue
        norm_hdr = normalize_text(line).rstrip(":")
        if norm_hdr in _OBJECTIVE_HEADERS:
            section = "objetivo"
            continue
        if norm_hdr in _SUMMARY_HEADERS:
            section = "resumo"
            continue
        if norm_hdr in _EXPERIENCE_HEADERS:
            section = "experience"
            continue
        if norm_hdr in _EDUCATION_HEADERS:
            section = "education"
            continue
        if norm_hdr in _CERTIFICATION_HEADERS:
            section = "certifications"
            continue
        if norm_hdr in _OTHER_SECTION_HEADERS:
            section = None
            continue
        if section is not None:
            sections[section].append(line)
    return sections


def _join_bullet_continuations(lines: list[str]) -> list[str]:
    """Agrupa bullets quebrados em múltiplas linhas sem grudar itens independentes sem bullet."""
    has_bullets = any(_BULLET_PREFIX_RE.match(ln) for ln in lines)
    if not has_bullets:
        return list(lines)
    items: list[str] = []
    for line in lines:
        if _BULLET_PREFIX_RE.match(line):
            cleaned = _BULLET_PREFIX_RE.sub("", line, count=1).strip()
            if cleaned:
                items.append(cleaned)
        elif items:
            prev = items[-1]
            # Se o item anterior já terminou em "." e a nova linha começa com maiúscula, é um item próprio.
            if prev.endswith(".") and line[:1].isupper():
                items.append(line)
            else:
                items[-1] = f"{prev} {line}".strip()
        else:
            items.append(line)
    return items


def _split_item_fields(line: str, *, split_dot: bool = False) -> list[str]:
    """Divide campos respeitando hierarquia de separadores (| > — > –/ - ), opcionalmente também ' · '."""
    if "|" in line:
        primary = [p.strip() for p in line.split("|") if p.strip()]
    elif "—" in line:
        primary = [p.strip() for p in line.split("—") if p.strip()]
    else:
        primary = [p.strip() for p in re.split(r"\s+(?:–|-)\s+", line) if p.strip()]
    if not split_dot:
        return primary
    out: list[str] = []
    for part in primary:
        if " · " in part:
            out.extend(sub.strip() for sub in part.split(" · ") if sub.strip())
        else:
            out.append(part)
    return out


def _extract_trailing_paren_period(text: str) -> tuple[str, str]:
    """Extrai '(2026)' / '(2021 - 2025)' do final de uma string preservando o prefixo."""
    m = _TRAILING_PAREN_RE.match(text.strip())
    if m and _PERIOD_RE.search(m.group(2)):
        return m.group(1).strip(), m.group(2).strip()
    return text.strip(), ""


def _is_standalone_period(line: str) -> bool:
    """True para linha curta de data/período (ex.: '2020 – 2023', '08/2024 - Presente', '2020')."""
    clean = line.strip().rstrip(".")
    if not clean or len(clean) > 40 or not _PERIOD_RE.search(clean):
        return False
    # Rejeita frases comuns que apenas citam um ano no meio.
    if len(clean.split()) > 6:
        return False
    return True


def _is_short_header_line(line: str) -> bool:
    """Linha candidata a cargo ou empresa em cabeçalho de 2–3 linhas separadas."""
    clean = line.strip()
    if not clean or len(clean) > 80 or _BULLET_PREFIX_RE.match(clean):
        return False
    if clean.endswith(".") or not clean[0].isupper():
        return False
    if _is_standalone_period(clean):
        return False
    return True


def _parse_experience_header(line: str, *, strict_period: bool = False) -> dict[str, Any] | None:
    """Reconhece cabeçalho de experiência exigindo período real quando dentro de bullet."""
    clean = line.strip()
    if not clean or len(clean) > 220:
        return None
    if strict_period and clean.endswith("."):
        return None
    parts = _split_item_fields(clean)
    if len(parts) < 2:
        return None
    has_pipe = "|" in clean
    # Se usou '–' ou '-' como separador e as duas últimas partes formam intervalo (ex.: '2025' e 'Presente'), une.
    if not has_pipe and "—" not in clean and len(parts) >= 4 and _PERIOD_RE.search(parts[-1]) and _PERIOD_RE.search(parts[-2]):
        parts = [*parts[:-2], f"{parts[-2]} – {parts[-1]}"]
    last_is_period = bool(_PERIOD_RE.search(parts[-1])) and len(parts[-1]) <= 40
    if strict_period:
        if not last_is_period:
            return None
    else:
        if not (last_is_period or (has_pipe and not clean.endswith("."))):
            return None
    if len(parts) >= 3:
        role = parts[0]
        if last_is_period:
            period = parts[-1]
            company = " — ".join(parts[1:-1])
        else:
            company = parts[1]
            period = " — ".join(parts[2:])
    else:
        role = parts[0]
        if last_is_period:
            company = ""
            period = parts[1]
        else:
            company = parts[1]
            period = ""
    return {"role": role, "company": company, "period": period, "highlights": []}


def _parse_experience_lines(lines: list[str]) -> list[dict[str, Any]]:
    """Extrai experiências juntando bullets quebrados e aceitando cabeçalhos em 1, 2 ou 3 linhas."""
    entries: list[dict[str, Any]] = []
    in_bullet = False
    i = 0
    n = len(lines)
    while i < n:
        line = lines[i]
        if _BULLET_PREFIX_RE.match(line):
            bullet_text = _BULLET_PREFIX_RE.sub("", line, count=1).strip()
            if bullet_text:
                if not entries:
                    entries.append({"role": "", "company": "", "period": "", "highlights": []})
                entries[-1]["highlights"].append(bullet_text)
                in_bullet = True
            i += 1
            continue

        header = _parse_experience_header(line, strict_period=in_bullet)
        if header is not None:
            entries.append(header)
            in_bullet = False
            i += 1
            continue

        # Lookahead: cabeçalho em 3 linhas separadas (Cargo / Empresa / Período)
        if (
            i + 2 < n
            and _is_short_header_line(line)
            and _is_short_header_line(lines[i + 1])
            and _is_standalone_period(lines[i + 2])
        ):
            entries.append(
                {
                    "role": line,
                    "company": lines[i + 1],
                    "period": lines[i + 2],
                    "highlights": [],
                }
            )
            in_bullet = False
            i += 3
            continue

        # Lookahead: cabeçalho em 2 linhas separadas (Cargo / Período)
        prev_ended = not (in_bullet and entries and entries[-1]["highlights"]) or entries[-1]["highlights"][-1].endswith((".", "!", "?", ";"))
        if i + 1 < n and prev_ended and _is_short_header_line(line) and _is_standalone_period(lines[i + 1]):
            entries.append(
                {
                    "role": line,
                    "company": "",
                    "period": lines[i + 1],
                    "highlights": [],
                }
            )
            in_bullet = False
            i += 2
            continue

        if in_bullet and entries and entries[-1]["highlights"]:
            entries[-1]["highlights"][-1] = f"{entries[-1]['highlights'][-1]} {line}".strip()
            i += 1
            continue

        if entries and not entries[-1]["highlights"] and not entries[-1]["period"] and _is_standalone_period(line):
            entries[-1]["period"] = line
            i += 1
            continue

        if not _is_standalone_period(line):
            entries.append({"role": line, "company": "", "period": "", "highlights": []})
            in_bullet = False
        i += 1
    return entries[:15]


def _parse_education_lines(lines: list[str]) -> list[dict[str, str]]:
    """Extrai formação acadêmica (Curso — Instituição — período/status) sem descartar texto bruto."""
    items = _join_bullet_continuations(lines)
    result: list[dict[str, str]] = []
    for raw in items[:20]:
        cleaned = raw.rstrip(".").strip()
        if not cleaned:
            continue
        parts = [p.strip().rstrip(".").strip() for p in _split_item_fields(cleaned, split_dot=True) if p.strip()]
        if len(parts) <= 1:
            course_txt, paren_period = _extract_trailing_paren_period(cleaned)
            result.append({"course": course_txt or cleaned, "institution": "", "period": paren_period, "status": ""})
            continue
        course = parts[0]
        institution = ""
        period = ""
        status = ""
        for part in parts[1:]:
            base_part, paren_period = _extract_trailing_paren_period(part)
            if paren_period and not period:
                period = paren_period
            if not base_part:
                continue
            if _STATUS_RE.search(base_part):
                if not status:
                    status = base_part
                year_m = _YEAR_RE.search(base_part)
                if year_m and not period:
                    period = year_m.group(0)
            elif _PERIOD_RE.search(base_part) and not period and len(base_part) <= 40:
                period = base_part
            elif not institution:
                institution = base_part
            elif not status:
                status = base_part
        result.append({"course": course, "institution": institution, "period": period, "status": status})
    return result


def _parse_certification_lines(lines: list[str]) -> list[dict[str, str]]:
    """Extrai certificações/cursos (Nome — Emissor — ano?), preservando status 'em andamento' quando houver."""
    items = _join_bullet_continuations(lines)
    result: list[dict[str, str]] = []
    for raw in items[:20]:
        cleaned = raw.rstrip(".").strip()
        if not cleaned:
            continue
        parts = [p.strip().rstrip(".").strip() for p in _split_item_fields(cleaned, split_dot=True) if p.strip()]
        if len(parts) <= 1:
            cert_txt, paren_year = _extract_trailing_paren_period(cleaned)
            result.append({"name": cert_txt or cleaned, "issuer": "", "year": paren_year[:20]})
            continue
        cert_name = parts[0]
        issuer = ""
        year = ""
        status = ""
        for part in parts[1:]:
            base_part, paren_period = _extract_trailing_paren_period(part)
            if paren_period and not year:
                year = paren_period[:20]
            if not base_part:
                continue
            status_m = _STATUS_RE.search(base_part)
            year_m = _YEAR_RE.search(base_part)
            if status_m:
                if not status:
                    status = status_m.group(0).strip()
                if year_m and not year:
                    year = year_m.group(0)
                continue
            if year_m and (issuer or len(base_part) <= 20):
                if not year:
                    year = year_m.group(0) if len(base_part) > 20 else base_part
                continue
            if not issuer:
                issuer = base_part
        entry: dict[str, str] = {"name": cert_name, "issuer": issuer, "year": year}
        if status:
            entry["status"] = status
        result.append(entry)
    return result


def _extract_local_sections(text: str) -> tuple[str, str]:
    """Extrai objetivo (target_role) e resumo (summary) por cabeçalhos comuns de currículo."""
    sections = _split_local_sections(text)
    obj_lines = sections["objetivo"]
    sum_lines = sections["resumo"]

    target_role = ""
    if obj_lines:
        first = re.split(r"[|•·]", obj_lines[0])[0].strip()
        target_role = first[:120]
    summary = " ".join(sum_lines).strip()
    return target_role, summary


def _extract_local_levels(target_role: str, summary: str) -> list[str]:
    for source in (target_role, summary):
        norm = normalize_text(source)
        if not norm:
            continue
        levels: list[str] = []
        if re.search(r"\b(?:junior|jr)\b", norm):
            levels.append("junior")
        if re.search(r"\bpleno\b", norm):
            levels.append("pleno")
        if re.search(r"\b(?:senior|sr)\b", norm):
            levels.append("senior")
        if re.search(r"\b(?:estagio|estagiario|estagiaria|intern)\b", norm):
            levels.append("estagio")
        if levels:
            return levels
    return []


def local_proposal(text: str) -> dict[str, Any]:
    """Proposta sem IA: tecnologias reconhecidas pelo catálogo das trilhas, dados básicos e trilhas sugeridas."""
    raw_text = text or ""
    norm = normalize_text(raw_text)
    skills: list[str] = []
    per_track: list[tuple[int, int, str]] = []  # (soma dos pesos, ordem, id)
    if norm:
        for order, (track_id, track) in enumerate(get_tracks().items()):
            hits = 0
            weight = 0
            has_core = False
            for skill in track.skills:
                if skill.pattern.search(norm):
                    hits += 1
                    weight += skill.weight
                    has_core = has_core or skill.weight >= CORE_SKILL_WEIGHT
                    if skill.label not in skills:
                        skills.append(skill.label)
            if hits >= MIN_SKILLS_PER_TRACK and has_core:
                per_track.append((weight, -order, track_id))
    per_track.sort(reverse=True)
    sections = _split_local_sections(raw_text)
    target_role = ""
    if sections["objetivo"]:
        target_role = re.split(r"[|•·]", sections["objetivo"][0])[0].strip()[:120]
    summary = " ".join(sections["resumo"]).strip()
    return clean_proposal(
        {
            "name": _extract_local_name(raw_text),
            "target_role": target_role,
            "location": _extract_local_location(raw_text),
            "summary": summary,
            "core_skills": _readable_skills(skills),
            "languages": _extract_local_languages(norm),
            "experience": _parse_experience_lines(sections["experience"]),
            "education": _parse_education_lines(sections["education"]),
            "certifications": _parse_certification_lines(sections["certifications"]),
            "tracks": [tid for _h, _o, tid in per_track[:MAX_SUGGESTED_TRACKS]],
            "target_levels": _extract_local_levels(target_role, summary),
        }
    )


def _readable_skills(labels: list[str]) -> list[str]:
    """Tira rótulos de agrupamento do catálogo ("Scripting (Bash / Python)") e compostos
    redundantes ("Node.js / TypeScript" quando "TypeScript" já está na lista)."""
    simple = {normalize_text(lbl) for lbl in labels if " / " not in lbl and "(" not in lbl}
    result: list[str] = []
    for lbl in labels:
        if "(" in lbl:
            continue
        if " / " in lbl and any(normalize_text(part) in simple for part in lbl.split(" / ")):
            continue
        result.append(lbl)
    return result


def _txt(value: Any, max_len: int) -> str:
    """Texto do modelo sem caracteres de controle (mantém quebra de linha e tab)."""
    return _CONTROL_RE.sub("", _clean_text(value, max_len * 2)).strip()[:max_len]


def _txt_list(items: Any, max_items: int, max_len: int) -> list[str]:
    return [s for s in (_txt(i, max_len) for i in _clean_str_list(items, max_items, max_len * 2)) if s]


def clean_proposal(raw: dict[str, Any]) -> dict[str, Any]:
    """Limpa a proposta com os limites do perfil; devolve sempre todas as PROPOSAL_KEYS e nada mais."""
    raw = raw if isinstance(raw, dict) else {}
    available = get_tracks()

    languages: dict[str, str] = {}
    if isinstance(raw.get("languages"), dict):
        for key, value in list(raw["languages"].items())[:20]:
            if not isinstance(key, str) or not isinstance(value, str):
                continue
            k, v = _txt(key, 60), _txt(value, 60)
            if k and v:
                languages[k] = v

    experience: list[dict[str, Any]] = []
    if isinstance(raw.get("experience"), list):
        for entry in raw["experience"]:
            if len(experience) >= 15:
                break
            if not isinstance(entry, dict):
                continue
            item = {
                "role": _txt(entry.get("role"), 150),
                "company": _txt(entry.get("company"), 150),
                "period": _txt(entry.get("period"), 100),
                "highlights": _txt_list(entry.get("highlights"), 15, 400),
            }
            if item["role"] or item["company"] or item["period"] or item["highlights"]:
                experience.append(item)

    education: list[dict[str, str]] = []
    if isinstance(raw.get("education"), list):
        for entry in raw["education"]:
            if len(education) >= 20:
                break
            if isinstance(entry, str):
                course = _txt(entry, 150)
                if course:
                    education.append({"course": course, "institution": "", "period": "", "status": ""})
            elif isinstance(entry, dict):
                item = {
                    "course": _txt(entry.get("course"), 150),
                    "institution": _txt(entry.get("institution"), 150),
                    "period": _txt(entry.get("period"), 80),
                    "status": _txt(entry.get("status"), 60),
                }
                if any(item.values()):
                    education.append(item)

    certifications: list[dict[str, str]] = []
    if isinstance(raw.get("certifications"), list):
        for entry in raw["certifications"]:
            if len(certifications) >= 20:
                break
            if isinstance(entry, str):
                cert_name = _txt(entry, 150)
                if cert_name:
                    certifications.append({"name": cert_name, "issuer": "", "year": ""})
            elif isinstance(entry, dict):
                item = {
                    "name": _txt(entry.get("name"), 150),
                    "issuer": _txt(entry.get("issuer"), 150),
                    "year": _txt(entry.get("year"), 20),
                }
                cert_status = _txt(entry.get("status"), 60)
                if cert_status:
                    item["status"] = cert_status
                if any(item.values()):
                    certifications.append(item)

    tracks = [t for t in dict.fromkeys(_txt_list(raw.get("tracks"), 20, 40)) if t in available]
    chosen_levels = {lvl.lower() for lvl in _txt_list(raw.get("target_levels"), 10, 20)}

    return {
        "name": _txt(raw.get("name"), 200),
        "target_role": _txt(raw.get("target_role"), 200),
        "location": _txt(raw.get("location"), 200),
        "summary": _txt(raw.get("summary"), MAX_SUMMARY_CHARS),
        "core_skills": list(dict.fromkeys(_txt_list(raw.get("core_skills"), 40, 200))),
        "differentials": list(dict.fromkeys(_txt_list(raw.get("differentials"), 40, 250))),
        "languages": languages,
        "experience": experience,
        "education": education,
        "certifications": certifications,
        "tracks": tracks[:MAX_SUGGESTED_TRACKS],
        "target_levels": [lvl for lvl in LEVELS if lvl in chosen_levels],
    }


def _merge_ai_with_local(ai_proposal: dict[str, Any], local: dict[str, Any]) -> dict[str, Any]:
    """Garante que a IA nunca piore o resultado local: completa listas vazias com o que o local extraiu."""
    merged = dict(ai_proposal)
    for key in ("experience", "education", "certifications", "core_skills"):
        if not merged.get(key) and local.get(key):
            merged[key] = local[key]
    return merged


LOCAL_ONLY_WARNING = (
    "Leitura local: extraí dados básicos, tecnologias, experiências, formação e certificações. "
    "Confira os campos antes de salvar."
)
IMPORT_GEMINI_BUDGET_SECONDS = 50.0
GEMINI_FALLBACK_WARNING = "O Gemini não respondeu agora; usei a leitura local do Word."
GEMINI_FALLBACK_PDF_WARNING = "O Gemini não respondeu agora; usei a leitura local do PDF."


AI_FALLBACK_WARNING = "O {label} não respondeu agora; usei a leitura local do {kind}."
QUOTA_FALLBACK_WARNING = "Cota do {label} esgotada; usamos a leitura local."


@dataclass
class ImportResult:
    proposal: dict[str, Any]
    source: Literal["ai", "local"]
    warnings: list[str] = field(default_factory=list)
    ai_provider: str = ""


def _default_client_factory(api_key: str, model: str) -> Any:
    from job_agent.gemini_client import GeminiClient

    # O navegador desiste em 90 s: o import inteiro (com modelos alternativos) cabe em 50 s,
    # para que o fallback local do Word chegue a tempo.
    client = GeminiClient(api_key=api_key, model=model, timeout=35, max_retries=0)
    client.max_total_seconds = IMPORT_GEMINI_BUDGET_SECONDS
    return client


def import_resume(
    filename: str,
    content_base64: str,
    use_ai: bool,
    settings: AppSettings,
    client_factory: Callable[[str, str], Any] = _default_client_factory,
    ai_state: Any = None,
) -> ImportResult:
    """Valida o arquivo e devolve uma proposta de perfil (nunca grava nada).

    ai_state (AIStateStore): respeita e registra o bloqueio de cota dos provedores de assinatura.
    """

    if len(content_base64 or "") > (MAX_FILE_BYTES * 4) // 3 + 8:
        raise ResumeImportError(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "O arquivo passa de 5 MB.")
    try:
        data = base64.b64decode(content_base64 or "", validate=True)
    except (binascii.Error, ValueError):
        raise ResumeImportError(HTTPStatus.BAD_REQUEST, "Arquivo corrompido no envio (base64 inválido).") from None
    if not data:
        raise ResumeImportError(HTTPStatus.BAD_REQUEST, "O arquivo está vazio.")

    kind = detect_kind(filename, data)
    track_ids = list(get_tracks())
    provider_id = resolve_provider_id(settings) if use_ai else None

    if provider_id is not None and provider_id != "gemini_api":
        return _import_with_cli_provider(kind, data, settings, track_ids, ai_state)

    has_key = provider_id == "gemini_api"
    if kind == "pdf":
        if has_key:
            client = client_factory(settings.gemini_api_key, settings.gemini_model)
            try:
                raw = client.extract_profile(pdf_bytes=data, track_ids=track_ids, levels=list(LEVELS))
                proposal = clean_proposal(raw)
                if not (proposal["experience"] and proposal["education"] and proposal["certifications"]):
                    # Pós-IA: nunca acionar OCR (até 45 s) para não estourar o orçamento da requisição.
                    local_text = extract_pdf_text(data, allow_ocr=False)
                    if _alpha_count(local_text) >= MIN_PDF_ALPHA_CHARS:
                        proposal = _merge_ai_with_local(proposal, local_proposal(local_text))
                return ImportResult(proposal, "ai", [], ai_provider="gemini_api")
            except (AIProviderError, OSError):
                text = extract_pdf_text(data)
                if sum(ch.isalpha() for ch in text) >= MIN_PDF_ALPHA_CHARS:
                    return ImportResult(local_proposal(text), "local", [GEMINI_FALLBACK_PDF_WARNING, LOCAL_ONLY_WARNING])
                raise ResumeImportError(
                    HTTPStatus.BAD_GATEWAY,
                    "O Gemini não conseguiu ler este PDF agora. Tente de novo ou envie em Word (.docx).",
                ) from None
        text = extract_pdf_text(data)
        if sum(ch.isalpha() for ch in text) >= MIN_PDF_ALPHA_CHARS:
            return ImportResult(local_proposal(text), "local", [LOCAL_ONLY_WARNING])
        raise ResumeImportError(
            HTTPStatus.BAD_REQUEST,
            "Não consegui ler o texto deste PDF sem IA (ele pode ser escaneado, protegido ou salvo como imagem). Configure a chave do Gemini em Ajustes ou envie em Word (.docx).",
        )

    text = extract_docx_text(data)
    if has_key:
        client = client_factory(settings.gemini_api_key, settings.gemini_model)
        try:
            raw = client.extract_profile(text=text, track_ids=track_ids, levels=list(LEVELS))
            proposal = _merge_ai_with_local(clean_proposal(raw), local_proposal(text))
            return ImportResult(proposal, "ai", [], ai_provider="gemini_api")
        except (AIProviderError, OSError):
            return ImportResult(local_proposal(text), "local", [GEMINI_FALLBACK_WARNING, LOCAL_ONLY_WARNING])
    return ImportResult(local_proposal(text), "local", [LOCAL_ONLY_WARNING])


def _import_with_cli_provider(
    kind: ResumeKind, data: bytes, settings: AppSettings, track_ids: list[str], ai_state: Any = None
) -> ImportResult:
    """Ferramentas de linha de comando recebem só TEXTO: o PDF é lido localmente antes."""
    provider = get_provider(settings)
    label = PROVIDER_LABELS.get(getattr(provider, "id", ""), "provedor de IA")
    kind_label = "PDF" if kind == "pdf" else "Word"
    text = extract_pdf_text(data) if kind == "pdf" else extract_docx_text(data)
    if kind == "pdf" and sum(ch.isalpha() for ch in text) < MIN_PDF_ALPHA_CHARS:
        raise ResumeImportError(
            HTTPStatus.BAD_REQUEST,
            "Não consegui ler o texto deste PDF (ele pode ser escaneado, protegido ou salvo como imagem), e a IA escolhida só recebe texto. "
            "Envie em Word (.docx).",
        )
    warning = AI_FALLBACK_WARNING.format(label=label, kind=kind_label)
    quota_warning = QUOTA_FALLBACK_WARNING.format(label=label)
    if provider is not None and ai_state is not None and ai_state.quota_blocked_until(provider.id):
        return ImportResult(local_proposal(text), "local", [quota_warning, LOCAL_ONLY_WARNING])
    if provider is not None:
        try:
            raw = provider.extract_profile(text=text, track_ids=track_ids, levels=list(LEVELS))
            proposal = _merge_ai_with_local(clean_proposal(raw), local_proposal(text))
            ai_warnings: list[str] = []
            fb_warn = getattr(provider, "model_fallback_warning", "")
            if fb_warn:
                ai_warnings.append(fb_warn)
            return ImportResult(proposal, "ai", ai_warnings, ai_provider=provider.id)
        except AIProviderError as exc:
            if exc.kind == "quota":
                if ai_state is not None:
                    ai_state.block_quota(provider.id)
                warning = quota_warning
            else:
                # Mesmo aviso da busca e do pacote: diz o motivo (não instalado, sem login, tempo...).
                warning = fallback_warning(exc, label, f"a leitura local do {kind_label}")
        except Exception:  # noqa: BLE001 - nunca deixa a importação quebrar por causa da IA
            pass
    return ImportResult(local_proposal(text), "local", [warning, LOCAL_ONLY_WARNING])
