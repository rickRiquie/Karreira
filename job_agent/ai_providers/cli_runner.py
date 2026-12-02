"""Execução segura e única de ferramentas de IA de linha de comando (stdlib apenas).

Garantias: shell=False, argv só com texto nosso, dado não confiável só no stdin,
ambiente mínimo por allowlist, cwd temporário vazio apagado no fim, teto de saída,
timeout que mata o grupo de processos inteiro e um processo de IA por vez.
"""

from __future__ import annotations

import os
import re
import selectors
import shutil
import signal
import stat
import subprocess
import tempfile
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping, Sequence

from job_agent.ai_providers.base import AIProviderError
from job_agent.cancellation import current_cancel_event

MAX_STDOUT_BYTES = 2 * 1024 * 1024
MAX_STDERR_BYTES = 64 * 1024
_READ_CHUNK = 65536
_DRAIN_GRACE_SECONDS = 0.5
_SYSTEM_PATH = ("/usr/local/bin", "/usr/bin", "/bin")
_SAFE_BINARY_NAME_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$", re.ASCII)
_SAFE_TEMP_FILENAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", re.ASCII)

# Variáveis que nunca vão para a ferramenta: trocariam a assinatura por cobrança de API
# ou vazariam segredos do Karreira. O ambiente já é por allowlist; isto é defesa extra.
_BLOCKED_ENV_PREFIXES = ("CLAUDE_CODE_",)
_BLOCKED_ENV_NAMES = frozenset(
    {
        "ANTHROPIC_API_KEY",
        "ANTHROPIC_BASE_URL",
        "ANTHROPIC_AUTH_TOKEN",
        "ANTIGRAVITY_API_KEY",
        "CODEX_API_KEY",
        "OPENAI_API_KEY",
        "GEMINI_API_KEY",
        "GOOGLE_API_KEY",
        "GITHUB_TOKEN",
    }
)

# Um processo de IA por vez: o servidor é threaded e a cota da assinatura é compartilhada.
_AI_CALL_LOCK = threading.Lock()
_CANCEL_POLL_SECONDS = 0.1
CANCELLED_MESSAGE = "Análise interrompida: a busca foi cancelada."


def _cancelled_error(provider: str) -> AIProviderError:
    return AIProviderError(CANCELLED_MESSAGE, kind="cancelled", provider=provider)


def _acquire_lock(lock_timeout: float, cancel_event: threading.Event | None) -> bool:
    """Espera a trava global em fatias curtas para o cancelamento não ficar preso na fila."""
    if cancel_event is None:
        return _AI_CALL_LOCK.acquire(timeout=lock_timeout)
    deadline = time.monotonic() + lock_timeout
    while True:
        if cancel_event.is_set():
            return False
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return False
        if _AI_CALL_LOCK.acquire(timeout=min(_CANCEL_POLL_SECONDS, remaining)):
            return True


@dataclass
class CLIResult:
    returncode: int
    stdout: str
    stderr: str


def _is_regular_executable(path: str) -> bool:
    try:
        st = Path(path).resolve().stat()
    except OSError:
        return False
    return stat.S_ISREG(st.st_mode) and os.access(path, os.X_OK)


def resolve_binary(
    name: str,
    which=shutil.which,
    *,
    fallback_dirs: Sequence[Path] | None = None,
) -> str | None:
    """Caminho absoluto do executável como o PATH do usuário o encontra (symlink preservado).

    O alvo real precisa ser arquivo regular executável, mas o caminho devolvido NÃO é resolvido:
    instalações via npm (bin/claude -> .../cli.js) dependem do diretório original no PATH.
    Quando `which` padrão não encontra, tenta fallback seguro em `~/.local/bin/<name>` sem travessia.
    """
    if not isinstance(name, str) or not _SAFE_BINARY_NAME_RE.fullmatch(name) or name in (".", ".."):
        return None
    found = which(name)
    if found:
        original = os.path.abspath(found)
        return original if _is_regular_executable(original) else None

    dirs: Sequence[Path]
    if fallback_dirs is not None:
        dirs = fallback_dirs
    elif which is shutil.which:
        dirs = (Path.home() / ".local" / "bin",)
    else:
        return None

    for base_dir in dirs:
        candidate = base_dir / name
        if candidate.parent != base_dir:
            continue
        original = os.path.abspath(str(candidate))
        if _is_regular_executable(original):
            return original
    return None


def _node_dir(user_path: str | None, which=shutil.which) -> str | None:
    """Diretório do `node` no PATH do usuário (ex.: nvm), para scripts `#!/usr/bin/env node`."""
    found = which("node", path=user_path) if user_path else None
    return os.path.dirname(os.path.abspath(found)) if found else None


