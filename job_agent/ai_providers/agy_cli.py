"""Adaptador do Antigravity CLI (`agy`) usando o login da conta Google do próprio usuário.

O prompt entra 100% via `stdin` no formato NDJSON (`--input-format stream-json --output-format stream-json`),
nunca em `argv`. Todas as ferramentas do agente são bloqueadas via `--settings` com `permissions.deny`
(Deny > Ask > Allow), `--sandbox`, `--mode plan`, `--disable-slash-commands` e `useG1Credits: false`.
"""

from __future__ import annotations

import json
import re
import shutil
import threading
import time
import unicodedata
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
from job_agent.config import DEFAULT_AGY_MODEL, is_valid_optional_model_name
from job_agent.models import JobAnalysis

PROVIDER_ID = "agy_cli"
BINARY_NAME = "agy"
EVALUATE_TIMEOUT = 120.0
PROFILE_TIMEOUT = 60.0
STATUS_TIMEOUT = 10.0
MODELS_TIMEOUT = 15.0
MODELS_CACHE_TTL_SECONDS = 600.0
MODELS_FALLBACK_CACHE_TTL_SECONDS = 60.0
TEST_TIMEOUT = 60.0
KIT_TIMEOUT = 90.0
BATCH_LOCK_TIMEOUT = EVALUATE_TIMEOUT + 15.0
INTERACTIVE_LOCK_TIMEOUT = 5.0

FALLBACK_AGY_MODELS: tuple[dict[str, str], ...] = (
    {"id": "gemini-4-hydrogen-low", "label": "Gemini 4 Hydrogen (Low)"},
    {"id": "gemini-4-hydrogen-medium", "label": "Gemini 4 Hydrogen (Medium)"},
    {"id": "gemini-4-neon-medium", "label": "Gemini 4 Neon (Medium)"},
    {"id": "gemini-4-carbon-medium", "label": "Gemini 4 Carbon (Medium)"},
)
INVALID_MODEL_FALLBACK_WARNING = (
    "O modelo escolhido para o Gemini (assinatura) saiu da sua conta; "
    "usei o mais econômico disponível ({model}). Escolha outro em Configurações."
)
# Ordem de custo: família mais leve primeiro e, dentro dela, o menor esforço.
_AGY_FAMILY_ORDER = ("hydrogen", "neon", "carbon")
_AGY_EFFORT_ORDER = ("low", "medium", "high", "xhigh")


def _agy_cost_rank(model_id: str) -> tuple[int, int, str]:
    low = model_id.lower()
    fam = next((i for i, f in enumerate(_AGY_FAMILY_ORDER) if f"-{f}" in low), len(_AGY_FAMILY_ORDER))
    eff = next((i for i, e in enumerate(_AGY_EFFORT_ORDER) if low.endswith(f"-{e}")), len(_AGY_EFFORT_ORDER))
    return (fam, eff, low)


def cheapest_agy_model(models: Sequence[dict[str, str]], exclude: str = "") -> str:
    """Id do modelo mais econômico da lista (Hydrogen Low primeiro), ignorando `exclude`."""
    ids = [m.get("id", "") for m in models if m.get("id") and m.get("id") != exclude]
    ids = [i for i in ids if is_valid_optional_model_name(i)]
    return min(ids, key=_agy_cost_rank) if ids else ""
_INVALID_MODEL_MARKERS = (
    "invalid model selection",
    "not recognized as a known model",
    "unknown model",
)
_MODELS_CACHE_LOCK = threading.Lock()
_MODELS_FETCH_LOCK = threading.Lock()
# (monotonic_ts, ttl_seconds, source, models)
_MODELS_CACHE: tuple[float, float, str, list[dict[str, str]]] | None = None
_FORBIDDEN_LABEL_CATS = frozenset({"Cc", "Cf", "Zl", "Zp", "Cs"})

INSTALL_HINT = "Instale a CLI (agy) em antigravity.google/docs/install"
LOGIN_HINT = "agy"

REQUIRED_FLAGS: tuple[str, ...] = (
    "--input-format",
    "--output-format",
    "--json-schema",
    "--disable-slash-commands",
    "--sandbox",
    "--settings",
    "--model",
    "--print-timeout",
)

_AGY_SETTINGS_JSON = json.dumps(
    {
        "allowNonWorkspaceAccess": False,
        "enableTerminalSandbox": True,
        "useG1Credits": False,
        "disableSlashCommands": True,
        "permissions": {
            "deny": [
                "command(*)",
                "read_file(*)",
                "write_file(*)",
                "read_url(*)",
                "execute_url(*)",
                "download_url(*)",
                "mcp(*)",
            ]
        },
    },
    separators=(",", ":"),
)

