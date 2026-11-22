"""Primitivas de HTTP de saída seguro: anti-SSRF (inclusive via DNS) e redirects sem vazamento de credenciais."""

from __future__ import annotations

import http.client
import ipaddress
import urllib.request
from typing import Any
from urllib.parse import urlsplit

_BLOCKED_HOSTNAMES = frozenset({"localhost", "localhost.localdomain", "ip6-localhost"})

# Headers que carregam credenciais e nunca devem seguir um redirect para outro host
SENSITIVE_HEADERS = frozenset(
    {"authorization", "proxy-authorization", "cookie", "x-goog-api-key"}
)


class UnsafeDestinationError(ValueError):
    """Destino HTTP aponta para endereço local/privado ou esquema não permitido."""


def _is_public_ip(ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped is not None:
        ip_obj = ip_obj.ipv4_mapped
    return bool(ip_obj.is_global) and not ip_obj.is_multicast


def validate_external_http_url(url: str) -> None:
    """Valida URL externa para mitigar SSRF (bloqueia esquemas não-HTTP, localhost e IPs não públicos)."""
    raw = (url or "").strip()
    parsed = urlsplit(raw)
    if parsed.scheme.lower() not in ("http", "https"):
        raise UnsafeDestinationError(f"Esquema de URL não permitido: {parsed.scheme or 'vazio'}")
    if parsed.username or parsed.password:
        raise UnsafeDestinationError("URL com credenciais embutidas não é permitida.")
    hostname = (parsed.hostname or "").strip().lower().rstrip(".")
    if not hostname:
        raise UnsafeDestinationError("URL sem hostname válido.")
    if hostname in _BLOCKED_HOSTNAMES or hostname.endswith((".local", ".localhost", ".internal")):
        raise UnsafeDestinationError(f"Hostname local bloqueado: {hostname}")
    try:
        ip_obj = ipaddress.ip_address(hostname)
    except ValueError:
        ip_obj = None
    if ip_obj is not None and not _is_public_ip(ip_obj):
        raise UnsafeDestinationError(f"Endereço IP privado/local bloqueado: {hostname}")


def ensure_public_peer(sock: Any) -> None:
    """Confere o IP efetivamente conectado (cobre DNS que resolve para 127.0.0.1, 10.x, 169.254.x...)."""
    try:
        peer = sock.getpeername()
    except OSError as exc:
        raise UnsafeDestinationError(f"Não foi possível verificar o destino: {exc}") from exc
    host = str(peer[0]).split("%", 1)[0]
    try:
        ip_obj = ipaddress.ip_address(host)
    except ValueError as exc:
        raise UnsafeDestinationError(f"Endereço de destino inválido: {host}") from exc
    if not _is_public_ip(ip_obj):
        raise UnsafeDestinationError(f"Conexão bloqueada: destino resolve para IP não público ({host}).")


def _proxy_in_use() -> bool:
    # Com proxy configurado, o peer TCP é o próprio proxy (frequentemente IP privado);
    # nesse cenário a validação da URL continua valendo e o proxy faz a resolução.
    return bool(urllib.request.getproxies())


class _PeerCheckMixin(http.client.HTTPConnection):
    def connect(self) -> None:  # type: ignore[override]
        super().connect()
        if not _proxy_in_use():
            try:
                ensure_public_peer(self.sock)
            except UnsafeDestinationError:
                self.close()
                raise


class GuardedHTTPConnection(_PeerCheckMixin):
    """HTTPConnection que recusa conexões a IPs não públicos."""


class GuardedHTTPSConnection(http.client.HTTPSConnection, _PeerCheckMixin):
    """HTTPSConnection que valida o IP antes do handshake TLS."""


class GuardedHTTPHandler(urllib.request.HTTPHandler):
    def http_open(self, req: urllib.request.Request) -> Any:
        return self.do_open(GuardedHTTPConnection, req)


class GuardedHTTPSHandler(urllib.request.HTTPSHandler):
    def https_open(self, req: urllib.request.Request) -> Any:
        return self.do_open(GuardedHTTPSConnection, req, context=self._context)


class SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Valida o destino de cada redirect e remove credenciais quando o host/esquema muda."""

    max_redirections = 5

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[override]
        validate_external_http_url(newurl)
        new_req = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new_req is None:
            return None
        old = urlsplit(req.full_url)
        new = urlsplit(newurl)
        same_origin = (
            old.scheme.lower() == new.scheme.lower()
            and (old.hostname or "").lower() == (new.hostname or "").lower()
            and old.port == new.port
        )
        if not same_origin:
            for name in list(new_req.headers):
                if name.lower() in SENSITIVE_HEADERS:
                    del new_req.headers[name]
        return new_req


def build_safe_opener() -> urllib.request.OpenerDirector:
    """Opener com verificação de IP de destino e redirects seguros."""
    return urllib.request.build_opener(
        GuardedHTTPHandler(), GuardedHTTPSHandler(), SafeRedirectHandler()
    )


def add_headers_safely(req: urllib.request.Request, headers: dict[str, str]) -> None:
    """Adiciona headers; os sensíveis entram como 'unredirected' (nunca copiados em redirect)."""
    for key, value in headers.items():
        if key.lower() in SENSITIVE_HEADERS:
            req.add_unredirected_header(key, value)
        else:
            req.add_header(key, value)
