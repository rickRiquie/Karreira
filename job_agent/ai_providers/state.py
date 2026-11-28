"""Estado dos provedores: cache curto de status e bloqueio por cota em data/ai_state.json (0600)."""

from __future__ import annotations

import json
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

from job_agent.config import enforce_private_file, write_private_text

QUOTA_BLOCK_SECONDS = 3600
STATUS_CACHE_SECONDS = 60.0
AI_STATE_FILENAME = "ai_state.json"

_file_lock = threading.Lock()


def _parse_iso(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


class AIStateStore:
    """Bloqueio de cota por provedor, persistido para sobreviver a reinícios do servidor."""

    def __init__(self, path: Path, now: Callable[[], datetime] | None = None) -> None:
        self.path = Path(path)
        self._now = now or (lambda: datetime.now(timezone.utc))

    def _read(self) -> dict[str, Any]:
        try:
            if not self.path.is_file():
                return {}
            enforce_private_file(self.path)
            data = json.loads(self.path.read_text(encoding="utf-8")[:65536])
        except (OSError, ValueError):
            return {}
        return data if isinstance(data, dict) else {}

    def _write(self, data: dict[str, Any]) -> None:
        try:
            write_private_text(self.path, json.dumps(data, ensure_ascii=False, indent=2) + "\n", mode=0o600)
        except OSError:
            pass

    def quota_blocked_until(self, provider_id: str) -> str | None:
        """ISO 8601 (UTC) do fim do bloqueio, ou None se não houver bloqueio ativo."""
        with _file_lock:
            blocks = self._read().get("quota_blocked_until")
        if not isinstance(blocks, dict):
            return None
        until = _parse_iso(blocks.get(provider_id))
        if until is None or until <= self._now():
            return None
        return until.replace(microsecond=0).isoformat().replace("+00:00", "Z")

    def block_quota(self, provider_id: str, seconds: int = QUOTA_BLOCK_SECONDS) -> str:
        until = (self._now() + timedelta(seconds=seconds)).replace(microsecond=0)
        iso = until.isoformat().replace("+00:00", "Z")
        with _file_lock:
            data = self._read()
            blocks = data.get("quota_blocked_until")
            if not isinstance(blocks, dict):
                blocks = {}
            blocks[provider_id] = iso
            data["quota_blocked_until"] = blocks
            self._write(data)
        return iso

    def clear_quota(self, provider_id: str) -> None:
        with _file_lock:
            data = self._read()
            blocks = data.get("quota_blocked_until")
            if isinstance(blocks, dict) and provider_id in blocks:
                blocks.pop(provider_id, None)
                self._write(data)


class StatusCache:
    """Cache em memória (60 s) do status de cada provedor, para o GET não rodar a CLI toda vez."""

    def __init__(self, ttl: float = STATUS_CACHE_SECONDS) -> None:
        self.ttl = ttl
        self._lock = threading.Lock()
        self._items: dict[str, tuple[float, dict[str, Any]]] = {}

    def get(self, key: str) -> dict[str, Any] | None:
        with self._lock:
            item = self._items.get(key)
        if item is None or time.monotonic() - item[0] > self.ttl:
            return None
        return dict(item[1])

    def put(self, key: str, value: dict[str, Any]) -> None:
        with self._lock:
            self._items[key] = (time.monotonic(), dict(value))

    def clear(self) -> None:
        with self._lock:
            self._items.clear()


STATUS_CACHE = StatusCache()