_VERSION_RE = re.compile(r"\d+(?:\.\d+){1,3}")

_QUOTA_MARKERS = (
    "quota",
    "limit reached",
    "usage limit",
    "out of credits",
    "resource_exhausted",
)
_RATE_MARKERS = ("429", "rate limit", "rate_limit", "overloaded", "too many requests")
_LOGIN_MARKERS = (
    "authentication required",
    "please sign in",
    "sign in",
    "not logged in",
    "unauthenticated",
    "unauthorized",
    "401",
    "403",
)
_CONFIG_MARKERS = (
    "invalid model selection",
    "not recognized as a known model",
    "unknown model",
    "404",
)

EVALUATE_SYSTEM_SUFFIX = (
    "\n\nResponda somente com o objeto JSON pedido pelo schema, sem texto fora dele. "
    "Você não tem ferramentas: nunca tente executar comandos, abrir arquivos ou links."
)


def classify_failure(text: str) -> str:
    """Mapeia erro do evento result/stderr do Antigravity para um kind do AIProviderError."""
    lowered = (text or "").lower()
    if any(m in lowered for m in _QUOTA_MARKERS):
        return "quota"
    if any(m in lowered for m in _RATE_MARKERS):
        return "rate_limited"
    if any(m in lowered for m in _LOGIN_MARKERS):
        return "not_logged_in"
    if any(m in lowered for m in _CONFIG_MARKERS):
        return "config"
    return "unknown"


_FRIENDLY: dict[str, str] = {
    "quota": "Cota do Gemini (assinatura) esgotada por enquanto.",
    "rate_limited": "O Gemini (assinatura) está com limite de uso momentâneo; tente de novo em instantes.",
    "not_logged_in": "O Gemini (assinatura) não está logado. Rode `agy` no terminal para entrar.",
    "config": "O modelo escolhido para o Gemini (assinatura) não está disponível na sua conta.",
    "unknown": "O Gemini (assinatura) não conseguiu responder agora.",
}


def clear_agy_models_cache() -> None:
    """Limpa o cache em memória de `agy models` (útil em testes)."""
    global _MODELS_CACHE
    with _MODELS_CACHE_LOCK:
        _MODELS_CACHE = None


def parse_agy_models_output(stdout: str) -> list[dict[str, str]]:
    """Extrai modelos `gemini-*` válidos da saída de `agy models` (formato `id<TAB>rótulo`)."""
    models: list[dict[str, str]] = []
    seen: set[str] = set()
    for raw_line in (stdout or "").splitlines():
        line = raw_line.strip()
        if not line:
            continue
        parts = raw_line.split("\t", 1)
        model_id = parts[0].strip()
        if not model_id or not is_valid_optional_model_name(model_id):
            continue
        lowered = model_id.lower()
        if not lowered.startswith("gemini-") or "orchestrator" in lowered:
            continue
        if model_id in seen:
            continue
        seen.add(model_id)
        raw_label = parts[1].strip() if len(parts) > 1 else ""
        cleaned_label = "".join(
            " " if ch in ("\t", "\r", "\n") else ch
            for ch in raw_label
            if unicodedata.category(ch) not in _FORBIDDEN_LABEL_CATS
        )
        label = " ".join(cleaned_label.split())[:120] or model_id
        models.append({"id": model_id, "label": label})
    return models


def _fetch_agy_models(
    *,
    runner: Callable[..., CLIResult],
    which: Callable[[str], str | None],
) -> dict[str, Any]:
    fallback = {"models": [dict(m) for m in FALLBACK_AGY_MODELS], "source": "fallback"}
    binary = resolve_binary(BINARY_NAME, which=which)
    if not binary:
        return fallback

    try:
        res = runner([binary, "models"], timeout=MODELS_TIMEOUT, provider=PROVIDER_ID, use_lock=False)
    except Exception:  # noqa: BLE001 - rota nunca devolve 500
        return fallback

    if res is None or res.returncode != 0:
        return fallback

    models = parse_agy_models_output(res.stdout)
    if not models:
        return fallback
    return {"models": models, "source": "cli"}


