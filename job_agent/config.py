"""Configurações, carregamento de .env e perfil do candidato."""

from __future__ import annotations

import json
import os
import re
import stat
import tempfile
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from job_agent.models import LEVELS
from job_agent.tracks import get_tracks

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = PROJECT_ROOT / "data"
DB_PATH = DATA_DIR / "jobs.db"
PROFILE_PATH = DATA_DIR / "profile.json"
ENV_PATH = PROJECT_ROOT / ".env"

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8765
DEFAULT_MAX_AI_ANALYSES = 12
# IA pela assinatura (CLIs): limites baixos porque a cota é compartilhada com outras ferramentas.
AI_PROVIDER_CHOICES: tuple[str, ...] = ("local", "gemini_api", "claude_cli", "agy_cli", "codex_cli")
CLAUDE_MODEL_CHOICES: tuple[str, ...] = ("haiku", "sonnet", "opus")
DEFAULT_CLAUDE_MODEL = "haiku"
# Valor inicial = modelo mais econômico de cada provedor (sem "padrão da conta").
DEFAULT_AGY_MODEL = "gemini-4-hydrogen-low"
DEFAULT_CODEX_MODEL = "gpt-5.4-mini"
DEFAULT_AI_CLI_MAX_ANALYSES = 5
AI_CLI_MAX_ANALYSES_RANGE = (1, 20)
DEFAULT_AI_CLI_MIN_LOCAL_SCORE = 50

MODEL_NAME_RE = re.compile(r"^[A-Za-z0-9._-]{1,80}$")
OPTIONAL_MODEL_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$", re.ASCII)
# Chaves de API / tokens: apenas ASCII imprimível, sem espaços (impede injeção no .env)
SECRET_VALUE_RE = re.compile(r"^[\x21-\x7e]{8,512}$")
# Categorias Unicode proibidas em valores do .env: controles, formatação invisível,
# separadores de linha/parágrafo (U+2028/U+2029) e code points inválidos.
_FORBIDDEN_ENV_CATEGORIES = frozenset({"Cc", "Cf", "Zl", "Zp", "Cs", "Co", "Cn"})
_CONTACT_URL_KEYS = frozenset({"linkedin", "github", "portfolio"})
_CONTACT_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_CONTACT_PHONE_RE = re.compile(r"^[0-9\s+\-()/]{1,40}$")
_CONTACT_SCHEME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]*:")
_CONTACT_SUSPICIOUS_URL_RE = re.compile(
    r"^(?:https?|javascript|data|file|vbscript|ftp|mailto):", re.IGNORECASE
)
_CONTACT_BARE_DOMAIN_RE = re.compile(r"^[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?:/[^\s]*)?$")
_EDUCATION_LIMITS: dict[str, int] = {"course": 150, "institution": 150, "period": 80, "status": 60}
_CERTIFICATION_LIMITS: dict[str, int] = {"name": 150, "issuer": 150, "year": 20}

ALLOWED_PROFILE_KEYS: frozenset[str] = frozenset(
    {
        "name",
        "location",
        "contact",
        "education",
        "certifications",
        "languages",
        "target_role",
        "summary",
        "core_skills",
        "differentials",
        "experience",
        "search_queries",
        "preferences",
    }
)


def is_valid_model_name(name: str) -> bool:
    """Valida formato seguro de identificador de modelo Gemini."""
    return bool(MODEL_NAME_RE.fullmatch((name or "").strip()))


def is_valid_optional_model_name(name: Any) -> bool:
    """Valida slug opcional de modelo CLI (vazio = padrão da conta; bloqueia flag injection e Unicode Cf)."""
    if not isinstance(name, str):
        return False
    if name == "":
        return True
    return bool(OPTIONAL_MODEL_NAME_RE.fullmatch(name))


def is_valid_secret_value(value: str) -> bool:
    """Valida formato de chave de API/token antes de gravar no .env."""
    return bool(SECRET_VALUE_RE.fullmatch(value or ""))


def _env_lines(text: str) -> list[str]:
    """Divide o .env SOMENTE em \\n (str.splitlines() também quebra em U+2028, \\x85 etc.)."""
    return [line.removesuffix("\r") for line in text.split("\n")]


