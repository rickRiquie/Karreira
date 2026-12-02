"""Cancelamento cooperativo da busca, propagado por thread (stdlib apenas).

O pipeline abre um `cancel_scope(event)` na thread do worker; coletores HTTP e o runner
das CLIs de IA consultam `current_cancel_event()` sem precisar receber o evento por
parâmetro em cada camada. Fora de um escopo (import de currículo, kit, CLI), nada muda.
"""

from __future__ import annotations

import threading
from contextlib import contextmanager
from typing import Iterator

_local = threading.local()


class SearchCancelledError(RuntimeError):
    """A busca foi cancelada pelo usuário."""


def current_cancel_event() -> threading.Event | None:
    """Evento de cancelamento ativo na thread atual (ou None)."""
    return getattr(_local, "event", None)


def is_cancelled() -> bool:
    event = current_cancel_event()
    return event is not None and event.is_set()


@contextmanager
def cancel_scope(event: threading.Event | None) -> Iterator[None]:
    """Associa `event` à thread atual enquanto o bloco roda (aninhável)."""
    previous = current_cancel_event()
    _local.event = event
    try:
        yield
    finally:
        _local.event = previous
