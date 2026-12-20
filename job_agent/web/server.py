"""Servidor HTTP local (ThreadingHTTPServer) com API JSON e arquivos estáticos."""

from __future__ import annotations

import hmac
import ipaddress
import json
import mimetypes
import os
import re
import sys
import tempfile
import threading
import time
import traceback
from contextlib import contextmanager
from datetime import date
from http import HTTPStatus
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable, Iterator
from urllib.parse import parse_qs, urlparse, urlsplit

from job_agent.config import (
    ENV_PATH,
    PROFILE_PATH,
    empty_profile,
    is_valid_model_name,
    is_valid_optional_model_name,
    is_valid_secret_value,
    load_profile,
    load_settings,
    redact_secrets,
    save_env_updates,
    save_profile,
)
from job_agent.ai_providers import (
    CLI_PROVIDER_IDS,
    PLANNED_PROVIDER_IDS,
    PROVIDER_IDS,
    PROVIDER_LABELS,
    AIProviderError,
    active_provider_id,
    cached_unavailable_error,
    fallback_warning,
    get_provider,
    list_provider_statuses,
    provider_status,
    resolve_provider_id,
    state_store_for,
)
from job_agent.ai_providers.agy_cli import list_agy_models
from job_agent.config import AI_CLI_MAX_ANALYSES_RANGE, AI_PROVIDER_CHOICES, CLAUDE_MODEL_CHOICES
from job_agent.application_kit import (
    KitValidationError,
    apply_user_edits,
    build_local_kit,
    has_user_edits,
    kit_to_markdown,
    merge_ai_kit,
)
from job_agent.ats_analyzer import (
    MAX_ATS_PAYLOAD_BYTES,
    analyze_ats,
    build_job_cv_metadata,
    validate_cv_draft,
)
from job_agent.db import JobDatabase, normalize_url, utc_now_iso
from job_agent.docx_writer import (
    DOCX_MIME,
    base_cv_filename,
    build_base_cv,
    build_cv_docx,
    cv_filename,
    safe_slug,
)
from job_agent.exporter import export_csv, export_markdown
from job_agent.filters import normalize_text
from job_agent.gemini_client import GeminiAPIError, GeminiClient
from job_agent.models import VALID_SOURCES, VALID_STATUSES
from job_agent.pdf_writer import PDF_MIME, build_cv_pdf
from job_agent.pipeline import JobSearchPipeline
from job_agent.profile_prefs import apply_preference_defaults
from job_agent.resume_import import ResumeImportError, import_resume
from job_agent.red_flags import build_repost_index, clear_red_flags_cache, detect_red_flags
from job_agent.salary_estimator import build_radar_index, estimate_salary
from job_agent.scorer import owned_tag_keys
from job_agent.sources import SOURCE_REGISTRY
from job_agent.sources.base import JobSource
from job_agent.tracks import get_tracks

STATIC_DIR = Path(__file__).resolve().parent / "static"
MAX_BODY_BYTES = 1 * 1024 * 1024  # 1 MB
MAX_IMPORT_BODY_BYTES = 7 * 1024 * 1024
MAX_DRAIN_BYTES = 16 * 1024 * 1024  # corpo grande demais ainda é lido e descartado até aqui  # só a rota de import de currículo (arquivo de até 5 MB em base64)
SOCKET_TIMEOUT_SECONDS = 30  # mitiga Slowloris / conexões penduradas
MAX_CONCURRENT_CONNECTIONS = 32
MIN_ACCESS_TOKEN_LENGTH = 32
LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
WILDCARD_HOSTS = frozenset({"0.0.0.0", "::", ""})
AUTH_COOKIE_PREFIX = "karreira_auth"
AUTH_COOKIE_MAX_AGE = 12 * 60 * 60
AUTH_RATE_WINDOW_SECONDS = 60.0
AUTH_MAX_FAILURES = 15

CONTENT_SECURITY_POLICY = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline'; "
    "font-src 'self'; "
    "img-src 'self' data:; "
    "connect-src 'self'; "
    "frame-ancestors 'none'; "
    "base-uri 'self'; "
    "form-action 'self'"
)


class _UnsupportedMediaTypeError(ValueError):
    """Content-Type não corresponde a application/json."""


def _strict_int(value: Any) -> int | None:
    """Inteiro JSON de verdade (rejeita bool, float e texto)."""
    if isinstance(value, bool) or not isinstance(value, int):
        return None
    return value


def _collect_ai_settings_updates(body: dict[str, Any], updates: dict[str, str], current: Any) -> str:
    """Valida os campos de IA do PUT /api/settings (whitelist estrita). Devolve a mensagem de erro ou ""."""
    if "ai_provider" in body:
        choice = body["ai_provider"]
        if not isinstance(choice, str) or choice not in AI_PROVIDER_CHOICES:
            return "ai_provider inválido."
        if choice in PLANNED_PROVIDER_IDS:
            return f"O conector {PROVIDER_LABELS[choice]} ainda não está disponível."
        if choice == "gemini_api":
            # A chave enviada no mesmo corpo já foi validada acima e vale antes desta regra.
            pending_key = updates.get("GEMINI_API_KEY")
            has_key = bool(pending_key) if "GEMINI_API_KEY" in updates else bool(current.gemini_api_key)
            if not has_key:
                return "Configure a chave da Gemini API primeiro."
        updates["AI_PROVIDER"] = choice
    if "claude_model" in body:
        model = body["claude_model"]
        if not isinstance(model, str) or model not in CLAUDE_MODEL_CHOICES:
            return "claude_model deve ser haiku, sonnet ou opus."
        updates["CLAUDE_MODEL"] = model
    if "agy_model" in body:
        model = body["agy_model"]
        if not is_valid_optional_model_name(model):
            return "agy_model inválido."
        updates["AGY_MODEL"] = model
    if "codex_model" in body:
        model = body["codex_model"]
        if not is_valid_optional_model_name(model):
            return "codex_model inválido."
        updates["CODEX_MODEL"] = model
    if "ai_cli_max_analyses_per_run" in body:
        value = _strict_int(body["ai_cli_max_analyses_per_run"])
        low, high = AI_CLI_MAX_ANALYSES_RANGE
        if value is None or not (low <= value <= high):
            return f"ai_cli_max_analyses_per_run deve ser um número entre {low} e {high}."
        updates["AI_CLI_MAX_ANALYSES_PER_RUN"] = str(value)
    if "ai_cli_min_local_score" in body:
        value = _strict_int(body["ai_cli_min_local_score"])
        if value is None or not (0 <= value <= 100):
            return "ai_cli_min_local_score deve ser um número entre 0 e 100."
        updates["AI_CLI_MIN_LOCAL_SCORE"] = str(value)
    return ""


KIT_AI_MIN_INTERVAL_SECONDS = 30.0
# Provedor indisponível (sem chamada real): não conta no intervalo anti-abuso.
KIT_AI_UNCOUNTED_ERROR_KINDS = frozenset({"config", "not_installed", "not_logged_in"})
_MAX_SQLITE_INT = (1 << 63) - 1
_MAX_JOB_ID_DIGITS = len(str(_MAX_SQLITE_INT))
_KIT_ROUTE_RE = re.compile(r"^/api/jobs/([0-9]{1,12})/(kit|kit\.md|kit\.docx|kit\.pdf)$")
_ATS_ROUTE_RE = re.compile(r"^/api/jobs/([0-9]{1,12})/ats$")


def _parse_job_id(raw: str) -> int | None:
    """Valida ID numérico ASCII inteiro positivo dentro do limite signed 64-bit do SQLite."""
    # O teto de tamanho vem antes do int(): o Python recusa converter números com milhares de dígitos.
    if not raw or len(raw) > _MAX_JOB_ID_DIGITS or not raw.isascii() or not raw.isdigit():
        return None
    value = int(raw)
    if value <= 0 or value > _MAX_SQLITE_INT:
        return None
    return value


def _kit_route(path: str) -> tuple[int, str] | None:
    """('/api/jobs/12/kit' → (12, 'kit')); None se não for rota de pacote."""
    match = _KIT_ROUTE_RE.match(path)
    if not match:
        return None
    job_id = _parse_job_id(match.group(1))
    return (job_id, match.group(2)) if job_id is not None else None


def _ats_route(path: str) -> int | None:
    """('/api/jobs/12/ats' → 12); None se não for rota de avaliação ATS."""
    match = _ATS_ROUTE_RE.match(path)
    return _parse_job_id(match.group(1)) if match else None