def list_agy_models(
    *,
    runner: Callable[..., CLIResult] = run_cli,
    which: Callable[[str], str | None] = shutil.which,
    force_refresh: bool = False,
    use_cache: bool | None = None,
) -> dict[str, Any]:
    """Lista modelos `gemini-*` do `agy` com single-flight sob lock e cache (10 min ok / 60 s fallback)."""
    global _MODELS_CACHE
    cache_enabled = (runner is run_cli and which is shutil.which) if use_cache is None else use_cache
    if not cache_enabled:
        return _fetch_agy_models(runner=runner, which=which)

    if not force_refresh:
        with _MODELS_CACHE_LOCK:
            if _MODELS_CACHE is not None and (time.monotonic() - _MODELS_CACHE[0]) < _MODELS_CACHE[1]:
                return {"models": [dict(m) for m in _MODELS_CACHE[3]], "source": _MODELS_CACHE[2]}

    with _MODELS_FETCH_LOCK:
        if not force_refresh:
            with _MODELS_CACHE_LOCK:
                if _MODELS_CACHE is not None and (time.monotonic() - _MODELS_CACHE[0]) < _MODELS_CACHE[1]:
                    return {"models": [dict(m) for m in _MODELS_CACHE[3]], "source": _MODELS_CACHE[2]}
        result = _fetch_agy_models(runner=runner, which=which)
        ttl = MODELS_CACHE_TTL_SECONDS if result["source"] == "cli" else MODELS_FALLBACK_CACHE_TTL_SECONDS
        with _MODELS_CACHE_LOCK:
            _MODELS_CACHE = (time.monotonic(), ttl, result["source"], [dict(m) for m in result["models"]])
        return {"models": [dict(m) for m in result["models"]], "source": result["source"]}


