"""Import de currículo: valida o arquivo, lê o Word localmente e monta uma proposta de perfil.

Nada aqui grava em disco nem registra o conteúdo do currículo: o arquivo vive só na memória
da requisição, e as mensagens de erro nunca repetem o conteúdo recebido.
"""

from __future__ import annotations

import base64
import binascii
import io
import re
import xml.etree.ElementTree as ET
import xml.parsers.expat as expat
import zipfile
import zlib
from http import HTTPStatus
from dataclasses import dataclass, field
from typing import Any, Callable, Literal

from job_agent.config import AppSettings, _clean_str_list, _clean_text
from job_agent.filters import normalize_text
from job_agent.models import LEVELS
from job_agent.tracks import get_tracks

MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_TEXT_CHARS = 30_000
MAX_DOCX_XML_BYTES = 5 * 1024 * 1024
MAX_COMPRESSION_RATIO = 100
# A taxa de compressão só importa quando o XML descompactado é grande (zip bomb).
RATIO_CHECK_MIN_BYTES = 1024 * 1024
MAX_FILENAME_CHARS = 200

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


def _collect_paragraphs(el: ET.Element, current: list[str] | None, out: list[str]) -> None:
    """Junta o texto de cada w:p. Parágrafos aninhados (caixas de texto) viram linhas próprias,
    e a cópia de compatibilidade (mc:Fallback) é ignorada para não duplicar o texto."""
    for child in el:
        tag = child.tag
        if tag == f"{_MC}Fallback":
            continue
        if tag == f"{_W}p":
            parts: list[str] = []
            _collect_paragraphs(child, parts, out)
            out.append("".join(parts))
        elif current is not None and tag == f"{_W}t":
            current.append(child.text or "")
        elif current is not None and tag == f"{_W}tab":
            current.append("\t")
        elif current is not None and tag in (f"{_W}br", f"{_W}cr"):
            current.append("\n")
        else:
            _collect_paragraphs(child, current, out)


def local_proposal(text: str) -> dict[str, Any]:
    """Proposta sem IA: tecnologias reconhecidas pelo catálogo das trilhas e trilhas sugeridas."""
    norm = normalize_text(text or "")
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
    return clean_proposal(
        {"core_skills": _readable_skills(skills), "tracks": [tid for _h, _o, tid in per_track[:MAX_SUGGESTED_TRACKS]]}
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
        "tracks": tracks[:MAX_SUGGESTED_TRACKS],
        "target_levels": [lvl for lvl in LEVELS if lvl in chosen_levels],
    }


LOCAL_ONLY_WARNING = (
    "Leitura local: vou reconhecer as tecnologias e sugerir trilhas. "
    "Nome, resumo e experiências você confere depois."
)
IMPORT_GEMINI_BUDGET_SECONDS = 50.0
GEMINI_FALLBACK_WARNING = "O Gemini não respondeu agora; usei a leitura local do Word."


@dataclass
class ImportResult:
    proposal: dict[str, Any]
    source: Literal["gemini", "local"]
    warnings: list[str] = field(default_factory=list)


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
) -> ImportResult:
    """Valida o arquivo e devolve uma proposta de perfil (nunca grava nada)."""
    from job_agent.gemini_client import GeminiAPIError

    if len(content_base64 or "") > (MAX_FILE_BYTES * 4) // 3 + 8:
        raise ResumeImportError(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "O arquivo passa de 5 MB.")
    try:
        data = base64.b64decode(content_base64 or "", validate=True)
    except (binascii.Error, ValueError):
        raise ResumeImportError(HTTPStatus.BAD_REQUEST, "Arquivo corrompido no envio (base64 inválido).") from None
    if not data:
        raise ResumeImportError(HTTPStatus.BAD_REQUEST, "O arquivo está vazio.")

    kind = detect_kind(filename, data)
    has_key = bool(settings.gemini_api_key)
    track_ids = list(get_tracks())

    if kind == "pdf":
        if not has_key:
            raise ResumeImportError(
                HTTPStatus.BAD_REQUEST,
                "Para ler PDF, configure a chave do Gemini em Ajustes ou envie o currículo em Word (.docx).",
            )
        client = client_factory(settings.gemini_api_key, settings.gemini_model)
        try:
            raw = client.extract_profile(pdf_bytes=data, track_ids=track_ids, levels=list(LEVELS))
        except (GeminiAPIError, OSError):
            raise ResumeImportError(
                HTTPStatus.BAD_GATEWAY,
                "O Gemini não conseguiu ler este PDF agora. Tente de novo ou envie em Word (.docx).",
            ) from None
        return ImportResult(clean_proposal(raw), "gemini", [])

    text = extract_docx_text(data)
    if use_ai and has_key:
        client = client_factory(settings.gemini_api_key, settings.gemini_model)
        try:
            raw = client.extract_profile(text=text, track_ids=track_ids, levels=list(LEVELS))
            return ImportResult(clean_proposal(raw), "gemini", [])
        except (GeminiAPIError, OSError):
            return ImportResult(local_proposal(text), "local", [GEMINI_FALLBACK_WARNING, LOCAL_ONLY_WARNING])
    return ImportResult(local_proposal(text), "local", [LOCAL_ONLY_WARNING])