def build_cli_env(binary_path: str, tmpdir: str, base: dict[str, str] | None = None) -> dict[str, str]:
    """Ambiente mínimo por allowlist: PATH, HOME, USER, LANG, TMPDIR e XDG_* quando existirem.

    PATH = diretório original do executável + diretório do node do usuário + diretórios do sistema;
    o PATH inteiro do usuário nunca é herdado.
    """
    source = os.environ if base is None else base
    path_parts = [os.path.dirname(os.path.abspath(binary_path))]
    node_dir = _node_dir(source.get("PATH"))
    if node_dir:
        path_parts.append(node_dir)
    path_parts.extend(_SYSTEM_PATH)
    env = {
        "PATH": os.pathsep.join(dict.fromkeys(path_parts)),
        "LANG": "C.UTF-8",
        "TMPDIR": tmpdir,
    }
    for key in ("HOME", "USER", "XDG_CONFIG_HOME", "XDG_DATA_HOME"):
        value = source.get(key)
        if value:
            env[key] = value
    for key in list(env):
        if key in _BLOCKED_ENV_NAMES or key.startswith(_BLOCKED_ENV_PREFIXES):
            env.pop(key, None)
    return env


def _kill_group(proc: subprocess.Popen) -> None:
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError, OSError):
        try:
            proc.kill()
        except OSError:
            pass


def _write_temp_files(tmpdir: str, temp_files: Mapping[str, str], provider: str) -> None:
    """Grava arquivos auxiliares simples (0o600, sem travessia de caminho) dentro do tmpdir."""
    root = Path(tmpdir)
    for filename, content in temp_files.items():
        if not isinstance(filename, str) or not _SAFE_TEMP_FILENAME_RE.fullmatch(filename):
            raise AIProviderError("Nome de arquivo temporário inválido.", kind="config", provider=provider)
        target = root / filename
        if target.parent != root:
            raise AIProviderError("Nome de arquivo temporário inválido.", kind="config", provider=provider)
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
        if hasattr(os, "O_NOFOLLOW"):
            flags |= os.O_NOFOLLOW
        fd = os.open(str(target), flags, 0o600)
        try:
            with os.fdopen(fd, "wb") as fh:
                fh.write(str(content).encode("utf-8"))
        except BaseException:
            try:
                os.unlink(target)
            except OSError:
                pass
            raise
        os.chmod(target, 0o600)


def run_cli(
    argv: Sequence[str],
    *,
    stdin_text: str = "",
    timeout: float,
    provider: str,
    max_stdout: int = MAX_STDOUT_BYTES,
    max_stderr: int = MAX_STDERR_BYTES,
    use_lock: bool = False,
    lock_timeout: float = 5.0,
    env_base: dict[str, str] | None = None,
    temp_files: Mapping[str, str] | None = None,
) -> CLIResult:
    """Roda a ferramenta em diretório temporário vazio e devolve o resultado decodificado.

    Erros viram AIProviderError: not_installed, timeout, output_too_large, busy (lock ocupado),
    cancelled (busca cancelada: o grupo de processos é morto e a trava liberada), unknown.
    """
    if not argv:
        raise AIProviderError("Comando vazio.", kind="config", provider=provider)
    cancel_event = current_cancel_event()
    if cancel_event is not None and cancel_event.is_set():
        raise _cancelled_error(provider)
    if use_lock and not _acquire_lock(lock_timeout, cancel_event):
        if cancel_event is not None and cancel_event.is_set():
            raise _cancelled_error(provider)
        raise AIProviderError(
            "A IA já está analisando outra vaga. Tente de novo em instantes.",
            kind="busy",
            provider=provider,
        )
    tmpdir = tempfile.mkdtemp(prefix="karreira-ai-")
    try:
        if temp_files:
            _write_temp_files(tmpdir, temp_files, provider)
        resolved_argv = [arg.replace("{TMPDIR}", tmpdir) for arg in argv]
        return _run_in(
            resolved_argv, tmpdir, stdin_text, timeout, provider, max_stdout, max_stderr, env_base, cancel_event
        )
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)
        if use_lock:
            _AI_CALL_LOCK.release()


def _close_quietly(stream) -> None:
    try:
        if stream is not None:
            stream.close()
    except (OSError, ValueError):
        pass