def _write_private_bytes(target: Path, data: bytes) -> None:
    """Grava a cópia exportada em data/exports/ (pasta 0700, arquivo 0600, escrita atômica)."""
    target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(target.parent, 0o700)
    fd, tmp_name = tempfile.mkstemp(dir=target.parent, prefix=f".{target.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        os.chmod(tmp_name, 0o600)
        os.replace(tmp_name, target)
    except BaseException:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def _kit_ai_warning(exc: AIProviderError, label: str) -> str:
    return fallback_warning(exc, label, "o pacote local")


def _cached_unavailable_error(provider: Any, label: str) -> AIProviderError | None:
    return cached_unavailable_error(provider, label)


def _generate_kit(ctx: Any, job: dict[str, Any], mode: str) -> tuple[HTTPStatus, dict[str, Any]]:
    """Gera o pacote (local sempre; IA opcional). Falha da IA → 200 com o pacote local + aviso."""
    settings = load_settings(ctx.env_path)
    profile = load_profile(ctx.profile_path)
    salary_info = estimate_salary(job, radar=build_radar_index(ctx.db.list_salary_samples()))
    local = build_local_kit(job, profile, salary_info=salary_info)
    kit, source, provider_id, warnings, error_kind = local, "local", "", [], ""

    if mode == "ai":
        provider = get_provider(settings)
        if provider is None:
            warnings.append("Nenhum provedor de IA está configurado; usei o pacote local.")
            error_kind = "config"
        else:
            label = PROVIDER_LABELS.get(provider.id, provider.id)
            is_cli = provider.id in CLI_PROVIDER_IDS
            cached_unavailable = _cached_unavailable_error(provider, label) if is_cli else None
            if is_cli and ctx.ai_state.quota_blocked_until(provider.id):
                warnings.append(f"Cota do {label} esgotada; usei o pacote local. Tente de novo em ~1 h.")
                error_kind = "quota"
            elif cached_unavailable is not None:
                # O status em cache (60 s) já diz que a CLI não está instalada ou sem login: nem executa.
                warnings.append(_kit_ai_warning(cached_unavailable, label))
                error_kind = cached_unavailable.kind
            else:
                try:
                    raw = provider.generate_application_kit(job, profile, local)
                    kit, guard_warnings = merge_ai_kit(local, raw, profile, job)
                    fb_warn = getattr(provider, "model_fallback_warning", "")
                    if fb_warn:
                        warnings.append(fb_warn)
                    warnings.extend(guard_warnings)
                    source, provider_id = "ai", provider.id
                    kit.update({"source": "ai", "ai_provider": provider.id, "ai_label": label})
                except AIProviderError as exc:
                    if exc.kind == "busy":
                        return HTTPStatus.CONFLICT, {"error": str(exc), "ai_error_kind": "busy"}
                    if exc.kind == "quota" and is_cli:
                        ctx.ai_state.block_quota(provider.id)
                    warnings.append(_kit_ai_warning(exc, label))
                    error_kind = exc.kind
                except Exception as exc:  # noqa: BLE001 - IA nunca derruba o pacote local
                    warnings.append(f"Falha inesperada com o {label} ({type(exc).__name__}); usei o pacote local.")
                    error_kind = "unknown"

    kit["warnings"] = list(dict.fromkeys(warnings))
    ctx.db.save_kit(int(job["id"]), kit, source, provider_id)
    payload: dict[str, Any] = {"kit": kit, "warnings": kit["warnings"]}
    if error_kind:
        payload["ai_error_kind"] = error_kind
    return HTTPStatus.OK, payload


def _enrich_job(ctx: WebAppContext, job: dict[str, Any]) -> dict[str, Any]:
    """Anexa os campos calculados na leitura a uma única vaga (radar, histórico e perfil locais)."""
    return _enrich_jobs(ctx, [job])[0]


_AI_ERROR_HTTP: dict[str, HTTPStatus] = {
    "config": HTTPStatus.BAD_REQUEST,
    "not_installed": HTTPStatus.BAD_REQUEST,
    "not_logged_in": HTTPStatus.BAD_REQUEST,
    "quota": HTTPStatus.TOO_MANY_REQUESTS,
    "rate_limited": HTTPStatus.TOO_MANY_REQUESTS,
    "busy": HTTPStatus.TOO_MANY_REQUESTS,  # /analyze mantém 429 para o lock ocupado (contrato anterior)
}


def _ai_error_payload(exc: AIProviderError, *secrets: str) -> tuple[HTTPStatus, dict[str, Any]]:
    """HTTP 400 (config/instalação/login), 429 (cota/limite) ou 502 (resto), com o tipo do erro."""
    code = _AI_ERROR_HTTP.get(exc.kind, HTTPStatus.BAD_GATEWAY)
    return code, {
        "error": redact_secrets(str(exc), *secrets),
        "ai_error_kind": exc.kind,
        "provider": exc.provider or "",
    }


def _ai_health(settings: Any, store: Any) -> dict[str, Any]:
    """ai_active = provedor configurado e pronto (status da CLI em cache de 60 s)."""
    provider_id = resolve_provider_id(settings)
    if provider_id is None:
        return {"ai_provider": settings.ai_provider, "ai_active": False, "ai_label": ""}
    if provider_id in CLI_PROVIDER_IDS:
        status = provider_status(settings, provider_id, store=store)
        active = status.get("state") == "ready"
    else:
        active = True
    return {
        "ai_provider": settings.ai_provider,
        "ai_active": active,
        "ai_label": PROVIDER_LABELS.get(provider_id, "") if active else "",
    }


def _enrich_jobs(ctx: WebAppContext, jobs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Anexa `salary_info`, `red_flags` e `profile_tags`, carregando radar, histórico e perfil 1 vez."""
    if not jobs:
        return jobs
    radar = build_radar_index(ctx.db.list_salary_samples())
    repost_index = build_repost_index(ctx.db.list_job_identities())
    try:
        owned_tags = owned_tag_keys(load_profile(ctx.profile_path))
    except (OSError, ValueError):  # perfil ausente ou ilegível não pode derrubar a lista de vagas
        owned_tags = frozenset()
    today = date.today()
    enriched: list[dict[str, Any]] = []
    for job in jobs:
        salary_info = estimate_salary(job, radar=radar)
        red_flags = detect_red_flags(job, salary_info=salary_info, repost_index=repost_index, today=today)
        profile_tags = [tag for tag in job.get("tags") or [] if normalize_text(str(tag)) in owned_tags]
        enriched.append(
            {
                **job,
                "salary_info": salary_info,
                "red_flags": red_flags,
                "ai_red_flags": [],
                "profile_tags": profile_tags,
            }
        )
    return enriched


def _parse_reorder_payload(body: dict[str, Any]) -> tuple[int, str, list[int]]:
    """Valida e extrai (job_id, status, ordered_ids) do payload de POST /api/jobs/reorder."""
    job_id = body.get("job_id")
    if isinstance(job_id, bool) or not isinstance(job_id, int) or job_id <= 0:
        raise ValueError("'job_id' deve ser um inteiro positivo.")

    status = body.get("status")
    if not isinstance(status, str) or status not in VALID_STATUSES:
        raise ValueError(
            f"Status inválido '{status}'. Valores válidos: {', '.join(VALID_STATUSES)}"
        )

    ordered_ids = body.get("ordered_ids")
    if not isinstance(ordered_ids, list) or not ordered_ids:
        raise ValueError("'ordered_ids' deve ser uma lista não vazia de inteiros positivos.")
    if len(ordered_ids) > 1000:
        raise ValueError("'ordered_ids' excede o limite máximo de 1000 itens.")

    seen: set[int] = set()
    for item in ordered_ids:
        if isinstance(item, bool) or not isinstance(item, int) or item <= 0:
            raise ValueError("'ordered_ids' deve conter apenas inteiros positivos.")
        if item in seen:
            raise ValueError("'ordered_ids' não pode conter IDs duplicados.")
        seen.add(item)

    if job_id not in seen:
        raise ValueError("'ordered_ids' deve conter o 'job_id' informado.")

    return job_id, status, ordered_ids


class _PayloadTooLargeError(ValueError):
    """Corpo da requisição acima do limite da rota."""


def _extract_valid_host_and_port(host_header: str) -> tuple[str, int | None]:
    """Extrai (hostname, port) de Host/Origin rejeitando credenciais, barras e porta inválida."""
    raw = (host_header or "").strip()
    if not raw or any(ch in raw for ch in ("@", "/", "\\", " ", "\t", "\r", "\n")):
        return "", None
    try:
        parsed = urlsplit(f"http://{raw}")
        port = parsed.port
    except ValueError:
        return "", None
    if parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment:
        return "", None
    hostname = (parsed.hostname or "").lower()
    if not hostname:
        return "", None
    return hostname, port


def _extract_valid_hostname(host_header: str) -> str:
    """Extrai hostname de um header Host/Origin rejeitando credenciais embutidas ou barras."""
    hostname, _port = _extract_valid_host_and_port(host_header)
    return hostname


class _AuthRateLimiter:
    """Limita tentativas consecutivas inválidas de token por IP (anti-força-bruta)."""

    def __init__(
        self,
        max_failures: int = AUTH_MAX_FAILURES,
        window_seconds: float = AUTH_RATE_WINDOW_SECONDS,
    ) -> None:
        self._lock = threading.Lock()
        self._max_failures = max_failures
        self._window = window_seconds
        self._failures: dict[str, list[float]] = {}

    def is_limited(self, client_ip: str) -> bool:
        now = time.monotonic()
        cutoff = now - self._window
        with self._lock:
            recent = [ts for ts in self._failures.get(client_ip, []) if ts >= cutoff]
            if recent:
                self._failures[client_ip] = recent
            else:
                self._failures.pop(client_ip, None)
            return len(recent) >= self._max_failures

    def record_failure(self, client_ip: str) -> None:
        now = time.monotonic()
        cutoff = now - self._window
        with self._lock:
            recent = [ts for ts in self._failures.get(client_ip, []) if ts >= cutoff]
            recent.append(now)
            self._failures[client_ip] = recent

    def reset(self, client_ip: str) -> None:
        with self._lock:
            self._failures.pop(client_ip, None)


def _is_ip_literal(hostname: str) -> bool:
    try:
        ipaddress.ip_address(hostname)
    except ValueError:
        return False
    return True


def is_loopback_host(host: str) -> bool:
    """True para 127.0.0.1/localhost/::1 (e toda a faixa 127.0.0.0/8)."""
    clean = (host or "").strip().lower().strip("[]")
    if clean in LOOPBACK_HOSTS:
        return True
    try:
        return ipaddress.ip_address(clean).is_loopback
    except ValueError:
        return False


def _unauthorized_html() -> bytes:
    return (
        "<!DOCTYPE html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\">"
        "<title>Karreira — acesso restrito</title></head><body>"
        "<h1>Acesso restrito</h1>"
        "<p>Este painel está em modo remoto e exige o token de acesso. "
        "Abra o link completo (com <code>?token=...</code>) exibido no terminal "
        "onde o servidor foi iniciado.</p></body></html>"
    ).encode("utf-8")


class _ResetConflictError(RuntimeError):
    """Conflito de concorrência entre busca em andamento e limpeza de dados."""


class SearchManager:
    """Gerencia execuções assíncronas do pipeline em thread de background."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._running = False
        self._resetting = False
        self._started_at = ""
        self._last_result: dict[str, Any] | None = None
        self._last_error = ""
        self._cancel_event: threading.Event | None = None
        self._thread: threading.Thread | None = None

    def _status_unlocked(self) -> dict[str, Any]:
        return {
            "running": self._running,
            "cancelling": bool(
                self._running and self._cancel_event is not None and self._cancel_event.is_set()
            ),
            "started_at": self._started_at,
            "last_result": self._last_result,
            "last_error": self._last_error,
        }

    def status(self) -> dict[str, Any]:
        with self._lock:
            return self._status_unlocked()

    def cancel(self) -> dict[str, Any] | None:
        """Pede o fim da busca em andamento (idempotente). None quando não há busca rodando."""
        with self._lock:
            if not self._running or self._cancel_event is None:
                return None
            self._cancel_event.set()
            return self._status_unlocked()

    def wait_idle(self, timeout: float | None = None) -> bool:
        """Aguarda o worker atual terminar (uso em testes e desligamento)."""
        with self._lock:
            thread = self._thread
        if thread is None:
            return True
        thread.join(timeout)
        return not thread.is_alive()

    @contextmanager
    def begin_reset(self) -> Iterator[None]:
        """Reserva exclusividade para o reset; recusa se houver busca ativa ou outro reset."""
        with self._lock:
            if self._running:
                raise _ResetConflictError(
                    "Aguarde a busca atual terminar antes de apagar os dados."
                )
            if self._resetting:
                raise _ResetConflictError(
                    "Já existe uma limpeza de dados em andamento."
                )
            self._resetting = True
        try:
            yield
        except BaseException:
            with self._lock:
                self._resetting = False
            raise
        else:
            with self._lock:
                self._started_at = ""
                self._last_result = None
                self._last_error = ""
                self._resetting = False

    def start(
        self,
        ctx: "WebAppContext",
        selected_sources: list[str] | None = None,
        use_ai: bool = True,
    ) -> tuple[bool, dict[str, Any]]:
        with self._lock:
            if self._resetting:
                raise _ResetConflictError(
                    "Aguarde a limpeza de dados terminar antes de iniciar uma busca."
                )
            if self._running:
                if self._cancel_event is not None and self._cancel_event.is_set():
                    raise _ResetConflictError(
                        "A busca anterior ainda está sendo cancelada. Aguarde alguns segundos."
                    )
                return False, self._status_unlocked()
            cancel_event = threading.Event()
            self._cancel_event = cancel_event
            self._running = True
            self._started_at = utc_now_iso()
            self._last_error = ""

        def _worker() -> None:
            result: dict[str, Any] | None = None
            err_msg = ""
            settings = None
            try:
                settings = load_settings(ctx.env_path)
                profile = load_profile(ctx.profile_path)
                pipeline = JobSearchPipeline(
                    db=ctx.db,
                    settings=settings,
                    profile=profile,
                    sources=ctx.custom_sources,
                )
                result = pipeline.run(
                    selected_sources=selected_sources,
                    use_ai=use_ai,
                    cancel_event=cancel_event,
                )
            except Exception as exc:  # noqa: BLE001
                # Busca cancelada não é erro: a falha tardia de um worker interrompido é descartada.
                if not cancel_event.is_set():
                    err_msg = str(exc)
                    if settings is not None:
                        err_msg = redact_secrets(
                            err_msg, settings.gemini_api_key, settings.github_token
                        )
            finally:
                with self._lock:
                    if result is not None:
                        result.setdefault("cancelled", False)
                        self._last_result = result
                    elif cancel_event.is_set():
                        self._last_result = {
                            "status": "cancelled",
                            "cancelled": True,
                            "new_jobs": 0,
                            "ai_analyzed": 0,
                            "message": "Busca cancelada.",
                        }
                    if err_msg:
                        self._last_error = err_msg
                    self._running = False
                    self._thread = None

        thread = threading.Thread(target=_worker, daemon=True, name="job-search-worker")
        with self._lock:
            self._thread = thread
        thread.start()
        return True, self.status()


class WebAppContext:
    """Dependências compartilhadas entre as requisições HTTP."""

    def __init__(
        self,
        db: JobDatabase,
        profile_path: Path = PROFILE_PATH,
        env_path: Path = ENV_PATH,
        custom_sources: dict[str, JobSource] | None = None,
        access_token: str = "",
        allowed_hosts: set[str] | frozenset[str] | list[str] | None = None,
    ) -> None:
        self.db = db
        self.profile_path = Path(profile_path)
        self.env_path = Path(env_path)
        self.custom_sources = custom_sources
        self.search_manager = SearchManager()
        self.ai_state = state_store_for(Path(db.db_path).parent)
        self.exports_dir = Path(db.db_path).parent / "exports"
        self.kit_ai_lock = threading.Lock()
        self.kit_ai_last: dict[int, float] = {}  # anti-abuso: 1 geração com IA a cada 30 s por vaga
        token = (access_token or "").strip()
        if token and len(token) < MIN_ACCESS_TOKEN_LENGTH:
            raise ValueError(
                f"Token de acesso deve ter pelo menos {MIN_ACCESS_TOKEN_LENGTH} caracteres."
            )
        self.access_token = token
        self.allowed_hosts = frozenset(
            h.strip().lower().strip("[]") for h in (allowed_hosts or []) if h and h.strip()
        )
        self.auth_limiter = _AuthRateLimiter()


def create_handler(ctx: WebAppContext) -> type[BaseHTTPRequestHandler]:
    """Cria classe handler vinculada ao contexto da aplicação."""

    class JobAgentHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        timeout = SOCKET_TIMEOUT_SECONDS
        server_version = "Karreira"
        sys_version = ""

        def log_message(self, format: str, *args: Any) -> None:
            # Mantém saída do console limpa durante uso normal e testes
            return

        def _send_security_headers(self) -> None:
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header(
                "Permissions-Policy",
                "geolocation=(), microphone=(), camera=(), payment=(), usb=()",
            )
            self.send_header("Cross-Origin-Opener-Policy", "same-origin")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.send_header("X-Permitted-Cross-Domain-Policies", "none")
            self.send_header("Content-Security-Policy", CONTENT_SECURITY_POLICY)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "close")

        def _send_bytes(
            self,
            status: int,
            body: bytes,
            content_type: str,
            extra_headers: dict[str, str] | None = None,
        ) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self._send_security_headers()
            if extra_headers:
                for k, v in extra_headers.items():
                    self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def _send_json(self, status: int, payload: Any) -> None:
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self._send_bytes(status, raw, "application/json; charset=utf-8")

        def _bound_host(self) -> str:
            return str(self.server.server_address[0]).strip().lower()

        def _is_host_allowed(self, hostname: str) -> bool:
            """Allowlist anti-DNS-rebinding, nunca desligada.

            Aceita loopback, o host do bind, hosts liberados explicitamente e, quando o bind
            é curinga (0.0.0.0/::), IPs literais — DNS rebinding sempre exige um NOME de domínio.
            """
            hostname = (hostname or "").lower().strip("[]")
            if not hostname:
                return False
            if hostname in LOOPBACK_HOSTS or hostname in ctx.allowed_hosts:
                return True
            bound = self._bound_host()
            if bound in WILDCARD_HOSTS:
                return _is_ip_literal(hostname)
            return hostname == bound

        def _validate_host(self) -> bool:
            hostname = _extract_valid_hostname(self.headers.get("Host") or "")
            if not hostname:
                self._send_json(
                    HTTPStatus.FORBIDDEN,
                    {"error": "Acesso bloqueado: header Host ausente ou inválido."},
                )
                return False
            if not self._is_host_allowed(hostname):
                self._send_json(
                    HTTPStatus.FORBIDDEN,
                    {"error": "Acesso bloqueado: header Host não autorizado (anti-DNS Rebinding)."},
                )
                return False
            return True

        def _auth_cookie_name(self) -> str:
            return f"{AUTH_COOKIE_PREFIX}_{self.server.server_address[1]}"

        def _token_matches(self, provided: str) -> bool:
            token = ctx.access_token
            if not token or not provided:
                return False
            return hmac.compare_digest(provided.encode("utf-8"), token.encode("utf-8"))

        def _is_authenticated(self) -> bool:
            if not ctx.access_token:
                return True
            header_token = (self.headers.get("X-Karreira-Token") or "").strip()
            if header_token:
                return self._token_matches(header_token)
            cookie = SimpleCookie()
            try:
                cookie.load(self.headers.get("Cookie") or "")
            except CookieError:
                return False
            morsel = cookie.get(self._auth_cookie_name())
            return bool(morsel) and self._token_matches(morsel.value)

        def _send_unauthorized(self, is_api: bool) -> None:
            if is_api:
                self._send_json(
                    HTTPStatus.UNAUTHORIZED,
                    {"error": "Autenticação necessária: token de acesso ausente ou inválido."},
                )
            else:
                self._send_bytes(
                    HTTPStatus.UNAUTHORIZED, _unauthorized_html(), "text/html; charset=utf-8"
                )

        def _client_ip(self) -> str:
            return str(self.client_address[0] if self.client_address else "unknown")

        def _send_rate_limited(self, is_api: bool) -> None:
            if is_api:
                raw = json.dumps(
                    {
                        "error": "Muitas tentativas inválidas de autenticação. Aguarde antes de tentar novamente."
                    },
                    ensure_ascii=False,
                ).encode("utf-8")
                self._send_bytes(
                    HTTPStatus.TOO_MANY_REQUESTS,
                    raw,
                    "application/json; charset=utf-8",
                    {"Retry-After": str(int(AUTH_RATE_WINDOW_SECONDS))},
                )
            else:
                self._send_bytes(
                    HTTPStatus.TOO_MANY_REQUESTS,
                    b"Muitas tentativas invalidas de autenticacao. Aguarde antes de tentar novamente.",
                    "text/plain; charset=utf-8",
                    {"Retry-After": str(int(AUTH_RATE_WINDOW_SECONDS))},
                )

        def _require_auth(self, is_api: bool = True) -> bool:
            if not ctx.access_token:
                return True
            client_ip = self._client_ip()
            if ctx.auth_limiter.is_limited(client_ip):
                self._send_rate_limited(is_api)
                return False
            if self._is_authenticated():
                ctx.auth_limiter.reset(client_ip)
                return True
            ctx.auth_limiter.record_failure(client_ip)
            self._send_unauthorized(is_api)
            return False

        def _run_safely(self, handler: Callable[[], None]) -> None:
            """Evita conexões derrubadas sem resposta e não vaza stack trace ao cliente."""
            try:
                handler()
            except (BrokenPipeError, ConnectionResetError):
                return
            except Exception:  # noqa: BLE001
                tb = traceback.format_exc()
                secrets_to_hide: list[str] = []
                if ctx.access_token:
                    secrets_to_hide.append(ctx.access_token)
                try:
                    cur_settings = load_settings(ctx.env_path)
                    secrets_to_hide.extend((cur_settings.gemini_api_key, cur_settings.github_token))
                except Exception:  # noqa: BLE001
                    pass
                sys.stderr.write(redact_secrets(tb, *secrets_to_hide))
                sys.stderr.flush()
                try:
                    self._send_json(
                        HTTPStatus.INTERNAL_SERVER_ERROR,
                        {"error": "Erro interno do servidor. Veja o terminal para detalhes."},
                    )
                except Exception:  # noqa: BLE001
                    pass

        def _validate_mutation_request(self) -> bool:
            if not self._validate_host():
                return False
            if not self._require_auth(is_api=True):
                return False

            sec_fetch_site = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
            if sec_fetch_site and sec_fetch_site not in ("same-origin", "none"):
                self._send_json(
                    HTTPStatus.FORBIDDEN,
                    {"error": "Requisição bloqueada: origem cross-site detectada (Sec-Fetch-Site)."},
                )
                return False

            origin = (self.headers.get("Origin") or "").strip()
            if origin:
                if origin.lower() == "null":
                    self._send_json(
                        HTTPStatus.FORBIDDEN,
                        {"error": "Requisição bloqueada: Origin null não permitido."},
                    )
                    return False
                try:
                    origin_parsed = urlsplit(origin)
                    origin_port = origin_parsed.port
                except ValueError:
                    self._send_json(
                        HTTPStatus.FORBIDDEN,
                        {"error": "Requisição bloqueada: header Origin malformado."},
                    )
                    return False
                origin_scheme = origin_parsed.scheme.lower()
                origin_host = (origin_parsed.hostname or "").lower()
                effective_origin_port = (
                    origin_port
                    if origin_port is not None
                    else (443 if origin_scheme == "https" else 80 if origin_scheme == "http" else None)
                )
                req_host, req_port = _extract_valid_host_and_port(self.headers.get("Host") or "")
                effective_req_port = (
                    req_port
                    if req_port is not None
                    else (443 if origin_scheme == "https" else 80)
                )
                origin_allowed = (
                    self._is_host_allowed(origin_host)
                    and origin_host == req_host
                    and effective_origin_port == effective_req_port
                )
                if origin_scheme not in ("http", "https") or not origin_allowed:
                    self._send_json(
                        HTTPStatus.FORBIDDEN,
                        {"error": "Requisição bloqueada: Origin externo não autorizado (anti-CSRF)."},
                    )
                    return False

            if (self.headers.get("X-Karreira-Request") or "").strip() != "1":
                self._send_json(
                    HTTPStatus.FORBIDDEN,
                    {"error": "Requisição bloqueada: header anti-CSRF X-Karreira-Request ausente."},
                )
                return False
            return True

        def _read_json_body(self, max_bytes: int = MAX_BODY_BYTES) -> dict[str, Any]:
            if self.headers.get("Transfer-Encoding"):
                raise ValueError("Header Transfer-Encoding não suportado.")
            raw_len = self.headers.get("Content-Length", "0")
            try:
                content_len = int(raw_len)
            except ValueError as exc:
                raise ValueError("Header Content-Length inválido") from exc
            if content_len < 0:
                raise ValueError("Header Content-Length inválido")
            if content_len > max_bytes:
                self.close_connection = True
                # Lê e descarta o corpo (até um teto) para o cliente receber o 413 em vez de
                # uma conexão resetada; acima do teto, só fecha.
                if content_len <= MAX_DRAIN_BYTES:
                    remaining = content_len
                    while remaining > 0:
                        chunk = self.rfile.read(min(65536, remaining))
                        if not chunk:
                            break
                        remaining -= len(chunk)
                limit_label = (
                    f"{max_bytes // (1024 * 1024)} MB"
                    if max_bytes >= 1024 * 1024
                    else f"{max_bytes // 1024} KB"
                )
                raise _PayloadTooLargeError(
                    f"Corpo da requisição excede o limite permitido ({limit_label})"
                )
            if content_len == 0:
                return {}
            ctype = (self.headers.get("Content-Type") or "").split(";", 1)[0].strip().lower()
            if ctype != "application/json":
                raise _UnsupportedMediaTypeError("Content-Type deve ser application/json.")
            raw = self.rfile.read(content_len)
            try:
                parsed = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError, RecursionError) as exc:
                raise ValueError("JSON inválido no corpo da requisição") from exc
            if not isinstance(parsed, dict):
                raise ValueError("O corpo JSON deve ser um objeto")
            return parsed

        def _serve_static(self, rel_path: str) -> None:
            static_root = STATIC_DIR.resolve()
            try:
                target = (static_root / rel_path.lstrip("/")).resolve()
            except (ValueError, OSError):
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Arquivo não encontrado"})
                return
            if not target.is_relative_to(static_root) or not target.is_file():
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Arquivo não encontrado"})
                return
            ext = target.suffix.lower()
            explicit_types = {
                ".html": "text/html; charset=utf-8",
                ".js": "application/javascript; charset=utf-8",
                ".mjs": "application/javascript; charset=utf-8",
                ".css": "text/css; charset=utf-8",
                ".svg": "image/svg+xml",
                ".json": "application/json; charset=utf-8",
                ".png": "image/png",
                ".webp": "image/webp",
                ".ico": "image/x-icon",
                ".woff2": "font/woff2",
            }
            ctype = explicit_types.get(ext)
            if not ctype:
                mime, _ = mimetypes.guess_type(str(target))
                ctype = mime or "application/octet-stream"
                if ctype.startswith("text/") or ctype == "application/javascript":
                    ctype = f"{ctype}; charset=utf-8"
            self._send_bytes(HTTPStatus.OK, target.read_bytes(), ctype)

        def do_OPTIONS(self) -> None:  # noqa: N802
            self._run_safely(self._handle_options)

        def do_GET(self) -> None:  # noqa: N802
            self._run_safely(self._handle_get)

        def do_POST(self) -> None:  # noqa: N802
            self._run_safely(self._handle_post)

        def do_PATCH(self) -> None:  # noqa: N802
            self._run_safely(self._handle_patch)

        def do_PUT(self) -> None:  # noqa: N802
            self._run_safely(self._handle_put)

        def do_DELETE(self) -> None:  # noqa: N802
            self._run_safely(self._handle_delete)

        def _handle_kit_get(self, job_id: int, kind: str) -> None:
            job = ctx.db.get_job(job_id)
            if not job:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Vaga não encontrada"})
                return
            kit = ctx.db.get_kit(job_id)
            if kind == "kit":
                self._send_json(HTTPStatus.OK, {"kit": kit})
                return
            if kit is None:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Pacote não encontrado. Gere o pacote primeiro."})
                return
            if kind == "kit.md":
                filename = f"candidatura-{safe_slug(job.get('company'))}-{job_id}.md"
                self._send_bytes(
                    HTTPStatus.OK,
                    kit_to_markdown(kit, job).encode("utf-8"),
                    "text/markdown; charset=utf-8",
                    {"Content-Disposition": f'attachment; filename="{filename}"'},
                )
                return
            try:
                profile = load_profile(ctx.profile_path)
            except FileNotFoundError:
                self._send_json(
                    HTTPStatus.NOT_FOUND,
                    {"error": "Perfil não encontrado. Crie data/profile.json."},
                )
                return
            contact = profile.get("contact") if isinstance(profile.get("contact"), dict) else {}
            name = str(profile.get("name") or "")
            location = str(profile.get("location") or "")
            cv_data = kit.get("cv") or {}
            metadata = build_job_cv_metadata(job, cv_data, profile)
            is_pdf = kind == "kit.pdf"
            try:
                data = (
                    build_cv_pdf(cv_data, contact, name, location=location, metadata=metadata)
                    if is_pdf
                    else build_cv_docx(cv_data, contact, name, location=location, metadata=metadata)
                )
            except ValueError as exc:
                self._send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": str(exc)})
                return
            ext = "pdf" if is_pdf else "docx"
            mime = PDF_MIME if is_pdf else DOCX_MIME
            filename = cv_filename(job.get("company"), job_id, ext=ext)
            _write_private_bytes(ctx.exports_dir / filename, data)
            self._send_bytes(
                HTTPStatus.OK, data, mime, {"Content-Disposition": f'attachment; filename="{filename}"'}
            )

        def _handle_kit_post(self, job_id: int, body: dict[str, Any]) -> None:
            job = ctx.db.get_job(job_id)
            if not job:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Vaga não encontrada"})
                return
            mode = body.get("mode", "local")
            overwrite = body.get("overwrite_edits", False)
            if mode not in ("local", "ai") or not isinstance(overwrite, bool):
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Use 'mode' = 'local' ou 'ai' e 'overwrite_edits' true/false."},
                )
                return
            if not overwrite and has_user_edits(ctx.db.get_kit(job_id)):
                self._send_json(
                    HTTPStatus.CONFLICT,
                    {"error": "Este pacote tem edições suas. Confirme para gerar de novo e substituí-las.",
                     "has_edits": True},
                )
                return
            if mode == "ai":
                now = time.monotonic()
                with ctx.kit_ai_lock:
                    last = ctx.kit_ai_last.get(job_id)
                    if last is not None and now - last < KIT_AI_MIN_INTERVAL_SECONDS:
                        wait = int(KIT_AI_MIN_INTERVAL_SECONDS - (now - last)) + 1
                        self._send_json(
                            HTTPStatus.TOO_MANY_REQUESTS,
                            {"error": f"Aguarde {wait} s para gerar de novo com IA nesta vaga."},
                        )
                        return
                    ctx.kit_ai_last[job_id] = now
            code, payload = _generate_kit(ctx, job, mode)
            if mode == "ai" and payload.get("ai_error_kind") in KIT_AI_UNCOUNTED_ERROR_KINDS:
                # Provedor indisponível (sem provedor, CLI ausente ou sem login): nenhum modelo gerou resposta.
                # Com status em cache a CLI nem roda; sem cache ela roda só até falhar no login/instalação.
                # Em nenhum caso o pedido consome o intervalo de 30 s da vaga.
                with ctx.kit_ai_lock:
                    if ctx.kit_ai_last.get(job_id) == now:
                        if last is None:
                            ctx.kit_ai_last.pop(job_id, None)
                        else:
                            ctx.kit_ai_last[job_id] = last
            self._send_json(code, payload)

        def _handle_options(self) -> None:
            if not self._validate_host():
                return
            self._send_json(
                HTTPStatus.FORBIDDEN,
                {"error": "Requisições preflight CORS cross-origin não são permitidas."},
            )

        def _handle_get(self) -> None:
            if not self._validate_host():
                return
            parsed = urlparse(self.path)
            path = parsed.path
            qs = parse_qs(parsed.query)

            # Login do modo remoto: /?token=... grava cookie HttpOnly e remove o token da URL
            if ctx.access_token and path == "/" and "token" in qs:
                sec_fetch_site = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
                sec_fetch_mode = (self.headers.get("Sec-Fetch-Mode") or "").strip().lower()
                sec_fetch_dest = (self.headers.get("Sec-Fetch-Dest") or "").strip().lower()
                if sec_fetch_site and sec_fetch_site not in ("same-origin", "none"):
                    if sec_fetch_mode != "navigate" or sec_fetch_dest != "document":
                        self._send_json(
                            HTTPStatus.FORBIDDEN,
                            {"error": "Requisição bloqueada: origem cross-site detectada (Sec-Fetch-Site)."},
                        )
                        return
                client_ip = self._client_ip()
                if ctx.auth_limiter.is_limited(client_ip):
                    self._send_rate_limited(is_api=False)
                    return
                if not self._token_matches((qs.get("token", [""])[0] or "").strip()):
                    ctx.auth_limiter.record_failure(client_ip)
                    self._send_unauthorized(is_api=False)
                    return
                ctx.auth_limiter.reset(client_ip)
                cookie = (
                    f"{self._auth_cookie_name()}={ctx.access_token}; Path=/; HttpOnly; "
                    f"SameSite=Strict; Max-Age={AUTH_COOKIE_MAX_AGE}"
                )
                self._send_bytes(
                    HTTPStatus.SEE_OTHER,
                    b"",
                    "text/plain; charset=utf-8",
                    {"Location": "/", "Set-Cookie": cookie},
                )
                return

            if not self._require_auth(is_api=path.startswith("/api/")):
                return

            if path.startswith("/api/"):
                sec_fetch_site = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
                if sec_fetch_site and sec_fetch_site not in ("same-origin", "none"):
                    self._send_json(
                        HTTPStatus.FORBIDDEN,
                        {"error": "Requisição bloqueada: origem cross-site detectada (Sec-Fetch-Site)."},
                    )
                    return

            if path == "/":
                self._serve_static("index.html")
                return
            if path.startswith("/static/"):
                self._serve_static(path.removeprefix("/static/"))
                return

            if path == "/api/health":
                settings = load_settings(ctx.env_path)
                self._send_json(
                    HTTPStatus.OK,
                    {
                        "ok": True,
                        "gemini_configured": bool(settings.gemini_api_key),
                        "gemini_model": settings.gemini_model,
                        **_ai_health(settings, ctx.ai_state),
                    },
                )
                return

            if path == "/api/ai/providers":
                settings = load_settings(ctx.env_path)
                statuses = list_provider_statuses(settings, store=ctx.ai_state)
                self._send_json(
                    HTTPStatus.OK,
                    {"active": active_provider_id(settings, statuses), "providers": statuses},
                )
                return

            if path == "/api/ai/providers/agy_cli/models":
                if (self.headers.get("X-Karreira-Request") or "").strip() != "1":
                    self._send_json(
                        HTTPStatus.FORBIDDEN,
                        {"error": "Requisição bloqueada: header anti-CSRF X-Karreira-Request ausente."},
                    )
                    return
                self._send_json(HTTPStatus.OK, list_agy_models())
                return

            if path == "/api/jobs":
                status = (qs.get("status", [""])[0] or "").strip() or None
                modality = (qs.get("modality", [""])[0] or "").strip() or None
                source = (qs.get("source", [""])[0] or "").strip() or None
                if source and source not in VALID_SOURCES:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Fonte inválida"})
                    return
                track = (qs.get("track", [""])[0] or "").strip() or None
                if track and track not in get_tracks():
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Trilha inválida"})
                    return
                hide_flags = (qs.get("hide_flags", [""])[0] or "").strip() or None
                if hide_flags is not None and hide_flags != "strong":
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Filtro de alerta inválido"})
                    return
                query = (qs.get("q", qs.get("query", [""]))[0] or "").strip() or None
                sort = (qs.get("sort", ["score"])[0] or "score").strip()
                try:
                    min_score = int(qs.get("min_score", ["0"])[0] or 0)
                    limit = int(qs.get("limit", ["200"])[0] or 200)
                except ValueError:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Parâmetros numéricos inválidos"})
                    return
                try:
                    jobs = ctx.db.list_jobs(
                        status=status,
                        modality=modality,
                        source=source,
                        min_score=min_score,
                        query=query,
                        sort=sort,
                        limit=limit,
                        track=track,
                    )
                except ValueError as exc:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                    return
                enriched = _enrich_jobs(ctx, jobs)
                # Filtro roda depois do LIMIT do SQL: a lista pode vir com menos que `limit` itens
                # (limitação aceita na Fase A; o padrão é 200 e os sinais não ficam no banco).
                hidden = 0
                if hide_flags == "strong":
                    visible = [j for j in enriched if not j["red_flags"]["strong_count"]]
                    hidden, enriched = len(enriched) - len(visible), visible
                self._send_json(
                    HTTPStatus.OK,
                    {"jobs": enriched, "stats": ctx.db.get_stats(), "hidden_by_flags": hidden},
                )
                return

            kit_route = _kit_route(path)
            if kit_route:
                self._handle_kit_get(*kit_route)
                return

            ats_job_id = _ats_route(path)
            if ats_job_id is not None:
                job = ctx.db.get_job(ats_job_id)
                if not job:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "Vaga não encontrada"})
                    return
                try:
                    profile = load_profile(ctx.profile_path)
                except FileNotFoundError:
                    self._send_json(
                        HTTPStatus.NOT_FOUND,
                        {"error": "Perfil não encontrado. Crie data/profile.json."},
                    )
                    return
                kit = ctx.db.get_kit(ats_job_id)
                if kit and isinstance(kit.get("cv"), dict):
                    cv_data, cv_source = kit["cv"], "kit"
                else:
                    cv_data, cv_source = build_base_cv(profile), "profile"
                self._send_json(
                    HTTPStatus.OK,
                    {"ats": analyze_ats(job, cv_data, profile, cv_source=cv_source)},
                )
                return

            if path.startswith("/api/jobs/"):
                job_id = _parse_job_id(path.removeprefix("/api/jobs/").strip("/"))
                if job_id is None:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "ID de vaga inválido"})
                    return
                job = ctx.db.get_job(job_id)
                if not job:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "Vaga não encontrada"})
                    return
                self._send_json(HTTPStatus.OK, {"job": _enrich_job(ctx, job)})
                return

            if path == "/api/search/status":
                runs = ctx.db.list_search_runs(limit=1)
                self._send_json(
                    HTTPStatus.OK,
                    {
                        "search": ctx.search_manager.status(),
                        "last_run": runs[0] if runs else None,
                        "stats": ctx.db.get_stats(),
                    },
                )
                return

            if path == "/api/runs":
                self._send_json(HTTPStatus.OK, {"runs": ctx.db.list_search_runs(limit=30)})
                return

            if path in ("/api/profile/cv.docx", "/api/profile/cv.pdf"):
                try:
                    profile = load_profile(ctx.profile_path)
                except FileNotFoundError:
                    self._send_json(
                        HTTPStatus.NOT_FOUND,
                        {"error": "Perfil não encontrado. Crie data/profile.json."},
                    )
                    return
                name = str(profile.get("name") or "").strip()
                cv = build_base_cv(profile)
                has_content = bool(
                    name
                    and (
                        str(profile.get("target_role") or "").strip()
                        or str(profile.get("summary") or "").strip()
                        or cv["skills"]
                        or cv["experience"]
                    )
                )
                if not has_content:
                    self._send_json(
                        HTTPStatus.BAD_REQUEST,
                        {
                            "error": "Preencha pelo menos nome e cargo, resumo, competências ou experiência antes de exportar o currículo."
                        },
                    )
                    return
                contact = profile.get("contact") if isinstance(profile.get("contact"), dict) else {}
                location = str(profile.get("location") or "")
                is_pdf = path.endswith(".pdf")
                try:
                    data = (
                        build_cv_pdf(cv, contact, name, location=location)
                        if is_pdf
                        else build_cv_docx(cv, contact, name, location=location)
                    )
                except ValueError as exc:
                    self._send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": str(exc)})
                    return
                ext = "pdf" if is_pdf else "docx"
                mime = PDF_MIME if is_pdf else DOCX_MIME
                filename = base_cv_filename(name, ext=ext)
                _write_private_bytes(ctx.exports_dir / filename, data)
                self._send_bytes(
                    HTTPStatus.OK, data, mime, {"Content-Disposition": f'attachment; filename="{filename}"'}
                )
                return

            if path == "/api/profile":
                try:
                    profile = load_profile(ctx.profile_path)
                except FileNotFoundError:
                    self._send_json(
                        HTTPStatus.NOT_FOUND,
                        {"error": "Perfil não encontrado. Crie data/profile.json."},
                    )
                    return
                self._send_json(HTTPStatus.OK, {"profile": apply_preference_defaults(profile)})
                return

            if path == "/api/settings":
                settings = load_settings(ctx.env_path)
                self._send_json(HTTPStatus.OK, {"settings": settings.to_public_dict()})
                return

            if path == "/api/tracks":
                tracks = sorted(get_tracks().values(), key=lambda t: t.name.lower())
                self._send_json(
                    HTTPStatus.OK,
                    {"tracks": [{"id": t.id, "name": t.name, "description": t.description} for t in tracks]},
                )
                return

            if path == "/api/export":
                fmt = (qs.get("format", ["markdown"])[0] or "markdown").lower()
                status = (qs.get("status", [""])[0] or "").strip() or None
                try:
                    min_score = int(qs.get("min_score", ["0"])[0] or 0)
                except ValueError:
                    min_score = 0
                try:
                    jobs = ctx.db.list_jobs(status=status, min_score=min_score, sort="score", limit=500)
                except ValueError as exc:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                    return
                stats = ctx.db.get_stats()
                if fmt == "csv":
                    content = export_csv(jobs).encode("utf-8")
                    self._send_bytes(
                        HTTPStatus.OK,
                        content,
                        "text/csv; charset=utf-8",
                        {"Content-Disposition": 'attachment; filename="vagas.csv"'},
                    )
                else:
                    content = export_markdown(jobs, stats).encode("utf-8")
                    self._send_bytes(
                        HTTPStatus.OK,
                        content,
                        "text/markdown; charset=utf-8",
                        {"Content-Disposition": 'attachment; filename="vagas.md"'},
                    )
                return

            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Rota não encontrada"})

        def _handle_post(self) -> None:
            if not self._validate_mutation_request():
                return
            parsed = urlparse(self.path)
            path = parsed.path
            if path == "/api/profile/import":
                limit = MAX_IMPORT_BODY_BYTES
            elif _ats_route(path) is not None:
                limit = MAX_ATS_PAYLOAD_BYTES
            else:
                limit = MAX_BODY_BYTES

            try:
                body = self._read_json_body(limit)
            except _UnsupportedMediaTypeError as exc:
                self._send_json(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, {"error": str(exc)})
                return
            except _PayloadTooLargeError as exc:
                self._send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": str(exc)})
                return
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return

            if path == "/api/profile/import":
                filename = body.get("filename")
                content = body.get("content_base64")
                if not isinstance(filename, str) or not isinstance(content, str):
                    self._send_json(
                        HTTPStatus.BAD_REQUEST,
                        {"error": "Envie 'filename' e 'content_base64' como texto."},
                    )
                    return
                use_ai = body.get("use_ai", True)
                if not isinstance(use_ai, bool):
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "'use_ai' deve ser true ou false."})
                    return
                try:
                    result = import_resume(
                        filename,
                        content,
                        use_ai,
                        load_settings(ctx.env_path),
                        ai_state=ctx.ai_state,
                    )
                except ResumeImportError as exc:
                    self._send_json(exc.status, {"error": exc.message})
                    return
                self._send_json(
                    HTTPStatus.OK,
                    {
                        "proposal": result.proposal,
                        "source": result.source,
                        "ai_provider": result.ai_provider,
                        "warnings": result.warnings,
                    },
                )
                return

            if path == "/api/search":
                sources = body.get("sources")
                normalized_sources: list[str] | None = None
                if sources is not None:
                    if not isinstance(sources, list) or len(sources) > 20:
                        self._send_json(
                            HTTPStatus.BAD_REQUEST,
                            {"error": "'sources' deve ser uma lista com até 20 fontes"},
                        )
                        return
                    allowed_sources = set(ctx.custom_sources or SOURCE_REGISTRY)
                    deduped_sources: list[str] = []
                    for raw_src in sources:
                        src_name = str(raw_src or "").strip()[:40]
                        if src_name not in allowed_sources:
                            self._send_json(
                                HTTPStatus.BAD_REQUEST,
                                {"error": f"Fonte de busca desconhecida: {src_name}"},
                            )
                            return
                        if src_name not in deduped_sources:
                            deduped_sources.append(src_name)
                    if not deduped_sources:
                        self._send_json(
                            HTTPStatus.BAD_REQUEST,
                            {"error": "Informe ao menos uma fonte de busca válida."},
                        )
                        return
                    normalized_sources = deduped_sources
                use_ai = bool(body.get("use_ai", True))
                try:
                    started, status_data = ctx.search_manager.start(
                        ctx,
                        selected_sources=normalized_sources,
                        use_ai=use_ai,
                    )
                except _ResetConflictError as exc:
                    self._send_json(
                        HTTPStatus.CONFLICT,
                        {"error": str(exc), "search": ctx.search_manager.status()},
                    )
                    return
                if not started:
                    self._send_json(
                        HTTPStatus.CONFLICT,
                        {"error": "Já existe uma busca em andamento.", "search": status_data},
                    )
                    return
                self._send_json(HTTPStatus.ACCEPTED, {"started": True, "search": status_data})
                return

            if path == "/api/search/cancel":
                cancel_status = ctx.search_manager.cancel()
                if cancel_status is None:
                    self._send_json(
                        HTTPStatus.CONFLICT, {"error": "Nenhuma busca em andamento."}
                    )
                    return
                self._send_json(HTTPStatus.ACCEPTED, {"search": cancel_status})
                return

            if path == "/api/jobs/reorder":
                try:
                    job_id, status, ordered_ids = _parse_reorder_payload(body)
                    updated_job = ctx.db.reorder_jobs(job_id, status, ordered_ids)
                except ValueError as exc:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                    return
                if not updated_job:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "Vaga não encontrada"})
                    return
                self._send_json(
                    HTTPStatus.OK,
                    {"job": _enrich_job(ctx, updated_job), "stats": ctx.db.get_stats()},
                )
                return

            if path == "/api/jobs/prune":
                settings = load_settings(ctx.env_path)
                profile = load_profile(ctx.profile_path)
                pipeline = JobSearchPipeline(
                    db=ctx.db,
                    settings=settings,
                    profile=profile,
                    sources=ctx.custom_sources,
                )
                result = pipeline.prune_outdated_new_jobs()
                self._send_json(
                    HTTPStatus.OK,
                    {
                        **result,
                        "stats": ctx.db.get_stats(),
                    },
                )
                return

            if path == "/api/manual-job":
                raw_url = str(body.get("url") or "").strip()
                if raw_url and not normalize_url(raw_url):
                    self._send_json(
                        HTTPStatus.BAD_REQUEST,
                        {"error": "URL da vaga inválida. Use endereço http:// ou https://."},
                    )
                    return
                settings = load_settings(ctx.env_path)
                profile = load_profile(ctx.profile_path)
                pipeline = JobSearchPipeline(
                    db=ctx.db,
                    settings=settings,
                    profile=profile,
                    sources=ctx.custom_sources,
                )
                run_ai = bool(body.get("run_ai", True))
                try:
                    res = pipeline.add_manual_job(body, run_ai=run_ai)
                except ValueError as exc:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                    return
                self._send_json(
                    HTTPStatus.CREATED,
                    {
                        "job": _enrich_job(ctx, res["job"]),
                        "ai_error": res["ai_error"],
                        "stats": ctx.db.get_stats(),
                    },
                )
                return

            kit_route = _kit_route(path)
            if kit_route and kit_route[1] == "kit":
                self._handle_kit_post(kit_route[0], body)
                return

            ats_job_id = _ats_route(path)
            if ats_job_id is not None:
                unknown_keys = set(body) - {"cv"}
                if unknown_keys:
                    self._send_json(
                        HTTPStatus.BAD_REQUEST,
                        {"error": f"Campo(s) não permitido(s): {', '.join(sorted(unknown_keys))}."},
                    )
                    return
                job = ctx.db.get_job(ats_job_id)
                if not job:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "Vaga não encontrada"})
                    return
                try:
                    profile = load_profile(ctx.profile_path)
                except FileNotFoundError:
                    self._send_json(
                        HTTPStatus.NOT_FOUND,
                        {"error": "Perfil não encontrado. Crie data/profile.json."},
                    )
                    return
                if "cv" in body and body["cv"] is not None:
                    try:
                        cv_data = validate_cv_draft(body["cv"])
                    except ValueError as exc:
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                        return
                    cv_source = "kit"
                else:
                    kit = ctx.db.get_kit(ats_job_id)
                    if kit and isinstance(kit.get("cv"), dict):
                        cv_data, cv_source = kit["cv"], "kit"
                    else:
                        cv_data, cv_source = build_base_cv(profile), "profile"
                self._send_json(
                    HTTPStatus.OK,
                    {"ats": analyze_ats(job, cv_data, profile, cv_source=cv_source)},
                )
                return

            if path.startswith("/api/jobs/") and path.endswith("/analyze"):
                inner = path.removeprefix("/api/jobs/").removesuffix("/analyze").strip("/")
                job_id = _parse_job_id(inner)
                if job_id is None:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "ID de vaga inválido"})
                    return
                settings = load_settings(ctx.env_path)
                profile = load_profile(ctx.profile_path)
                pipeline = JobSearchPipeline(
                    db=ctx.db,
                    settings=settings,
                    profile=profile,
                    sources=ctx.custom_sources,
                )
                try:
                    job = pipeline.analyze_single_job(job_id)
                except KeyError as exc:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
                    return
                except AIProviderError as exc:
                    code, payload = _ai_error_payload(exc, settings.gemini_api_key)
                    self._send_json(code, payload)
                    return
                self._send_json(
                    HTTPStatus.OK,
                    {"job": _enrich_job(ctx, job), "stats": ctx.db.get_stats()},
                )
                return

            if path == "/api/ai/providers/test":
                provider_id = body.get("provider")
                if not isinstance(provider_id, str) or provider_id not in PROVIDER_IDS:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Provedor de IA inválido."})
                    return
                settings = load_settings(ctx.env_path)
                status = provider_status(settings, provider_id, deep=True, store=ctx.ai_state)
                self._send_json(HTTPStatus.OK, status)
                return

            if path == "/api/reset":
                if body.get("confirm") is not True:
                    self._send_json(
                        HTTPStatus.BAD_REQUEST,
                        {"error": 'Confirmação obrigatória: envie {"confirm": true} para apagar os dados.'},
                    )
                    return
                try:
                    with ctx.search_manager.begin_reset():
                        deleted = ctx.db.reset_all_data()
                        clear_red_flags_cache()
                        with ctx.kit_ai_lock:
                            ctx.kit_ai_last.clear()
                        clean_profile = save_profile(ctx.profile_path, empty_profile(), allow_empty=True)
                except _ResetConflictError as exc:
                    self._send_json(HTTPStatus.CONFLICT, {"error": str(exc)})
                    return
                self._send_json(
                    HTTPStatus.OK,
                    {
                        "ok": True,
                        "deleted": deleted,
                        "profile": clean_profile,
                    },
                )
                return

            if path == "/api/settings/test-gemini":
                settings = load_settings(ctx.env_path)
                candidate_key = str(body.get("gemini_api_key") or "").strip()
                if candidate_key and not is_valid_secret_value(candidate_key):
                    self._send_json(
                        HTTPStatus.BAD_REQUEST,
                        {"error": "GEMINI_API_KEY em formato inválido."},
                    )
                    return
                api_key = candidate_key or settings.gemini_api_key
                model = str(body.get("gemini_model") or "").strip() or settings.gemini_model
                if not api_key:
                    self._send_json(
                        HTTPStatus.BAD_REQUEST,
                        {"error": "Informe uma GEMINI_API_KEY antes de testar."},
                    )
                    return
                if not is_valid_model_name(model):
                    self._send_json(
                        HTTPStatus.BAD_REQUEST,
                        {"error": "Nome de modelo Gemini inválido."},
                    )
                    return
                client = GeminiClient(api_key=api_key, model=model, timeout=20, max_retries=1)
                try:
                    models = client.list_models()
                except GeminiAPIError as exc:
                    safe_err = redact_secrets(str(exc), api_key, settings.gemini_api_key)
                    self._send_json(HTTPStatus.BAD_GATEWAY, {"ok": False, "error": safe_err})
                    return
                self._send_json(
                    HTTPStatus.OK,
                    {
                        "ok": True,
                        "model": model,
                        "models": models[:50],
                    },
                )
                return

            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Rota não encontrada"})

        def _handle_patch(self) -> None:
            if not self._validate_mutation_request():
                return
            parsed = urlparse(self.path)
            path = parsed.path
            if not path.startswith("/api/jobs/"):
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Rota não encontrada"})
                return

            job_id = _parse_job_id(path.removeprefix("/api/jobs/").strip("/"))
            if job_id is None:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "ID de vaga inválido"})
                return

            try:
                body = self._read_json_body()
            except _UnsupportedMediaTypeError as exc:
                self._send_json(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, {"error": str(exc)})
                return
            except _PayloadTooLargeError as exc:
                self._send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": str(exc)})
                return
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return

            status = body.get("status") if "status" in body else None
            notes = body.get("notes") if "notes" in body else None
            try:
                updated = ctx.db.update_job_user_fields(
                    job_id, status=status, notes=notes
                )
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return

            if not updated:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Vaga não encontrada"})
                return
            self._send_json(
                HTTPStatus.OK,
                {"job": _enrich_job(ctx, updated), "stats": ctx.db.get_stats()},
            )

        def _handle_put(self) -> None:
            if not self._validate_mutation_request():
                return
            parsed = urlparse(self.path)
            path = parsed.path
            try:
                body = self._read_json_body()
            except _UnsupportedMediaTypeError as exc:
                self._send_json(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, {"error": str(exc)})
                return
            except _PayloadTooLargeError as exc:
                self._send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": str(exc)})
                return
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return

            kit_route = _kit_route(path)
            if kit_route and kit_route[1] == "kit":
                job_id = kit_route[0]
                if not ctx.db.get_job(job_id):
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "Vaga não encontrada"})
                    return
                stored = ctx.db.get_kit(job_id)
                if stored is None:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "Pacote não encontrado. Gere o pacote primeiro."})
                    return
                try:
                    edited = apply_user_edits(stored, body.get("kit", body))
                    ctx.db.save_kit(job_id, edited, stored.get("source") or "local", stored.get("ai_provider") or "")
                except KitValidationError as exc:
                    code = HTTPStatus.REQUEST_ENTITY_TOO_LARGE if "256 KB" in str(exc) else HTTPStatus.BAD_REQUEST
                    self._send_json(code, {"error": str(exc)})
                    return
                except ValueError as exc:
                    self._send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": str(exc)})
                    return
                self._send_json(HTTPStatus.OK, {"kit": edited})
                return

            if path == "/api/profile":
                try:
                    saved_profile = save_profile(ctx.profile_path, body)
                except ValueError as exc:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                    return
                self._send_json(HTTPStatus.OK, {"profile": saved_profile})
                return

            if path == "/api/settings":
                updates: dict[str, str] = {}
                for field, env_key, label in (
                    ("gemini_api_key", "GEMINI_API_KEY", "GEMINI_API_KEY"),
                    ("github_token", "GITHUB_TOKEN", "GITHUB_TOKEN"),
                ):
                    raw_secret = body.get(field)
                    if isinstance(raw_secret, str) and raw_secret.strip():
                        if not is_valid_secret_value(raw_secret.strip()):
                            self._send_json(
                                HTTPStatus.BAD_REQUEST,
                                {
                                    "error": f"{label} em formato inválido (use apenas caracteres "
                                    "ASCII visíveis, sem espaços, 8 a 512 caracteres)."
                                },
                            )
                            return
                        updates[env_key] = raw_secret.strip()
                if body.get("clear_gemini_key"):
                    updates["GEMINI_API_KEY"] = ""

                if isinstance(body.get("gemini_model"), str) and body["gemini_model"].strip():
                    candidate_model = body["gemini_model"].strip()
                    if not is_valid_model_name(candidate_model):
                        self._send_json(
                            HTTPStatus.BAD_REQUEST,
                            {"error": "Nome de modelo Gemini inválido."},
                        )
                        return
                    updates["GEMINI_MODEL"] = candidate_model

                if body.get("clear_github_token"):
                    updates["GITHUB_TOKEN"] = ""

                if "max_ai_analyses_per_run" in body:
                    try:
                        val = int(body["max_ai_analyses_per_run"])
                        if not (1 <= val <= 50):
                            raise ValueError("fora do intervalo")
                        updates["MAX_AI_ANALYSES_PER_RUN"] = str(val)
                    except (TypeError, ValueError):
                        self._send_json(
                            HTTPStatus.BAD_REQUEST,
                            {"error": "max_ai_analyses_per_run deve ser um número entre 1 e 50."},
                        )
                        return

                ai_error = _collect_ai_settings_updates(body, updates, load_settings(ctx.env_path))
                if ai_error:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": ai_error})
                    return

                if updates:
                    try:
                        save_env_updates(ctx.env_path, updates)
                    except ValueError as exc:
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                        return

                settings = load_settings(ctx.env_path)
                self._send_json(HTTPStatus.OK, {"settings": settings.to_public_dict()})
                return

            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Rota não encontrada"})

        def _handle_delete(self) -> None:
            if not self._validate_mutation_request():
                return
            parsed = urlparse(self.path)
            path = parsed.path
            kit_route = _kit_route(path)
            if kit_route and kit_route[1] == "kit":
                if not ctx.db.get_job(kit_route[0]):
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "Vaga não encontrada"})
                    return
                ctx.db.delete_kit(kit_route[0])
                self._send_bytes(HTTPStatus.NO_CONTENT, b"", "text/plain; charset=utf-8")
                return
            if not path.startswith("/api/jobs/"):
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Rota não encontrada"})
                return

            job_id = _parse_job_id(path.removeprefix("/api/jobs/").strip("/"))
            if job_id is None:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "ID de vaga inválido"})
                return

            deleted = ctx.db.delete_job(job_id)
            if not deleted:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Vaga não encontrada"})
                return
            self._send_json(HTTPStatus.OK, {"deleted": True, "stats": ctx.db.get_stats()})

    return JobAgentHandler


class BoundedThreadingHTTPServer(ThreadingHTTPServer):
    """ThreadingHTTPServer com teto de conexões simultâneas (evita esgotar threads)."""

    daemon_threads = True

    def __init__(self, *args: Any, max_connections: int = MAX_CONCURRENT_CONNECTIONS, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._slots = threading.BoundedSemaphore(max_connections)

    def process_request(self, request: Any, client_address: Any) -> None:
        if not self._slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self._slots.release()
            raise

    def process_request_thread(self, request: Any, client_address: Any) -> None:
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._slots.release()


def create_server(
    host: str, port: int, ctx: WebAppContext
) -> ThreadingHTTPServer:
    """Instancia o servidor HTTP; fora de loopback exige token de acesso."""
    if not is_loopback_host(host) and not ctx.access_token:
        raise ValueError(
            "Bind fora de loopback exige token de acesso (WebAppContext.access_token)."
        )
    handler_cls = create_handler(ctx)
    return BoundedThreadingHTTPServer((host, port), handler_cls)
