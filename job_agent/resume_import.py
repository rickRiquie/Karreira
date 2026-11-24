"""Import de currículo: valida o arquivo, lê o Word localmente e monta uma proposta de perfil.

Nada aqui grava em disco nem registra o conteúdo do currículo: o arquivo vive só na memória
da requisição, e as mensagens de erro nunca repetem o conteúdo recebido.
"""

from __future__ import annotations

import io
import re
import xml.etree.ElementTree as ET
import zipfile
from http import HTTPStatus
from typing import Literal

MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_TEXT_CHARS = 30_000
MAX_DOCX_XML_BYTES = 5 * 1024 * 1024
MAX_COMPRESSION_RATIO = 100
# A taxa de compressão só importa quando o XML descompactado é grande (zip bomb).
RATIO_CHECK_MIN_BYTES = 1024 * 1024
MAX_FILENAME_CHARS = 200

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_DANGEROUS_XML = re.compile(rb"<!\s*(DOCTYPE|ENTITY)", re.IGNORECASE)

ResumeKind = Literal["pdf", "docx"]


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
    except zipfile.BadZipFile:
        raise _invalid_docx() from None
    if len(raw) > MAX_DOCX_XML_BYTES or _DANGEROUS_XML.search(raw):
        raise _invalid_docx()
    try:
        root = ET.fromstring(raw)
    except ET.ParseError:
        raise _invalid_docx() from None

    paragraphs: list[str] = []
    for p in root.iter(f"{_W}p"):
        parts: list[str] = []
        for el in p.iter():
            if el.tag == f"{_W}t":
                parts.append(el.text or "")
            elif el.tag == f"{_W}tab":
                parts.append("\t")
            elif el.tag in (f"{_W}br", f"{_W}cr"):
                parts.append("\n")
        paragraphs.append("".join(parts))

    text = "\n".join(paragraphs)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text[:MAX_TEXT_CHARS]
