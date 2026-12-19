"""Adaptador do OpenAI Codex CLI (`codex exec`) usando o login da assinatura ChatGPT do usuário.

Nunca lê ~/.codex: o status de login vem só de `codex login status` (sem extrair e-mail/org).
Executa com `--sandbox read-only --ephemeral --skip-git-repo-check --ignore-user-config`,
`approval_policy="never"`, `mcp_servers={}`, `web_search="disabled"` e `--disable` para os
recursos de execução/integração (`DISABLED_FEATURES`), removendo terminal, MCP, leitura de
imagem e metas (na versão 0.174 do Codex resta apenas `request_user_input`). O `--output-schema`
é gravado em arquivo temporário 0o600 dentro do `tmpdir` e o prompt vai apenas via `stdin`.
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
from job_agent.config import DEFAULT_CODEX_MODEL, is_valid_optional_model_name
from job_agent.models import JobAnalysis

PROVIDER_ID = "codex_cli"
BINARY_NAME = "codex"
EVALUATE_TIMEOUT = 120.0
PROFILE_TIMEOUT = 60.0
STATUS_TIMEOUT = 10.0
TEST_TIMEOUT = 60.0
KIT_TIMEOUT = 90.0
BATCH_LOCK_TIMEOUT = EVALUATE_TIMEOUT + 15.0
INTERACTIVE_LOCK_TIMEOUT = 5.0

INSTALL_HINT = "npm install -g @openai/codex"
LOGIN_HINT = "codex login"

REQUIRED_FLAGS: tuple[str, ...] = (
    "--json",
    "--sandbox",
    "--ephemeral",
    "--skip-git-repo-check",
    "--ignore-user-config",
    "--disable",
    "--output-schema",
    "--model",
)
DISABLED_FEATURES: tuple[str, ...] = (
    "shell_tool",
    "unified_exec",
    "apps",
    "plugins",
    "remote_plugin",
    "browser_use",
    "computer_use",
    "hooks",
    "image_generation",
    "multi_agent",
    "tool_suggest",
    "view_image",
    "goals",
)
_VERSION_RE = re.compile(r"\d+(?:\.\d+){1,3}")

_QUOTA_MARKERS = (
    "usage limit",
    "limit reached",
    "insufficient_quota",
    "quota",
    "billing",
    "out of credits",
)
_RATE_MARKERS = ("429", "rate limit", "rate_limit", "overloaded", "too many requests")
_LOGIN_MARKERS = (
    "not logged in",
    "please log in",
    "codex login",
    "authentication",
    "unauthenticated",
    "unauthorized",
    "invalid api key",
    "401",
    "403",
)
_CONFIG_MARKERS = (
    "model_not_found",
    "does not exist",
    "unknown model",
    "invalid model",
    "404",
)
_UNSUPPORTED_OPTION_MARKERS = (
    "unknown feature flag",
    "unexpected argument",
    "unrecognized option",
)

EVALUATE_SYSTEM_SUFFIX = (
    "\n\nResponda somente com o objeto JSON pedido pelo schema, sem texto fora dele. "
    "Você não tem ferramentas: nunca tente executar comandos, abrir arquivos ou links."
)


def classify_failure(text: str) -> str:
    """Mapeia erro do stream NDJSON/stderr do Codex para um kind do AIProviderError."""
    lowered = (text or "").lower()
    if any(m in lowered for m in _QUOTA_MARKERS):
        return "quota"
    if any(m in lowered for m in _RATE_MARKERS):
        return "rate_limited"
    if any(m in lowered for m in _LOGIN_MARKERS):
        return "not_logged_in"
    if any(m in lowered for m in _UNSUPPORTED_OPTION_MARKERS):
        return "config"
    if any(m in lowered for m in _CONFIG_MARKERS):
        return "config"
    return "unknown"


_FRIENDLY: dict[str, str] = {
    "quota": "Cota da sua assinatura Codex/ChatGPT esgotada por enquanto.",
    "rate_limited": "O Codex está com limite de uso momentâneo; tente de novo em instantes.",
    "not_logged_in": "O Codex CLI não está logado. Rode `codex login` no terminal.",
    "config": "O modelo escolhido para o Codex não está disponível na sua conta.",
    "unknown": "O Codex não conseguiu responder agora.",
}


class CodexCLIProvider:
    """Provedor OpenAI Codex pela linha de comando oficial (`codex exec`)."""

    id = PROVIDER_ID
    label = "Codex"
    kind = "cli"
    analysis_source = "codex_cli"
    supports_pdf = False

    def __init__(
        self,
        model: str = DEFAULT_CODEX_MODEL,
        *,
        lock_timeout: float = INTERACTIVE_LOCK_TIMEOUT,
        runner: Callable[..., CLIResult] = run_cli,
        which: Callable[[str], str | None] = shutil.which,
    ) -> None:
        self.model = model if model and is_valid_optional_model_name(model) else DEFAULT_CODEX_MODEL
        self.lock_timeout = lock_timeout
        self._runner = runner
        self._which = which

    # ------------------------------------------------------------------ comando
    def _binary(self) -> str:
        path = resolve_binary(BINARY_NAME, which=self._which)
        if not path:
            raise AIProviderError(
                f"Codex CLI não encontrado. Instale com `{INSTALL_HINT}`.",
                kind="not_installed",
                provider=self.id,
            )
        return path

    def build_argv(self, binary: str, model: str | None = None) -> list[str]:
        """Monta o argv isolado do `codex exec`: só texto nosso; o prompt vai pelo stdin (`-`)."""
        chosen = self.model if model is None else (model if is_valid_optional_model_name(model) else "")
        argv = [
            binary,
            "exec",
            "--json",
            "--sandbox",
            "read-only",
            "--ephemeral",
            "--skip-git-repo-check",
            "--ignore-user-config",
            "--output-schema",
            "{TMPDIR}/schema.json",
            "-c",
            'approval_policy="never"',
            "-c",
            "mcp_servers={}",
            "-c",
            'web_search="disabled"',
        ]
        for feature in DISABLED_FEATURES:
            argv.extend(["--disable", feature])
        if chosen:
            argv.extend(["--model", chosen])
        argv.append("-")
        return argv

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
        argv = self.build_argv(binary, model)
        schema_json = json.dumps(schema, ensure_ascii=False, separators=(",", ":"))
        stdin_text = f"{system_text}\n\n{user_text}"
        try:
            result = self._runner(
                argv,
                stdin_text=stdin_text,
                timeout=timeout,
                provider=self.id,
                use_lock=True,
                lock_timeout=self.lock_timeout,
                temp_files={"schema.json": schema_json},
            )
        except AIProviderError:
            raise
        except Exception as exc:  # noqa: BLE001 - só AIProviderError escapa do adaptador
            raise AIProviderError(
                f"Falha ao executar o Codex ({type(exc).__name__}).", kind="unknown", provider=self.id
            ) from exc
        return self._parse_ndjson(result)

    def _error(self, kind: str, detail: str) -> AIProviderError:
        safe = redact_provider_message(detail, max_len=200)
        if any(m in (detail or "").lower() for m in _UNSUPPORTED_OPTION_MARKERS):
            message = "Esta versão do Codex CLI não suporta as opções de isolamento necessárias. Atualize o Codex."
            if safe:
                message = f"{message} Detalhe: {safe}"
            return AIProviderError(message, kind="config", provider=self.id)
        message = _FRIENDLY.get(kind, _FRIENDLY["unknown"])
        if safe and kind in ("unknown", "config"):
            message = f"{message} Detalhe: {safe}"
        return AIProviderError(message, kind=kind, provider=self.id)

    def _parse_ndjson(self, result: CLIResult) -> Any:
        last_message: str | None = None
        errors: list[str] = []
        for line in result.stdout.splitlines():
            clean = line.strip()
            if not clean:
                continue
            try:
                obj = json.loads(clean)
            except (json.JSONDecodeError, ValueError):
                continue
            if not isinstance(obj, dict):
                continue
            ev_type = obj.get("type")
            if ev_type == "item.completed":
                item = obj.get("item")
                if isinstance(item, dict) and item.get("type") == "agent_message":
                    text = item.get("text")
                    if isinstance(text, str):
                        last_message = text
            elif ev_type in ("turn.failed", "error"):
                err = obj.get("error")
                msg = ""
                if isinstance(err, dict) and isinstance(err.get("message"), str):
                    msg = err["message"]
                elif isinstance(obj.get("message"), str):
                    msg = obj["message"]
                elif err:
                    msg = str(err)
                if msg:
                    errors.append(msg)

        if errors or result.returncode != 0:
            detail = " ".join([*errors, result.stderr]).strip()
            raise self._error(classify_failure(detail), detail)

        if last_message is None:
            raise AIProviderError(
                "Resposta do Codex fora do formato JSON esperado.",
                kind="invalid_output",
                provider=self.id,
            )

        parsed: Any = None
        try:
            parsed = json.loads(last_message)
        except (json.JSONDecodeError, ValueError):
            try:
                parsed = extract_json_from_text(last_message)
            except ValueError:
                parsed = None
        if not isinstance(parsed, dict):
            raise AIProviderError(
                "O Codex não devolveu o JSON pedido.",
                kind="invalid_output",
                provider=self.id,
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
                "Resposta do Codex inválida ao avaliar vaga.", kind="invalid_output", provider=self.id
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
                "O Codex recebe só o texto do currículo (o PDF é lido localmente antes).",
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
                "Resposta do Codex inválida ao preparar a candidatura.",
                kind="invalid_output",
                provider=self.id,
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
        """Instalado? versão? flags suportadas? logado via `codex login status`? deep = chamada mínima."""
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

        help_res = self._run_status_cmd(binary, ["exec", "--help"])
        help_text = f"{help_res.stdout}\n{help_res.stderr}" if help_res else ""
        missing = [flag for flag in REQUIRED_FLAGS if flag not in help_text]
        if missing:
            return make_status(
                self.id,
                state="unavailable",
                installed=True,
                version=version,
                last_error="Esta versão do Codex CLI não tem as opções necessárias. Atualize o Codex.",
                **base,
            )

        login_res = self._run_status_cmd(binary, ["login", "status"])
        combined = f"{login_res.stdout}\n{login_res.stderr}".strip() if login_res else ""
        lowered = combined.lower()
        if login_res is None or login_res.returncode != 0 or "not logged in" in lowered:
            return make_status(
                self.id,
                state="not_logged_in",
                installed=True,
                version=version,
                last_error="O Codex CLI não está logado.",
                **base,
            )

        notice = ""
        if "api key" in lowered:
            notice = "Logado por chave de API, não pela assinatura ChatGPT: o uso pode ser cobrado à parte."
        status = make_status(
            self.id,
            state="ready",
            installed=True,
            version=version,
            logged_in=True,
            notice=notice,
            **base,
        )
        if deep:
            self._deep_check(status)
        return status

    def _deep_check(self, status: dict[str, Any]) -> None:
        """Chamada mínima real respeitando o modelo configurado (ou padrão da conta)."""
        schema = {
            "type": "object",
            "properties": {"ok": {"type": "boolean"}},
            "required": ["ok"],
            "additionalProperties": False,
        }
        try:
            parsed = self._invoke(
                "Responda apenas com o JSON pedido." + EVALUATE_SYSTEM_SUFFIX,
                'Responda {"ok": true}.',
                schema,
                timeout=TEST_TIMEOUT,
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
            status["last_error"] = "O Codex respondeu, mas fora do formato esperado."
            status["test_error_kind"] = "invalid_output"
