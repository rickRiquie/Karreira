"""Provedores de IA do Karreira: Gemini API (chave) e ferramentas oficiais de linha de comando.

Imports dos adaptadores são feitos dentro das funções para evitar ciclo com gemini_client.
"""

from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any, Callable

from job_agent.ai_providers.base import (
    CLI_PROVIDER_IDS,
    PLANNED_PROVIDER_IDS,
    PROVIDER_IDS,
    PROVIDER_LABELS,
    VALID_AI_PROVIDER_SETTINGS,
    AIProvider,
    AIProviderError,
    fallback_warning,
    make_status,
)
from job_agent.ai_providers.state import AI_STATE_FILENAME, STATUS_CACHE, AIStateStore

__all__ = [
    "AIProvider",
    "AIProviderError",
    "AIStateStore",
    "CLI_PROVIDER_IDS",
    "PLANNED_PROVIDER_IDS",
    "PROVIDER_IDS",
    "PROVIDER_LABELS",
    "VALID_AI_PROVIDER_SETTINGS",
    "active_provider_id",
    "cached_unavailable_error",
    "fallback_warning",
    "get_provider",
    "list_provider_statuses",
    "provider_status",
    "resolve_provider_id",
    "state_store_for",
]


def state_store_for(data_dir: Path) -> AIStateStore:
    """Estado da IA fica junto do banco (data/ai_state.json)."""
    return AIStateStore(Path(data_dir) / AI_STATE_FILENAME)


def resolve_provider_id(settings: Any) -> str | None:
    """Provedor configurado que pode ser usado, sem rodar nada (None = modo local)."""
    configured = getattr(settings, "ai_provider", "local")
    if configured == "gemini_api":
        return "gemini_api" if getattr(settings, "gemini_api_key", "") else None
    if configured in CLI_PROVIDER_IDS:
        return configured
    return None  # "local" ou valores inválidos


def get_provider(settings: Any, *, batch: bool = False) -> Any | None:
    """Instancia o provedor configurado; None quando o modo é local."""
    provider_id = resolve_provider_id(settings)
    if provider_id == "gemini_api":
        from job_agent.ai_providers.gemini_api import GeminiAPIProvider

        return GeminiAPIProvider(settings.gemini_api_key, settings.gemini_model)
    if provider_id == "claude_cli":
        from job_agent.ai_providers.claude_cli import (
            BATCH_LOCK_TIMEOUT,
            INTERACTIVE_LOCK_TIMEOUT,
            ClaudeCLIProvider,
        )

        return ClaudeCLIProvider(
            getattr(settings, "claude_model", "haiku"),
            lock_timeout=BATCH_LOCK_TIMEOUT if batch else INTERACTIVE_LOCK_TIMEOUT,
        )
    if provider_id == "agy_cli":
        from job_agent.ai_providers.agy_cli import (
            BATCH_LOCK_TIMEOUT,
            INTERACTIVE_LOCK_TIMEOUT,
            AgyCLIProvider,
        )

        return AgyCLIProvider(
            getattr(settings, "agy_model", ""),
            lock_timeout=BATCH_LOCK_TIMEOUT if batch else INTERACTIVE_LOCK_TIMEOUT,
        )
    if provider_id == "codex_cli":
        from job_agent.ai_providers.codex_cli import (
            BATCH_LOCK_TIMEOUT,
            INTERACTIVE_LOCK_TIMEOUT,
            CodexCLIProvider,
        )

        return CodexCLIProvider(
            getattr(settings, "codex_model", ""),
            lock_timeout=BATCH_LOCK_TIMEOUT if batch else INTERACTIVE_LOCK_TIMEOUT,
        )
    return None