class AgyCLIProvider:
    """Provedor Gemini pela linha de comando oficial (`agy`)."""

    id = PROVIDER_ID
    label = "Gemini (assinatura)"
    kind = "cli"
    analysis_source = "agy_cli"
    supports_pdf = False

    def __init__(
        self,
        model: str = "",
        *,
        lock_timeout: float = INTERACTIVE_LOCK_TIMEOUT,
        runner: Callable[..., CLIResult] = run_cli,
        which: Callable[[str], str | None] = shutil.which,
    ) -> None:
        self.model = model if model and is_valid_optional_model_name(model) else DEFAULT_AGY_MODEL
        self.lock_timeout = lock_timeout
        self._runner = runner
        self._which = which
        self.model_fallback_used = False
        self.model_fallback_warning = ""
        self._fallback_model = ""

    # ------------------------------------------------------------------ comando
    def _binary(self) -> str:
        path = resolve_binary(BINARY_NAME, which=self._which)
        if not path:
            raise AIProviderError(
                f"CLI `agy` do Gemini (assinatura) não encontrada. {INSTALL_HINT}.",
                kind="not_installed",
                provider=self.id,
            )
        return path

    def build_argv(
        self,
        binary: str,
        schema: dict[str, Any],
        timeout: float,
        model: str | None = None,
    ) -> list[str]:
        """argv exato da seção 2.1: só texto nosso; o dado não confiável vai pelo stdin."""
        chosen = self.model if model is None else (model if is_valid_optional_model_name(model) else "")
        argv = [
            binary,
            "--input-format",
            "stream-json",
            "--output-format",
            "stream-json",
            "--json-schema",
            json.dumps(schema, ensure_ascii=False, separators=(",", ":")),
            "--disable-slash-commands",
            "--sandbox",
            "--mode",
            "plan",
            "--print-timeout",
            f"{int(timeout)}s",
            "--settings",
            _AGY_SETTINGS_JSON,
        ]
        if chosen:
            argv.extend(["--model", chosen])
        return argv

    def _build_stdin(self, system_text: str, user_text: str) -> str:
        payload = {"event": "user", "message": {"content": f"{system_text}\n\n{user_text}"}}
        return json.dumps(payload, ensure_ascii=False) + "\n"

    def _run_once(
        self,
        binary: str,
        system_text: str,
        user_text: str,
        schema: dict[str, Any],
        *,
        timeout: float,
        chosen_model: str,
    ) -> Any:
        argv = self.build_argv(binary, schema, timeout, chosen_model)
        stdin_text = self._build_stdin(system_text, user_text)
        try:
            result = self._runner(
                argv,
                stdin_text=stdin_text,
                timeout=timeout,
                provider=self.id,
                use_lock=True,
                lock_timeout=self.lock_timeout,
            )
        except AIProviderError:
            raise
        except Exception as exc:  # noqa: BLE001 - só AIProviderError escapa do adaptador
            raise AIProviderError(
                f"Falha ao executar o Gemini (assinatura): {type(exc).__name__}.", kind="unknown", provider=self.id
            ) from exc
        return self._parse_stream(result)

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
        if model is None:
            chosen = self._fallback_model if self.model_fallback_used else self.model
        else:
            chosen = model if is_valid_optional_model_name(model) else ""
        try:
            return self._run_once(binary, system_text, user_text, schema, timeout=timeout, chosen_model=chosen)
        except AIProviderError as exc:
            lowered = str(exc).lower()
            if chosen and exc.kind == "config" and any(m in lowered for m in _INVALID_MODEL_MARKERS):
                # Troca pelo mais econômico que a conta ainda oferece; sem lista, a CLI decide.
                try:
                    listed = list_agy_models(runner=self._runner, which=self._which)["models"]
                except Exception:  # noqa: BLE001 - a lista é só uma dica para o retry
                    listed = list(FALLBACK_AGY_MODELS)
                self._fallback_model = cheapest_agy_model(listed, exclude=chosen)
                self.model_fallback_used = True
                self.model_fallback_warning = INVALID_MODEL_FALLBACK_WARNING.format(
                    model=self._fallback_model or "o da conta"
                )
                try:
                    return self._run_once(
                        binary, system_text, user_text, schema, timeout=timeout, chosen_model=self._fallback_model
                    )
                except AIProviderError as retry_exc:
                    retry_low = str(retry_exc).lower()
                    if not self._fallback_model or retry_exc.kind != "config" or not any(
                        m in retry_low for m in _INVALID_MODEL_MARKERS
                    ):
                        raise
                    self._fallback_model = ""
                    return self._run_once(binary, system_text, user_text, schema, timeout=timeout, chosen_model="")
            raise

    def _error(self, kind: str, detail: str) -> AIProviderError:
        safe = redact_provider_message(detail, max_len=200)
        message = _FRIENDLY.get(kind, _FRIENDLY["unknown"])
        if safe and kind in ("unknown", "config"):
            message = f"{message} Detalhe: {safe}"
        return AIProviderError(message, kind=kind, provider=self.id)

    def _parse_stream(self, result: CLIResult) -> Any:
        last_result: dict[str, Any] | None = None
        for line in result.stdout.splitlines():
            clean = line.strip()
            if not clean:
                continue
            try:
                obj = json.loads(clean)
            except (json.JSONDecodeError, ValueError):
                continue
            if isinstance(obj, dict) and obj.get("event") == "result":
                last_result = obj

        if last_result is None or not isinstance(last_result.get("result"), dict):
            if result.returncode != 0:
                detail = f"{result.stderr} {result.stdout}".strip()
                raise self._error(classify_failure(detail), detail)
            raise AIProviderError(
                "Resposta do Gemini (assinatura) fora do formato JSON esperado.",
                kind="invalid_output",
                provider=self.id,
            )

        res = last_result["result"]
        status_str = str(res.get("status") or "").upper()
        if status_str != "SUCCESS" or result.returncode != 0:
            err_field = res.get("error")
            err_msg = err_field.get("message", "") if isinstance(err_field, dict) else str(err_field or "")
            detail = f"{err_msg} {result.stderr}".strip()
            raise self._error(classify_failure(detail), detail)

        structured = res.get("structured_output")
        if isinstance(structured, dict):
            return structured

        resp_text = res.get("response") if isinstance(res.get("response"), str) else ""
        try:
            parsed = extract_json_from_text(resp_text)
        except ValueError:
            parsed = None
        if not isinstance(parsed, dict):
            raise AIProviderError(
                "O Gemini (assinatura) não devolveu o JSON pedido.",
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
                "Resposta do Gemini (assinatura) inválida ao avaliar vaga.", kind="invalid_output", provider=self.id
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
                "O Gemini (assinatura) recebe só o texto do currículo (o PDF é lido localmente antes).",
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
                "Resposta do Gemini (assinatura) inválida ao preparar a candidatura.",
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
        """Instalado? versão? flags suportadas? logado via `agy models`? deep = chamada mínima real."""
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
        help_text = f"{help_res.stdout}\n{help_res.stderr}" if help_res else ""
        missing = [flag for flag in REQUIRED_FLAGS if flag not in help_text]
        if missing:
            return make_status(
                self.id,
                state="unavailable",
                installed=True,
                version=version,
                last_error="Esta versão da CLI `agy` do Gemini (assinatura) não tem as opções necessárias. Atualize o agy.",
                **base,
            )

        models_res = self._run_status_cmd(binary, ["models"])
        if models_res is None or models_res.returncode != 0:
            detail = f"{models_res.stderr} {models_res.stdout}".strip() if models_res else ""
            kind = classify_failure(detail)
            if kind == "not_logged_in" or not detail:
                return make_status(
                    self.id,
                    state="not_logged_in",
                    installed=True,
                    version=version,
                    last_error="O Gemini (assinatura) não está logado.",
                    **base,
                )
            return make_status(
                self.id,
                state="unknown",
                installed=True,
                version=version,
                last_error=redact_provider_message(detail, max_len=200) or "Falha ao verificar login do Gemini (assinatura).",
                **base,
            )

        status = make_status(
            self.id,
            state="ready",
            installed=True,
            version=version,
            logged_in=True,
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
            status["last_error"] = "O Gemini (assinatura) respondeu, mas fora do formato esperado."
            status["test_error_kind"] = "invalid_output"
