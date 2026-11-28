"""Adaptador do Claude Code (`claude -p`) usando o login da assinatura do próprio usuário.

Nunca lê ~/.claude: o status de login vem só de `claude auth status --json`, e desse JSON
apenas loggedIn/authMethod/subscriptionType são usados (e-mail e organização são descartados).
"""

from __future__ import annotations

import json
import re
import shutil
from typing import Any, Callable, Sequence

from job_agent.ai_providers.base import AIProviderError, make_status
from job_agent.ai_providers.cli_runner import CLIResult, resolve_binary, run_cli
from job_agent.ai_providers.prompts import (
    APPLICATION_KIT_SCHEMA,
    EVALUATE_JOB_SCHEMA,
    build_application_kit_prompt,
    build_job_evaluation_prompt,
    build_profile_extraction_system,
    build_profile_extraction_user_text,
    build_profile_schema,
)
from job_agent.ai_providers.sanitize import (
    extract_json_from_text,
    normalize_extracted_profile,
    parse_job_analysis,
    redact_provider_message,
)
from job_agent.models import JobAnalysis

PROVIDER_ID = "claude_cli"
BINARY_NAME = "claude"
CLAUDE_MODELS: tuple[str, ...] = ("haiku", "sonnet", "opus")
DEFAULT_CLAUDE_MODEL = "haiku"
EVALUATE_TIMEOUT = 120.0
PROFILE_TIMEOUT = 60.0
STATUS_TIMEOUT = 10.0
TEST_TIMEOUT = 60.0
KIT_TIMEOUT = 90.0
BATCH_LOCK_TIMEOUT = EVALUATE_TIMEOUT + 15.0
INTERACTIVE_LOCK_TIMEOUT = 5.0

INSTALL_HINT = "npm install -g @anthropic-ai/claude-code"
LOGIN_HINT = "claude auth login"
# Flags obrigatórias; se a versão instalada não as tiver, o conector fica indisponível.
REQUIRED_FLAGS: tuple[str, ...] = (
    "--json-schema",
    "--safe-mode",
    "--permission-prompts",
    "--no-session-persistence",
    "--strict-mcp-config",
    "--tools",
)
_VERSION_RE = re.compile(r"\d+(?:\.\d+){1,3}")
_PLAN_RE = re.compile(r"[^a-z0-9_-]")

_QUOTA_MARKERS = (
    "usage limit",
    "limit reached",
    "hit your limit",
    "out of extra usage",
    "quota",
    "credit balance",
)
_RATE_MARKERS = ("rate limit", "rate_limit", "overloaded", "too many requests")
_LOGIN_MARKERS = (
    "not logged in",
    "/login",
    "please log in",
    "log in",
    "login",
    "authentication",
    "invalid api key",
    "oauth",
    "unauthorized",
)

EVALUATE_SYSTEM_SUFFIX = (
    "\n\nResponda somente com o objeto JSON pedido pelo schema, sem texto fora dele. "
    "Você não tem ferramentas: nunca tente executar comandos, abrir arquivos ou links."
)


def classify_failure(status_code: Any, text: str) -> str:
    """Mapeia o erro do envelope/stderr do Claude para um kind do AIProviderError."""
    lowered = (text or "").lower()
    code = status_code if isinstance(status_code, int) and not isinstance(status_code, bool) else None
    quota_text = any(m in lowered for m in _QUOTA_MARKERS)
    rate_text = any(m in lowered for m in _RATE_MARKERS)
    if quota_text:
        return "quota"
    if code == 429:
        return "rate_limited" if rate_text else "quota"
    if code in (529, 503) or rate_text:
        return "rate_limited"
    if code in (401, 403) or any(m in lowered for m in _LOGIN_MARKERS):
        return "not_logged_in"
    if code == 404 or "selected model" in lowered:
        return "config"
    return "unknown"


_FRIENDLY: dict[str, str] = {
    "quota": "Cota da sua assinatura Claude esgotada por enquanto.",
    "rate_limited": "O Claude está com limite de uso momentâneo; tente de novo em instantes.",
    "not_logged_in": "O Claude Code não está logado. Rode `claude auth login` no terminal.",
    "config": "O modelo escolhido para o Claude não está disponível na sua conta.",
    "unknown": "O Claude não conseguiu responder agora.",
}