def enforce_private_file(path: Path, mode: int = 0o600) -> None:
    """Restringe permissões de um arquivo existente com dados pessoais/segredos."""
    try:
        st = path.stat()
        if stat.S_ISREG(st.st_mode) and stat.S_IMODE(st.st_mode) != mode:
            os.chmod(path, mode)
    except OSError:
        pass


def write_private_text(path: Path, content: str, mode: int = 0o600) -> None:
    """Grava de forma atômica (arquivo temporário 0o600 + os.replace).

    - O arquivo nunca existe com permissão aberta (mkstemp cria com 0o600).
    - Uma falha no meio da escrita não corrompe o original.
    - os.replace substitui um eventual symlink em vez de escrever no alvo dele.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    data = content.encode("utf-8")
    fd, tmp_name = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        os.chmod(tmp_name, mode)
        os.replace(tmp_name, path)
    except BaseException:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


_write_private_text = write_private_text


def redact_secrets(text: str, *secrets_to_hide: str) -> str:
    """Substitui ocorrências literais de segredos em mensagens de erro/log."""
    result = str(text or "")
    for secret in secrets_to_hide:
        clean = (secret or "").strip()
        if len(clean) >= 6 and clean in result:
            result = result.replace(clean, "[REDACTED]")
    return result


@dataclass
class AppSettings:
    """Configurações em tempo de execução do Job Hunter Agent."""

    gemini_api_key: str = ""
    gemini_model: str = DEFAULT_GEMINI_MODEL
    github_token: str = ""
    host: str = DEFAULT_HOST
    port: int = DEFAULT_PORT
    max_ai_analyses_per_run: int = DEFAULT_MAX_AI_ANALYSES
    ai_provider: str = ""  # vazio = gemini_api se houver chave, senão local
    claude_model: str = DEFAULT_CLAUDE_MODEL
    agy_model: str = DEFAULT_AGY_MODEL
    codex_model: str = DEFAULT_CODEX_MODEL
    ai_cli_max_analyses_per_run: int = DEFAULT_AI_CLI_MAX_ANALYSES
    ai_cli_min_local_score: int = DEFAULT_AI_CLI_MIN_LOCAL_SCORE

    def __post_init__(self) -> None:
        self.ai_provider = resolve_ai_provider_setting(self.ai_provider, self.gemini_api_key)
        if not self.agy_model or not is_valid_optional_model_name(self.agy_model):
            self.agy_model = DEFAULT_AGY_MODEL
        if not self.codex_model or not is_valid_optional_model_name(self.codex_model):
            self.codex_model = DEFAULT_CODEX_MODEL

    def to_public_dict(self) -> dict[str, Any]:
        """Retorna configurações seguras para exibição na UI (chaves mascaradas)."""
        return {
            "gemini_configured": bool(self.gemini_api_key),
            "gemini_api_key_masked": mask_secret(self.gemini_api_key),
            "gemini_model": self.gemini_model,
            "github_configured": bool(self.github_token),
            "github_token_masked": mask_secret(self.github_token),
            "host": self.host,
            "port": self.port,
            "max_ai_analyses_per_run": self.max_ai_analyses_per_run,
            "ai_provider": self.ai_provider,
            "claude_model": self.claude_model,
            "agy_model": self.agy_model,
            "codex_model": self.codex_model,
            "ai_cli_max_analyses_per_run": self.ai_cli_max_analyses_per_run,
            "ai_cli_min_local_score": self.ai_cli_min_local_score,
        }


def mask_secret(secret: str) -> str:
    """Mascara um segredo mantendo apenas prefixo e sufixo curtos."""
    clean = (secret or "").strip()
    if not clean:
        return ""
    if len(clean) <= 8:
        return "*" * len(clean)
    return f"{clean[:4]}...{clean[-4:]}"


def parse_env_file(env_path: Path) -> dict[str, str]:
    """Lê pares CHAVE=VALOR de um arquivo .env sem dependências externas."""
    if not env_path.exists():
        return {}
    values: dict[str, str] = {}
    for raw_line in _env_lines(env_path.read_text(encoding="utf-8")):
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value.startswith('"') and value.endswith('"'):
            value = value[1:-1].replace('\\"', '"')
        elif len(value) >= 2 and value.startswith("'") and value.endswith("'"):
            value = value[1:-1]
        if key:
            values[key] = value
    return values


def load_env(env_path: Path = ENV_PATH) -> dict[str, str]:
    """Carrega variáveis do arquivo .env (sem sobrescrever variáveis já definidas no ambiente)."""
    parsed = parse_env_file(env_path)
    for key, value in parsed.items():
        if key not in os.environ and value != "":
            os.environ[key] = value
    return parsed


def _format_env_value(value: str) -> str:
    """Formata um valor para gravação segura em .env."""
    if any(unicodedata.category(ch) in _FORBIDDEN_ENV_CATEGORIES for ch in value):
        raise ValueError(
            "Valor de configuração contém quebra de linha, caractere de controle ou invisível."
        )
    sanitized = value.strip()
    if any(ch in sanitized for ch in (" ", "#", '"', "'")):
        escaped = sanitized.replace('"', '\\"')
        return f'"{escaped}"'
    return sanitized


def save_env_updates(env_path: Path, updates: dict[str, str]) -> None:
    """Atualiza ou cria chaves no arquivo .env já nascendo com permissão 0o600."""
    env_path.parent.mkdir(parents=True, exist_ok=True)
    existing_lines: list[str] = []
    if env_path.exists():
        existing_lines = _env_lines(env_path.read_text(encoding="utf-8"))

    remaining: dict[str, str] = {}
    for k, v in updates.items():
        clean_key = str(k).strip()
        if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", clean_key):
            raise ValueError(f"Chave .env inválida: {clean_key}")
        remaining[clean_key] = str(v)

    new_lines: list[str] = []

    for line in existing_lines:
        stripped = line.strip()
        if stripped and not stripped.startswith("#") and "=" in stripped:
            key = stripped.split("=", 1)[0].strip()
            if key in remaining:
                val = remaining.pop(key)
                new_lines.append(f"{key}={_format_env_value(val)}")
                continue
        new_lines.append(line)

    for key, val in remaining.items():
        new_lines.append(f"{key}={_format_env_value(val)}")

    content = "\n".join(new_lines).rstrip() + "\n"
    _write_private_text(env_path, content, mode=0o600)


def _parse_int(value: str | None, default: int) -> int:
    if not value:
        return default
    try:
        parsed = int(value)
        return parsed if parsed > 0 else default
    except ValueError:
        return default


def _parse_bounded_int(value: str | None, default: int, low: int, high: int) -> int:
    """Inteiro dentro de [low, high]; fora disso ou inválido volta ao padrão."""
    try:
        parsed = int(str(value).strip())
    except (TypeError, ValueError):
        return default
    return parsed if low <= parsed <= high else default


def resolve_ai_provider_setting(raw: str, gemini_api_key: str) -> str:
    """AI_PROVIDER ausente: gemini_api se houver chave (quem já usa não percebe mudança), senão local.

    Valor inválido vira "local".
    """
    clean = (raw or "").strip().lower()
    if not clean:
        return "gemini_api" if gemini_api_key else "local"
    return clean if clean in AI_PROVIDER_CHOICES else "local"


def load_settings(env_path: Path = ENV_PATH) -> AppSettings:
    """Carrega configurações combinando .env do projeto e variáveis de ambiente."""
    env_file_vals = parse_env_file(env_path)

    def get_val(key: str, default: str = "") -> str:
        if key in env_file_vals:
            file_v = env_file_vals[key].strip()
            if file_v != "":
                return file_v
            # Se a chave existe vazia no .env, só usa os.environ se não foi explicitamente limpa
            return ""
        env_v = os.environ.get(key)
        if env_v is not None and env_v.strip() != "":
            return env_v.strip()
        return default

    model = get_val("GEMINI_MODEL", DEFAULT_GEMINI_MODEL) or DEFAULT_GEMINI_MODEL
    if not is_valid_model_name(model):
        model = DEFAULT_GEMINI_MODEL

    gemini_api_key = get_val("GEMINI_API_KEY", "")
    claude_model = get_val("CLAUDE_MODEL", DEFAULT_CLAUDE_MODEL).lower()
    if claude_model not in CLAUDE_MODEL_CHOICES:
        claude_model = DEFAULT_CLAUDE_MODEL
    agy_model = get_val("AGY_MODEL", "") or DEFAULT_AGY_MODEL
    if not is_valid_optional_model_name(agy_model):
        agy_model = DEFAULT_AGY_MODEL
    codex_model = get_val("CODEX_MODEL", "") or DEFAULT_CODEX_MODEL
    if not is_valid_optional_model_name(codex_model):
        codex_model = DEFAULT_CODEX_MODEL

    return AppSettings(
        gemini_api_key=gemini_api_key,
        gemini_model=model,
        github_token=get_val("GITHUB_TOKEN", ""),
        host=get_val("JOB_AGENT_HOST", DEFAULT_HOST) or DEFAULT_HOST,
        port=_parse_int(get_val("JOB_AGENT_PORT", str(DEFAULT_PORT)), DEFAULT_PORT),
        max_ai_analyses_per_run=_parse_int(
            get_val("MAX_AI_ANALYSES_PER_RUN", str(DEFAULT_MAX_AI_ANALYSES)),
            DEFAULT_MAX_AI_ANALYSES,
        ),
        ai_provider=resolve_ai_provider_setting(get_val("AI_PROVIDER", ""), gemini_api_key),
        claude_model=claude_model,
        agy_model=agy_model,
        codex_model=codex_model,
        ai_cli_max_analyses_per_run=_parse_bounded_int(
            get_val("AI_CLI_MAX_ANALYSES_PER_RUN", ""), DEFAULT_AI_CLI_MAX_ANALYSES, *AI_CLI_MAX_ANALYSES_RANGE
        ),
        ai_cli_min_local_score=_parse_bounded_int(
            get_val("AI_CLI_MIN_LOCAL_SCORE", ""), DEFAULT_AI_CLI_MIN_LOCAL_SCORE, 0, 100
        ),
    )


def _clean_text(value: Any, max_len: int) -> str:
    return unicodedata.normalize("NFC", str(value if value is not None else "")).replace("\x00", "").strip()[:max_len]


def _clean_json_value(value: Any, depth: int = 0) -> Any:
    """Higieniza valores JSON livres (education/certifications) com limites de profundidade e tamanho."""
    if depth > 3:
        return None
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, (int, float)):
        return value
    if isinstance(value, str):
        return _clean_text(value, 500)
    if isinstance(value, list):
        cleaned_list = [_clean_json_value(v, depth + 1) for v in value[:20]]
        return [v for v in cleaned_list if v is not None]
    if isinstance(value, dict):
        cleaned_dict: dict[str, Any] = {}
        for idx, (k, v) in enumerate(value.items()):
            if idx >= 20:
                break
            ck = _clean_text(k, 60)
            cv = _clean_json_value(v, depth + 1)
            if ck and cv is not None:
                cleaned_dict[ck] = cv
        return cleaned_dict
    return None


def _clean_str_list(items: Any, max_items: int = 40, max_len: int = 200) -> list[str]:
    if not isinstance(items, list):
        return []
    result: list[str] = []
    for item in items[:max_items]:
        text = _clean_text(item or "", max_len)
        if text:
            result.append(text)
    return result


def empty_profile() -> dict[str, Any]:
    """Retorna um perfil vazio compatível com o contrato de GET /api/profile e da UI."""
    return {
        "name": "",
        "location": "",
        "target_role": "",
        "summary": "",
        "core_skills": [],
        "differentials": [],
        "contact": {},
        "experience": [],
        "education": [],
        "certifications": [],
        "languages": {},
        "preferences": {
            "allow_remote_brazil": True,
            "allow_remote_international": False,
            "allowed_local_cities": [],
            "allowed_local_states": [],
            "accept_hybrid_in_allowed_cities": True,
            "accept_onsite_in_allowed_cities": True,
            "tracks": [],
            "target_levels": [],
            "max_required_years": 2,
            "min_keyword_score": 25,
        },
    }


def _has_forbidden_control_chars(value: str) -> bool:
    return any(
        ch in ("\r", "\n", "\x00") or unicodedata.category(ch) in _FORBIDDEN_ENV_CATEGORIES
        for ch in value
    )


def _sanitize_contact_url(raw: str, key: str) -> str:
    """Valida URL de contato: somente http/https, sem credenciais, controles ou espaços."""
    if len(raw) > 300:
        raise ValueError(f"URL de contato '{key}' excede o limite de 300 caracteres.")
    if any(ch.isspace() for ch in raw):
        raise ValueError(f"URL de contato '{key}' não pode conter espaços.")

    candidate = raw
    if "://" not in candidate:
        if _CONTACT_SCHEME_RE.match(candidate):
            raise ValueError(f"URL de contato '{key}' deve usar protocolo http:// ou https://.")
        if _CONTACT_BARE_DOMAIN_RE.fullmatch(candidate):
            candidate = f"https://{candidate}"
        else:
            raise ValueError(f"URL de contato '{key}' inválida.")

    try:
        parsed = urlsplit(candidate)
        _ = parsed.port
    except ValueError as exc:
        raise ValueError(f"URL de contato '{key}' inválida.") from exc

    if parsed.scheme.lower() not in ("http", "https"):
        raise ValueError(f"URL de contato '{key}' deve usar protocolo http:// ou https://.")
    if parsed.username is not None or parsed.password is not None or "@" in parsed.netloc:
        raise ValueError(f"URL de contato '{key}' não pode conter credenciais embutidas.")
    hostname = (parsed.hostname or "").strip()
    if not hostname or "." not in hostname or hostname.startswith(".") or hostname.endswith("."):
        raise ValueError(f"URL de contato '{key}' deve informar um domínio válido.")
    return candidate


def _sanitize_contact(raw_contact: Any) -> dict[str, str]:
    """Valida e higieniza o bloco contact do perfil (e-mail, telefone e links http/https)."""
    if not isinstance(raw_contact, dict):
        return {}
    contact: dict[str, str] = {}
    for idx, (raw_k, raw_v) in enumerate(raw_contact.items()):
        if idx >= 15:
            break
        if raw_v is None:
            continue
        if not isinstance(raw_k, str) or not isinstance(raw_v, (str, int, float)):
            continue
        clean_k = unicodedata.normalize("NFC", raw_k).replace("\x00", "")
        if _has_forbidden_control_chars(clean_k):
            raise ValueError("Chave de contato contém caracteres inválidos.")
        ck = clean_k.strip()[:60]
        if not ck:
            continue
        raw_str = unicodedata.normalize("NFC", str(raw_v)).replace("\x00", "")
        if _has_forbidden_control_chars(raw_str):
            raise ValueError(f"Campo de contato '{ck}' contém caracteres de controle ou quebra de linha.")
        cv = raw_str.strip()
        if not cv:
            continue

        key_lower = ck.lower()
        if key_lower == "email":
            if len(cv) > 200 or not _CONTACT_EMAIL_RE.fullmatch(cv):
                raise ValueError("E-mail de contato inválido.")
        elif key_lower == "phone":
            if len(cv) > 40 or not _CONTACT_PHONE_RE.fullmatch(cv) or not any(ch.isdigit() for ch in cv):
                raise ValueError("Telefone de contato inválido.")
        elif key_lower in _CONTACT_URL_KEYS or "://" in cv or _CONTACT_SUSPICIOUS_URL_RE.match(cv):
            cv = _sanitize_contact_url(cv, ck)
        else:
            cv = cv[:300]
        contact[ck] = cv
    return contact


def _sanitize_structured_items(items: list[Any], canonical_limits: dict[str, int]) -> list[Any]:
    """Higieniza education/certifications aceitando strings legadas e objetos estruturados."""
    result: list[Any] = []
    for item in items[:20]:
        if isinstance(item, str):
            clean = _clean_text(item, 500)
            if clean:
                result.append(clean)
        elif isinstance(item, dict):
            cleaned_dict: dict[str, Any] = {}
            for idx, (k, v) in enumerate(item.items()):
                if idx >= 20:
                    break
                ck = _clean_text(k, 60)
                if not ck:
                    continue
                if ck in canonical_limits:
                    cv = _clean_text(v, canonical_limits[ck])
                    if cv:
                        cleaned_dict[ck] = cv
                else:
                    cv_free = _clean_json_value(v, depth=1)
                    if cv_free is not None and cv_free != "":
                        cleaned_dict[ck] = cv_free
            if cleaned_dict:
                result.append(cleaned_dict)
    return result


def sanitize_profile(data: dict[str, Any], *, allow_empty: bool = False) -> dict[str, Any]:
    """Valida e higieniza o schema do perfil do candidato (whitelist de chaves e limites)."""
    if not isinstance(data, dict):
        raise ValueError("Perfil deve ser um objeto JSON.")

    name = _clean_text(data.get("name") or "", 200)
    target_role = _clean_text(data.get("target_role") or "", 200)
    if not allow_empty and (not name or not target_role):
        raise ValueError("Campos 'name' e 'target_role' são obrigatórios.")

    cleaned: dict[str, Any] = {
        "name": name,
        "location": _clean_text(data.get("location") or "", 200),
        "target_role": target_role,
        "summary": _clean_text(data.get("summary") or "", 4000),
        "core_skills": _clean_str_list(data.get("core_skills"), 40, 200),
        "differentials": _clean_str_list(data.get("differentials"), 40, 250),
    }

    if "search_queries" in data:
        cleaned["search_queries"] = _clean_str_list(data.get("search_queries"), 25, 200)

    if isinstance(data.get("languages"), dict):
        langs: dict[str, str] = {}
        for idx, (k, v) in enumerate(data["languages"].items()):
            if idx >= 20:
                break
            ck = _clean_text(k or "", 60)
            cv = _clean_text(v or "", 60)
            if ck:
                langs[ck] = cv
        cleaned["languages"] = langs

    if isinstance(data.get("experience"), list):
        exp_list: list[dict[str, Any]] = []
        for entry in data["experience"][:15]:
            if not isinstance(entry, dict):
                continue
            exp_list.append(
                {
                    "role": _clean_text(entry.get("role") or "", 150),
                    "company": _clean_text(entry.get("company") or "", 150),
                    "period": _clean_text(entry.get("period") or "", 100),
                    "highlights": _clean_str_list(entry.get("highlights"), 15, 400),
                }
            )
        cleaned["experience"] = exp_list

    if "education" in data and isinstance(data["education"], list):
        cleaned["education"] = _sanitize_structured_items(data["education"], _EDUCATION_LIMITS)
    if "certifications" in data and isinstance(data["certifications"], list):
        cleaned["certifications"] = _sanitize_structured_items(
            data["certifications"], _CERTIFICATION_LIMITS
        )

    if isinstance(data.get("contact"), dict):
        cleaned["contact"] = _sanitize_contact(data["contact"])

    raw_prefs = data.get("preferences")
    if isinstance(raw_prefs, dict):
        prefs: dict[str, Any] = {}
        for bool_key in (
            "allow_remote_brazil",
            "allow_remote_international",
            "accept_hybrid_in_allowed_cities",
            "accept_onsite_in_allowed_cities",
        ):
            if bool_key in raw_prefs:
                prefs[bool_key] = bool(raw_prefs[bool_key])
        for list_key in (
            "allowed_local_cities",
            "allowed_local_states",
            "preferred_seniority",
            "exclude_seniority",
            "search_queries",
            "enabled_sources",
        ):
            if list_key in raw_prefs:
                prefs[list_key] = _clean_str_list(raw_prefs.get(list_key), 30, 120)
        if "tracks" in raw_prefs:
            available = get_tracks()
            prefs["tracks"] = [
                t for t in dict.fromkeys(_clean_str_list(raw_prefs.get("tracks"), 20, 40)) if t in available
            ][:6]
        if "target_levels" in raw_prefs:
            chosen = {lvl.lower() for lvl in _clean_str_list(raw_prefs.get("target_levels"), 10, 20)}
            prefs["target_levels"] = [lvl for lvl in LEVELS if lvl in chosen]
        if "max_required_years" in raw_prefs:
            try:
                prefs["max_required_years"] = max(0, min(20, int(raw_prefs["max_required_years"])))
            except (TypeError, ValueError):
                pass
        if "min_keyword_score" in raw_prefs:
            try:
                prefs["min_keyword_score"] = max(0, min(100, int(raw_prefs["min_keyword_score"])))
            except (TypeError, ValueError):
                pass
        cleaned["preferences"] = prefs

    return {k: v for k, v in cleaned.items() if k in ALLOWED_PROFILE_KEYS}


def load_profile(path: Path = PROFILE_PATH) -> dict[str, Any]:
    """Carrega o perfil estruturado do candidato a partir de JSON."""
    if not path.exists():
        raise FileNotFoundError(f"Arquivo de perfil não encontrado: {path}")
    enforce_private_file(path)
    return json.loads(path.read_text(encoding="utf-8"))


def save_profile(
    path: Path, profile: dict[str, Any], *, allow_empty: bool = False
) -> dict[str, Any]:
    """Valida, higieniza e salva o perfil estruturado do candidato com permissão 0o600."""
    sanitized = sanitize_profile(profile, allow_empty=allow_empty)
    _write_private_text(
        path,
        json.dumps(sanitized, ensure_ascii=False, indent=2) + "\n",
        mode=0o600,
    )
    return sanitized
