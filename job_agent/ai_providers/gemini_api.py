"""Adaptador fino sobre o GeminiClient (chave do AI Studio); comportamento igual ao de antes."""

from __future__ import annotations

from typing import Any, Callable, Sequence

from job_agent.ai_providers.base import AIProviderError, make_status
from job_agent.models import JobAnalysis

PROVIDER_ID = "gemini_api"


def _default_client_factory(api_key: str, model: str) -> Any:
    from job_agent.gemini_client import GeminiClient

    return GeminiClient(api_key=api_key, model=model)


class GeminiAPIProvider:
    """Gemini API com a chave do usuário. Único provedor que lê PDF direto e faz busca web."""

    id = PROVIDER_ID
    label = "Gemini"
    kind = "api"
    analysis_source = "gemini"
    supports_pdf = True

    def __init__(
        self,
        api_key: str,
        model: str,
        client_factory: Callable[[str, str], Any] = _default_client_factory,
    ) -> None:
        self.api_key = (api_key or "").strip()
        self.model = model
        self._client_factory = client_factory

    def _client(self) -> Any:
        return self._client_factory(self.api_key, self.model)

    def _wrap(self, exc: Exception) -> AIProviderError:
        from job_agent.config import redact_secrets

        return AIProviderError(
            redact_secrets(f"Falha inesperada na Gemini API ({type(exc).__name__}).", self.api_key),
            kind="unknown",
            provider=self.id,
        )

    def evaluate_job(self, job: dict[str, Any], profile: dict[str, Any]) -> JobAnalysis:
        try:
            return self._client().evaluate_job(job, profile)
        except AIProviderError:
            raise
        except Exception as exc:  # noqa: BLE001 - só AIProviderError escapa do adaptador
            raise self._wrap(exc) from exc

    def extract_profile(
        self,
        *,
        text: str | None = None,
        pdf_bytes: bytes | None = None,
        track_ids: Sequence[str],
        levels: Sequence[str],
    ) -> dict[str, Any]:
        try:
            return self._client().extract_profile(
                pdf_bytes=pdf_bytes, text=text, track_ids=track_ids, levels=levels
            )
        except AIProviderError:
            raise
        except Exception as exc:  # noqa: BLE001
            raise self._wrap(exc) from exc

    def generate_application_kit(
        self, job: dict[str, Any], profile: dict[str, Any], local_kit: dict[str, Any]
    ) -> dict[str, Any]:
        try:
            return self._client().generate_application_kit(job, profile, local_kit)
        except AIProviderError:
            raise
        except Exception as exc:  # noqa: BLE001
            raise self._wrap(exc) from exc

    def status(self, *, deep: bool = False) -> dict[str, Any]:
        base = {
            "kind": "api",
            "installed": True,
            "capabilities": ("evaluate_job", "extract_profile", "search_web"),
        }
        if not self.api_key:
            # Provedor por chave: sem chave é "needs_key" (sem login_hint; a UI pede a chave).
            return make_status(self.id, state="needs_key", last_error="Chave da Gemini API não configurada.", **base)
        status = make_status(self.id, state="ready", logged_in=True, **base)
        if deep:
            from job_agent.config import redact_secrets
            from job_agent.gemini_client import GeminiClient

            try:
                # Mesmo teste do /api/settings/test-gemini: lista modelos, sem gerar texto.
                GeminiClient(api_key=self.api_key, model=self.model, timeout=20, max_retries=1).list_models()
            except AIProviderError as exc:
                status["state"] = "quota_exhausted" if exc.kind == "quota" else (
                    "needs_key" if exc.kind == "not_logged_in" else "unknown"
                )
                status["logged_in"] = exc.kind != "not_logged_in"
                status["last_error"] = redact_secrets(str(exc), self.api_key)[:500]
                status["test_error_kind"] = exc.kind
            except Exception as exc:  # noqa: BLE001
                status["state"] = "unknown"
                status["last_error"] = f"Falha inesperada ({type(exc).__name__})."
                status["test_error_kind"] = "unknown"
        return status