class ClaudeCLIProvider:
    """Provedor Claude pela linha de comando oficial (assinatura Pro/Max do usuário)."""

    id = PROVIDER_ID
    label = "Claude"
    kind = "cli"
    analysis_source = "claude_cli"
    supports_pdf = False

    def __init__(
        self,
        model: str = DEFAULT_CLAUDE_MODEL,
        *,
        lock_timeout: float = INTERACTIVE_LOCK_TIMEOUT,
        runner: Callable[..., CLIResult] = run_cli,
        which: Callable[[str], str | None] = shutil.which,
    ) -> None:
        self.model = model if model in CLAUDE_MODELS else DEFAULT_CLAUDE_MODEL
        self.lock_timeout = lock_timeout
        self._runner = runner
        self._which = which

    # ------------------------------------------------------------------ comando
    def _binary(self) -> str:
        path = resolve_binary(BINARY_NAME, which=self._which)
        if not path:
            raise AIProviderError(
                f"Claude Code não encontrado. Instale com `{INSTALL_HINT}`.",
                kind="not_installed",
                provider=self.id,
            )
        return path

    def build_argv(self, binary: str, schema: dict[str, Any], system_text: str, model: str | None = None) -> list[str]:
        """argv exato da seção 2.1: só texto nosso; o dado não confiável vai pelo stdin."""
        return [
            binary,
            "-p",
            "--output-format",
            "json",
            "--json-schema",
            json.dumps(schema, ensure_ascii=False, separators=(",", ":")),
            "--tools",
            "",
            "--safe-mode",
            "--strict-mcp-config",
            "--no-session-persistence",
            "--permission-prompts",
            "none",
            "--disable-slash-commands",
            "--model",
            model or self.model,
            "--system-prompt",
            system_text,
        ]

    def _invoke(
        self,
        system_text: str,
        user_text: str,
        schema: dict[str, Any],
        *,
        timeout: float,
        model: str | None = None,
    ) -> Any:
        binary = self._binary()
        argv = self.build_argv(binary, schema, system_text, model)
        try:
            result = self._runner(
                argv,
                stdin_text=user_text,
                timeout=timeout,
                provider=self.id,
                use_lock=True,
                lock_timeout=self.lock_timeout,
            )
        except AIProviderError:
            raise
        except Exception as exc:  # noqa: BLE001 - só AIProviderError escapa do adaptador
            raise AIProviderError(
                f"Falha ao executar o Claude ({type(exc).__name__}).", kind="unknown", provider=self.id
            ) from exc
        return self._parse_envelope(result)

    def _error(self, kind: str, detail: str, status_code: int | None = None) -> AIProviderError:
        safe = redact_provider_message(detail, max_len=200)
        message = _FRIENDLY.get(kind, _FRIENDLY["unknown"])
        if safe and kind in ("unknown", "config"):
            message = f"{message} Detalhe: {safe}"
        return AIProviderError(message, kind=kind, provider=self.id, status_code=status_code)

    def _parse_envelope(self, result: CLIResult) -> Any:
        try:
            envelope = json.loads(result.stdout) if result.stdout.strip() else None
        except (json.JSONDecodeError, ValueError):
            envelope = None

        if not isinstance(envelope, dict):
            if result.returncode != 0:
                kind = classify_failure(None, result.stderr)
                raise self._error(kind, result.stderr)
            raise AIProviderError(
                "Resposta do Claude fora do formato JSON esperado.", kind="invalid_output", provider=self.id
            )

        status_code = envelope.get("api_error_status")
        result_text = envelope.get("result") if isinstance(envelope.get("result"), str) else ""
        if envelope.get("is_error") is not False or result.returncode != 0:
            detail = f"{result_text} {result.stderr}".strip()
            kind = classify_failure(status_code, detail)
            raise self._error(kind, detail, status_code if isinstance(status_code, int) else None)

        if envelope.get("type") != "result" or envelope.get("subtype") != "success":
            raise AIProviderError(
                "Resposta do Claude sem resultado final.", kind="invalid_output", provider=self.id
            )

        structured = envelope.get("structured_output")
        if isinstance(structured, dict):
            return structured
        try:
            parsed = extract_json_from_text(result_text)
        except ValueError:
            parsed = None
        if not isinstance(parsed, dict):
            raise AIProviderError(
                "O Claude não devolveu o JSON pedido.", kind="invalid_output", provider=self.id
            )
        return parsed

    # ---------------------------------------------------------------- operações
    def evaluate_job(self, job: dict[str, Any], profile: dict[str, Any]) -> JobAnalysis:
        system_text, user_text = build_job_evaluation_prompt(job, profile)
        parsed = self._invoke(
            system_text + EVALUATE_SYSTEM_SUFFIX, user_text, EVALUATE_JOB_SCHEMA, timeout=EVALUATE_TIMEOUT
        )
        try:
            return parse_job_analysis(parsed, self.analysis_source)
        except AIProviderError as exc:
            raise AIProviderError(str(exc), kind=exc.kind, provider=self.id) from exc
        except Exception as exc:  # noqa: BLE001
            raise AIProviderError(
                "Resposta do Claude inválida ao avaliar vaga.", kind="invalid_output", provider=self.id
            ) from exc

    def extract_profile(
        self,
        *,
        text: str | None = None,
        pdf_bytes: bytes | None = None,
        track_ids: Sequence[str],
        levels: Sequence[str],
    ) -> dict[str, Any]:
        if pdf_bytes is not None or text is None:
            raise AIProviderError(
                "O Claude recebe só o texto do currículo (o PDF é lido localmente antes).",
                kind="config",
                provider=self.id,
            )
        parsed = self._invoke(
            build_profile_extraction_system(track_ids) + EVALUATE_SYSTEM_SUFFIX,
            build_profile_extraction_user_text(text),
            build_profile_schema(track_ids, levels),
            timeout=PROFILE_TIMEOUT,
        )
        try:
            return normalize_extracted_profile(parsed)
        except AIProviderError as exc:
            raise AIProviderError(str(exc), kind=exc.kind, provider=self.id) from exc

    def generate_application_kit(
        self, job: dict[str, Any], profile: dict[str, Any], local_kit: dict[str, Any]
    ) -> dict[str, Any]:
        """Mesmo caminho do evaluate_job (runner, flags, lock, cota); saída crua validada pelo merge_ai_kit."""
        system_text, user_text = build_application_kit_prompt(job, profile, local_kit)
        parsed = self._invoke(
            system_text + EVALUATE_SYSTEM_SUFFIX, user_text, APPLICATION_KIT_SCHEMA, timeout=KIT_TIMEOUT
        )
        if not isinstance(parsed, dict):
            raise AIProviderError(
                "Resposta do Claude inválida ao preparar a candidatura.", kind="invalid_output", provider=self.id
            )
        return parsed

    # ------------------------------------------------------------------- status
    def _run_status_cmd(self, binary: str, args: list[str]) -> CLIResult | None:
        try:
            return self._runner([binary, *args], timeout=STATUS_TIMEOUT, provider=self.id, use_lock=False)
        except AIProviderError:
            return None
        except Exception:  # noqa: BLE001
            return None

    def status(self, *, deep: bool = False) -> dict[str, Any]:
        """Instalado? versão? flags suportadas? logado (pela própria ferramenta)? deep = chamada mínima real."""
        base = {
            "kind": "cli",
            "capabilities": ("evaluate_job", "extract_profile"),
            "install_hint": INSTALL_HINT,
            "login_hint": LOGIN_HINT,
        }
        binary = resolve_binary(BINARY_NAME, which=self._which)
        if not binary:
            return make_status(self.id, state="not_installed", **base)

        version_res = self._run_status_cmd(binary, ["--version"])
        version_match = _VERSION_RE.search(version_res.stdout) if version_res else None
        version = version_match.group(0) if version_match else ""

        help_res = self._run_status_cmd(binary, ["--help"])
        help_text = help_res.stdout if help_res else ""
        missing = [flag for flag in REQUIRED_FLAGS if flag not in help_text]
        if missing:
            return make_status(
                self.id,
                state="unavailable",
                installed=True,
                version=version,
                last_error="Esta versão do Claude Code não tem as opções necessárias. Atualize o Claude Code.",
                **base,
            )

        auth = self._auth_status(binary)
        if not auth["logged_in"]:
            return make_status(
                self.id,
                state="not_logged_in",
                installed=True,
                version=version,
                last_error="O Claude Code não está logado.",
                **base,
            )

        notice = ""
        if auth["auth_method"] and auth["auth_method"] != "claude.ai":
            notice = "Logado por chave de API, não pela assinatura: o uso pode ser cobrado à parte."
        status = make_status(
            self.id,
            state="ready",
            installed=True,
            version=version,
            logged_in=True,
            plan=auth["plan"],
            notice=notice,
            **base,
        )
        if deep:
            self._deep_check(status)
        return status

    def _auth_status(self, binary: str) -> dict[str, Any]:
        """Lê só loggedIn, authMethod e subscriptionType; o resto (e-mail, org) é descartado aqui."""
        res = self._run_status_cmd(binary, ["auth", "status", "--json"])
        info = {"logged_in": False, "auth_method": "", "plan": ""}
        if res is None:
            return info
        try:
            data = json.loads(res.stdout)
        except (json.JSONDecodeError, ValueError):
            return info
        if not isinstance(data, dict):
            return info
        info["logged_in"] = data.get("loggedIn") is True
        method = data.get("authMethod")
        info["auth_method"] = method[:30] if isinstance(method, str) else ""
        plan = data.get("subscriptionType")
        info["plan"] = _PLAN_RE.sub("", plan.lower())[:20] if isinstance(plan, str) else ""
        return info

    def _deep_check(self, status: dict[str, Any]) -> None:
        """Chamada mínima real com haiku (consome um pouco da cota)."""
        schema = {
            "type": "object",
            "properties": {"ok": {"type": "boolean"}},
            "required": ["ok"],
            "additionalProperties": False,
        }
        try:
            parsed = self._invoke(
                "Responda apenas com o JSON pedido.",
                'Responda {"ok": true}.',
                schema,
                timeout=TEST_TIMEOUT,
                model=DEFAULT_CLAUDE_MODEL,
            )
        except AIProviderError as exc:
            status["last_error"] = str(exc)
            if exc.kind == "quota":
                status["state"] = "quota_exhausted"
            elif exc.kind == "not_logged_in":
                status["state"] = "not_logged_in"
                status["logged_in"] = False
            else:
                status["state"] = "unknown"
            status["test_error_kind"] = exc.kind
            return
        if not (isinstance(parsed, dict) and parsed.get("ok") is True):
            status["state"] = "unknown"
            status["last_error"] = "O Claude respondeu, mas fora do formato esperado."
            status["test_error_kind"] = "invalid_output"