def _run_in(
    argv: Sequence[str],
    tmpdir: str,
    stdin_text: str,
    timeout: float,
    provider: str,
    max_stdout: int,
    max_stderr: int,
    env_base: dict[str, str] | None,
    cancel_event: threading.Event | None = None,
) -> CLIResult:
    env = build_cli_env(argv[0], tmpdir, env_base)
    try:
        proc = subprocess.Popen(
            list(argv),
            shell=False,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            cwd=tmpdir,
            env=env,
            start_new_session=True,
            close_fds=True,
        )
    except FileNotFoundError as exc:
        raise AIProviderError("Ferramenta não encontrada.", kind="not_installed", provider=provider) from exc
    except OSError as exc:
        raise AIProviderError(
            f"Não foi possível iniciar a ferramenta ({type(exc).__name__}).", kind="unknown", provider=provider
        ) from exc

    try:
        out, err, returncode = _pump(
            proc, stdin_text.encode("utf-8"), timeout, provider, max_stdout, max_stderr, cancel_event
        )
    finally:
        # Só fechamos as nossas pontas dos pipes (nunca bloqueia, mesmo com um neto segurando o outro lado).
        for stream in (proc.stdin, proc.stdout, proc.stderr):
            _close_quietly(stream)
    return CLIResult(
        returncode=returncode,
        stdout=out.decode("utf-8", errors="replace"),
        stderr=err.decode("utf-8", errors="replace"),
    )


def _pump(
    proc: subprocess.Popen,
    stdin_data: bytes,
    timeout: float,
    provider: str,
    max_stdout: int,
    max_stderr: int,
    cancel_event: threading.Event | None = None,
) -> tuple[bytes, bytes, int]:
    """Laço único com selectors e prazo TOTAL: escreve o stdin, lê stdout/stderr com teto e mata no prazo.

    Sem threads bloqueadas: se um neto (ex.: `setsid`) herdar o stdout e sobreviver ao killpg,
    o prazo continua valendo e a trava global é liberada a tempo.
    """
    deadline = time.monotonic() + timeout
    sel = selectors.DefaultSelector()
    buffers: dict[int, list[bytes]] = {}
    limits: dict[int, int] = {}
    sizes: dict[int, int] = {}
    for stream, limit in ((proc.stdout, max_stdout), (proc.stderr, max_stderr)):
        fd = stream.fileno()
        os.set_blocking(fd, False)
        sel.register(fd, selectors.EVENT_READ)
        buffers[fd], limits[fd], sizes[fd] = [], limit, 0
    out_fd, err_fd = proc.stdout.fileno(), proc.stderr.fileno()

    in_fd: int | None = proc.stdin.fileno()
    offset = 0
    if stdin_data:
        os.set_blocking(in_fd, False)
        sel.register(in_fd, selectors.EVENT_WRITE)
    else:
        _close_quietly(proc.stdin)
        in_fd = None

    exited_at: float | None = None
    try:
        while True:
            now = time.monotonic()
            if cancel_event is not None and cancel_event.is_set():
                _kill_group(proc)
                raise _cancelled_error(provider)
            if now >= deadline:
                _kill_group(proc)
                raise AIProviderError(
                    f"A ferramenta não respondeu em {int(timeout)} s.", kind="timeout", provider=provider
                )
            if proc.poll() is not None:
                if exited_at is None:
                    exited_at = now
                # Processo saiu: dá um respiro para drenar a saída; um neto segurando o pipe não prende a gente.
                if not sel.get_map() or now - exited_at > _DRAIN_GRACE_SECONDS:
                    break
            if not sel.get_map():
                time.sleep(min(0.05, max(0.0, deadline - now)))
                continue
            for key, _mask in sel.select(timeout=min(0.1, max(0.0, deadline - now))):
                fd = key.fd
                if fd == in_fd:
                    try:
                        offset += os.write(fd, stdin_data[offset : offset + _READ_CHUNK])
                    except BlockingIOError:
                        continue
                    except (BrokenPipeError, OSError):
                        offset = len(stdin_data)
                    if offset >= len(stdin_data):
                        sel.unregister(fd)
                        _close_quietly(proc.stdin)
                        in_fd = None
                    continue
                try:
                    chunk = os.read(fd, _READ_CHUNK)
                except BlockingIOError:
                    continue
                except OSError:
                    chunk = b""
                if not chunk:
                    sel.unregister(fd)
                    continue
                sizes[fd] += len(chunk)
                if sizes[fd] > limits[fd]:
                    _kill_group(proc)
                    raise AIProviderError(
                        "A resposta da ferramenta passou do limite seguro de tamanho.",
                        kind="output_too_large",
                        provider=provider,
                    )
                buffers[fd].append(chunk)
    except AIProviderError:
        try:
            proc.wait(timeout=2)
        except subprocess.TimeoutExpired:
            pass
        raise
    finally:
        sel.close()

    returncode = proc.poll()
    return b"".join(buffers[out_fd]), b"".join(buffers[err_fd]), int(returncode if returncode is not None else -1)
