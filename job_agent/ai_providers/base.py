"""Contrato comum dos provedores de IA: erro tipado, rótulos e formato de status."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal, Protocol, Sequence

from job_agent.models import JobAnalysis

ProviderId = Literal["gemini_api", "claude_cli", "agy_cli", "codex_cli"]

PROVIDER_IDS: tuple[str, ...] = ("gemini_api", "claude_cli", "agy_cli", "codex_cli")
CLI_PROVIDER_IDS: frozenset[str] = frozenset({"claude_cli", "agy_cli", "codex_cli"})
PLANNED_PROVIDER_IDS: frozenset[str] = frozenset()
VALID_AI_PROVIDER_SETTINGS: tuple[str, ...] = ("local", *PROVIDER_IDS)

PROVIDER_LABELS: dict[str, str] = {
    "gemini_api": "Gemini",
    "claude_cli": "Claude",
    "agy_cli": "Gemini (assinatura)",
    "codex_cli": "Codex",
}

ERROR_KINDS: frozenset[str] = frozenset(
    {
        "not_installed",
        "not_logged_in",
        "quota",
        "rate_limited",
        "timeout",
        "invalid_output",
        "output_too_large",
        "network",
        "config",
        "busy",  # outro processo de IA em andamento (lock global)
        "cancelled",  # busca cancelada pelo usuário (processo da CLI encerrado)
        "unknown",
    }
)
# timeout também para o lote: cada tentativa da CLI leva até 120 s e a busca ficaria minutos parada.
STOP_BATCH_KINDS: frozenset[str] = frozenset(
    {"not_installed", "not_logged_in", "quota", "config", "timeout", "cancelled"}
)

ProviderState = Literal[
    "ready", "not_installed", "not_logged_in", "needs_key", "quota_exhausted", "unavailable", "unknown"
]


class AIProviderError(RuntimeError):
    """Falha de um provedor de IA. Só este tipo pode escapar de um adaptador."""

    def __init__(
        self,
        message: str,
        kind: str = "unknown",
        provider: str = "",
        status_code: int | None = None,
    ) -> None:
        super().__init__(message)
        self.kind = kind if kind in ERROR_KINDS else "unknown"
        self.provider = provider
        self.status_code = status_code

    @property
    def stop_batch(self) -> bool:
        """True quando não adianta tentar as próximas vagas da mesma execução."""
        return self.kind in STOP_BATCH_KINDS


class AIProvider(Protocol):
    """Interface implementada por cada adaptador (Gemini API, Claude CLI, ...)."""

    id: str
    label: str
    kind: str  # "api" | "cli"
    analysis_source: str
    supports_pdf: bool

    def evaluate_job(self, job: dict[str, Any], profile: dict[str, Any]) -> JobAnalysis: ...

    def extract_profile(
        self,
        *,
        text: str | None = None,
        pdf_bytes: bytes | None = None,
        track_ids: Sequence[str],
        levels: Sequence[str],
    ) -> dict[str, Any]: ...

    def generate_application_kit(
        self, job: dict[str, Any], profile: dict[str, Any], local_kit: dict[str, Any]
    ) -> dict[str, Any]:
        """Saída CRUA da IA para o pacote; quem valida é application_kit.merge_ai_kit."""
        ...

    def status(self, *, deep: bool = False) -> dict[str, Any]: ...


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def make_status(
    provider_id: str,
    *,
    kind: str,
    state: str,
    installed: bool = False,
    version: str = "",
    logged_in: bool = False,
    plan: str = "",
    last_error: str = "",
    notice: str = "",
    capabilities: Sequence[str] = (),
    install_hint: str = "",
    login_hint: str = "",
) -> dict[str, Any]:
    """Monta o ProviderStatus público (sem nenhum dado pessoal da conta)."""
    return {
        "id": provider_id,
        "label": PROVIDER_LABELS.get(provider_id, provider_id),
        "kind": kind,
        "state": state,
        "installed": installed,
        "version": version,
        "logged_in": logged_in,
        "plan": plan,
        "quota_blocked_until": None,
        "last_error": last_error,
        "notice": notice,
        "checked_at": utc_now_iso(),
        "capabilities": list(capabilities),
        "install_hint": install_hint,
        "login_hint": login_hint,
    }


def fallback_warning(exc: AIProviderError, label: str, local_noun: str) -> str:
    """Aviso amigável quando a IA falha e o Karreira segue no modo local, conforme o tipo do erro.

    local_noun: o que foi usado no lugar, ex.: "o pacote local", "a leitura local".
    """
    if exc.kind == "quota":
        return f"Cota do {label} esgotada; usei {local_noun}."
    if exc.kind == "timeout":
        return f"O {label} não respondeu a tempo; usei {local_noun}."
    from job_agent.ai_providers.sanitize import redact_provider_message

    detail = redact_provider_message(exc, max_len=300).rstrip()
    if not detail:
        return f"O {label} não respondeu agora; usei {local_noun}."
    if detail[-1] not in ".!?":
        detail += "."
    return f"{detail} Usei {local_noun}."