def provider_status(
    settings: Any,
    provider_id: str,
    *,
    deep: bool = False,
    use_cache: bool = True,
    store: AIStateStore | None = None,
    which: Callable[[str], str | None] = shutil.which,
) -> dict[str, Any]:
    """ProviderStatus de um provedor, com bloqueio de cota aplicado. Nunca lança exceção."""
    if provider_id not in PROVIDER_IDS:
        raise ValueError("Provedor de IA inválido.")

    if provider_id == "gemini_api":
        from job_agent.ai_providers.gemini_api import GeminiAPIProvider

        adapter: Any = GeminiAPIProvider(settings.gemini_api_key, settings.gemini_model)
        cache_key = ""  # status da chave é barato: sem cache
    elif provider_id == "claude_cli":
        from job_agent.ai_providers.claude_cli import ClaudeCLIProvider

        adapter = ClaudeCLIProvider(getattr(settings, "claude_model", "haiku"), which=which)
        cache_key = f"{provider_id}:{adapter.model}"
    elif provider_id == "agy_cli":
        from job_agent.ai_providers.agy_cli import AgyCLIProvider

        adapter = AgyCLIProvider(getattr(settings, "agy_model", ""), which=which)
        cache_key = f"{provider_id}:{adapter.model}"
    else:
        from job_agent.ai_providers.codex_cli import CodexCLIProvider

        adapter = CodexCLIProvider(getattr(settings, "codex_model", ""), which=which)
        cache_key = f"{provider_id}:{adapter.model}"

    status = STATUS_CACHE.get(cache_key) if (cache_key and use_cache and not deep) else None
    if status is None:
        try:
            status = adapter.status(deep=deep)
        except Exception as exc:  # noqa: BLE001 - o GET de status nunca pode quebrar
            status = make_status(
                provider_id, kind=adapter.kind, state="unknown", last_error=f"Falha ao verificar ({type(exc).__name__})."
            )
        if cache_key:
            STATUS_CACHE.put(cache_key, status)

    if store is not None and provider_id in CLI_PROVIDER_IDS:
        if deep and status.get("state") == "ready":
            store.clear_quota(provider_id)  # "Testar agora" deu certo: libera o bloqueio
        elif deep and status.get("test_error_kind") == "quota":
            store.block_quota(provider_id)
        blocked = store.quota_blocked_until(provider_id)
        status["quota_blocked_until"] = blocked
        if blocked and status.get("state") == "ready":
            status["state"] = "quota_exhausted"
    status.pop("test_error_kind", None)
    return status


def list_provider_statuses(
    settings: Any,
    *,
    store: AIStateStore | None = None,
    use_cache: bool = True,
    which: Callable[[str], str | None] = shutil.which,
) -> list[dict[str, Any]]:
    return [
        provider_status(settings, pid, use_cache=use_cache, store=store, which=which) for pid in PROVIDER_IDS
    ]


def active_provider_id(settings: Any, statuses: list[dict[str, Any]] | None = None) -> str:
    """Provedor que está valendo de fato: o configurado se estiver pronto, senão "local"."""
    configured = resolve_provider_id(settings)
    if configured is None:
        return "local"
    if statuses is None:
        return configured
    for status in statuses:
        if status.get("id") == configured:
            return configured if status.get("state") == "ready" else "local"
    return "local"


def cached_unavailable_error(provider: Any, label: str) -> AIProviderError | None:
    """Erro pronto quando o status em cache (60 s) já diz not_installed/not_logged_in: não roda a CLI."""
    status = STATUS_CACHE.get(f"{getattr(provider, 'id', '')}:{getattr(provider, 'model', '')}")
    state = (status or {}).get("state")
    if state == "not_installed":
        hint = str(status.get("install_hint") or "").strip().rstrip(".")
        message = f"O {label} não está instalado neste computador." + (f" {hint}." if hint else "")
    elif state == "not_logged_in":
        hint = str(status.get("login_hint") or "").strip()
        message = f"O {label} precisa entrar na conta." + (f" Rode `{hint}` no terminal." if hint else "")
    else:
        return None
    return AIProviderError(message, kind=state, provider=getattr(provider, "id", ""))
