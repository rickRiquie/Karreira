"""Utilitários HTTP, limpeza de HTML e interface base para fontes de vagas."""

from __future__ import annotations

import html
import json
import re
import urllib.error
import urllib.request
from abc import ABC, abstractmethod
from html.parser import HTMLParser
from typing import Any

from job_agent.cancellation import is_cancelled
from job_agent.config import AppSettings
from job_agent.http_security import (
    SafeRedirectHandler as _SafeRedirectHandler,
    add_headers_safely,
    build_safe_opener,
    validate_external_http_url,
)
from job_agent.models import SourceResult

MAX_HTTP_RESPONSE_BYTES = 5 * 1024 * 1024  # 5 MB

__all__ = [
    "JobSource",
    "SourceCancelledError",
    "SourceFetchError",
    "_SafeRedirectHandler",
    "http_get_json",
    "http_get_text",
    "iter_tag_blocks",
    "strip_html",
    "validate_external_http_url",
]


class SourceFetchError(RuntimeError):
    """Erro ao consultar uma fonte externa de vagas."""


class SourceCancelledError(SourceFetchError):
    """Busca cancelada: nenhuma requisição nova é feita (a em andamento termina no timeout normal)."""


def _read_limited(resp: Any, max_bytes: int, source_label: str) -> bytes:
    try:
        raw = resp.read(max_bytes + 1)
    except TypeError:
        raw = resp.read()
    if len(raw) > max_bytes:
        raise SourceFetchError(
            f"Resposta HTTP de {source_label} excedeu o limite de {max_bytes} bytes."
        )
    return raw


class _TextExtractor(HTMLParser):
    _BLOCK_TAGS = frozenset(
        {"p", "br", "li", "div", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "section"}
    )

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._chunks: list[str] = []
        self._skip = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        if t in ("script", "style"):
            self._skip = True
        elif t in self._BLOCK_TAGS:
            self._chunks.append("\n")

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in ("script", "style"):
            self._skip = False
        elif t in self._BLOCK_TAGS:
            self._chunks.append("\n")

    def handle_data(self, data: str) -> None:
        if not self._skip and data:
            self._chunks.append(data)

    def get_text(self) -> str:
        raw = html.unescape("".join(self._chunks))
        lines = [" ".join(line.split()) for line in raw.splitlines()]
        return "\n".join(line for line in lines if line)


def strip_html(raw_html: str) -> str:
    """Converte HTML de descrição de vaga em texto limpo."""
    if not raw_html:
        return ""
    parser = _TextExtractor()
    parser.feed(raw_html)
    parser.close()
    return parser.get_text()


def iter_tag_blocks(
    raw_html: str,
    start_pattern: re.Pattern[str],
    close_tag: str,
    max_block_chars: int = 32768,
    max_blocks: int = 300,
) -> list[tuple[re.Match[str], str]]:
    """Extrai blocos delimitados por tag em tempo linear O(n), mitigando ReDoS."""
    if not raw_html:
        return []
    close_lower = close_tag.lower()
    lower_html = raw_html.lower()
    html_len = len(raw_html)
    blocks: list[tuple[re.Match[str], str]] = []
    pos = 0

    while pos < html_len and len(blocks) < max_blocks:
        match = start_pattern.search(raw_html, pos)
        if not match:
            break
        content_start = match.end()
        search_end = min(html_len, content_start + max_block_chars)
        close_idx = lower_html.find(close_lower, content_start, search_end)
        if close_idx == -1:
            if search_end >= html_len:
                break
            next_close = lower_html.find(close_lower, search_end)
            if next_close == -1:
                break
            pos = max(content_start, next_close - max_block_chars)
            continue
        blocks.append((match, raw_html[content_start:close_idx]))
        pos = close_idx + len(close_lower)

    return blocks


def http_get_text(
    url: str,
    headers: dict[str, str] | None = None,
    timeout: int = 20,
    max_bytes: int = MAX_HTTP_RESPONSE_BYTES,
) -> str:
    """Realiza GET HTTP seguro com validação anti-SSRF e teto máximo de leitura."""
    if is_cancelled():
        raise SourceCancelledError("Busca cancelada.")
    try:
        validate_external_http_url(url)
    except ValueError as exc:
        raise SourceFetchError(str(exc)) from exc

    req_headers = {
        "User-Agent": "Karreira/1.0 (+https://github.com/rickRiquie/Karreira)",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    }
    if headers:
        req_headers.update(headers)

    req = urllib.request.Request(url, method="GET")
    add_headers_safely(req, req_headers)
    opener = build_safe_opener()
    try:
        with opener.open(req, timeout=timeout) as resp:
            raw_bytes = _read_limited(resp, max_bytes, url)
            return raw_bytes.decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        raise SourceFetchError(f"HTTP {exc.code} ao consultar {url}") from exc
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        raise SourceFetchError(f"Erro de rede ao consultar {url}: {exc}") from exc


def http_get_json(
    url: str, headers: dict[str, str] | None = None, timeout: int = 20
) -> Any:
    """Realiza GET HTTP retornando JSON decodificado."""
    req_headers = {
        "User-Agent": "Karreira/1.0 (+https://github.com/rickRiquie/Karreira)",
        "Accept": "application/json",
    }
    if headers:
        req_headers.update(headers)

    body = http_get_text(url, headers=req_headers, timeout=timeout)
    try:
        return json.loads(body) if body else {}
    except json.JSONDecodeError as exc:
        raise SourceFetchError(f"Resposta JSON inválida de {url}: {exc}") from exc


class JobSource(ABC):
    """Classe base para coletores de vagas."""

    name: str = "base"

    @abstractmethod
    def fetch(
        self, queries: list[str], profile: dict[str, Any], settings: AppSettings
    ) -> SourceResult:
        """Coleta vagas brutas para as queries informadas."""
