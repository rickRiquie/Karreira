"""Trilhas por área: catálogos JSON (tecnologias, cargos, termos de busca) validados na carga."""

from __future__ import annotations

import functools
import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable

TRACKS_DIR = Path(__file__).resolve().parent
DEFAULT_TRACK_ID = "backend-node"

MAX_TRACK_FILE_BYTES = 64 * 1024
MAX_PATTERN_LENGTH = 300
MIN_SKILLS = 8

_REQUIRED_KEYS = frozenset(
    {"id", "name", "description", "titles", "title_exclude", "skills", "off_stack", "search_terms", "github_repos"}
)
# "relevance" (opcional): padrões que tornam a vaga relevante para a trilha; sem ele, valem os de "skills"
_ALLOWED_KEYS = _REQUIRED_KEYS | {"relevance"}
_ID_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
_REPO_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")


class TrackValidationError(ValueError):
    """Arquivo de trilha inválido."""


@dataclass(frozen=True)
class TrackSkill:
    label: str
    pattern: re.Pattern[str]
    weight: int


@dataclass(frozen=True)
class TrackPenalty:
    label: str
    pattern: re.Pattern[str]
    penalty: int


@dataclass(frozen=True)
class Track:
    id: str
    name: str
    description: str
    titles: tuple[re.Pattern[str], ...]
    title_exclude: tuple[re.Pattern[str], ...]
    skills: tuple[TrackSkill, ...]
    off_stack: tuple[TrackPenalty, ...]
    search_terms: tuple[str, ...]
    github_repos: tuple[str, ...]
    relevance: tuple[re.Pattern[str], ...] = ()


class _Validator:
    def __init__(self, path: Path) -> None:
        self.path = path

    def fail(self, field: str, message: str) -> TrackValidationError:
        return TrackValidationError(f"Trilha inválida em {self.path.name} (campo '{field}'): {message}")

    def text(self, value: Any, field: str, min_len: int, max_len: int) -> str:
        if not isinstance(value, str) or not (min_len <= len(value.strip()) <= max_len):
            raise self.fail(field, f"deve ser texto com {min_len} a {max_len} caracteres")
        return value.strip()

    def str_list(self, value: Any, field: str) -> list[str]:
        if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
            raise self.fail(field, "deve ser uma lista de textos")
        return value

    def pattern(self, value: Any, field: str) -> re.Pattern[str]:
        if not isinstance(value, str) or not value or len(value) > MAX_PATTERN_LENGTH:
            raise self.fail(field, f"padrão deve ter 1 a {MAX_PATTERN_LENGTH} caracteres")
        try:
            return re.compile(value)
        except re.error as exc:
            raise self.fail(field, f"regex inválida ({exc})") from exc

    def number(self, value: Any, field: str) -> int:
        if isinstance(value, bool) or not isinstance(value, int) or not (1 <= value <= 30):
            raise self.fail(field, "deve ser um inteiro de 1 a 30")
        return value

    def weighted(self, value: Any, field: str, number_key: str) -> list[tuple[str, re.Pattern[str], int]]:
        if not isinstance(value, list):
            raise self.fail(field, "deve ser uma lista")
        items: list[tuple[str, re.Pattern[str], int]] = []
        for idx, item in enumerate(value):
            where = f"{field}[{idx}]"
            if not isinstance(item, dict) or set(item) != {"label", "pattern", number_key}:
                raise self.fail(where, f"deve ter exatamente label, pattern e {number_key}")
            items.append(
                (
                    self.text(item["label"], f"{where}.label", 1, 80),
                    self.pattern(item["pattern"], f"{where}.pattern"),
                    self.number(item[number_key], f"{where}.{number_key}"),
                )
            )
        return items


def load_track_file(path: Path) -> Track:
    """Lê e valida um arquivo de trilha; levanta TrackValidationError citando arquivo e campo."""
    v = _Validator(path)
    try:
        raw = path.read_bytes()
    except OSError as exc:
        raise v.fail("arquivo", f"não foi possível ler ({exc})") from exc
    if len(raw) > MAX_TRACK_FILE_BYTES:
        raise v.fail("arquivo", f"excede {MAX_TRACK_FILE_BYTES} bytes")
    try:
        data = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise v.fail("arquivo", f"JSON inválido ({exc})") from exc
    if not isinstance(data, dict):
        raise v.fail("arquivo", "deve ser um objeto JSON")
    unknown = set(data) - _ALLOWED_KEYS
    if unknown:
        raise v.fail(", ".join(sorted(unknown)), "chave não permitida")
    missing = _REQUIRED_KEYS - set(data)
    if missing:
        raise v.fail(", ".join(sorted(missing)), "chave obrigatória ausente")

    track_id = data["id"]
    if not isinstance(track_id, str) or not _ID_RE.fullmatch(track_id):
        raise v.fail("id", "use letras minúsculas, números e hífens")
    if track_id != path.stem:
        raise v.fail("id", f"deve ser igual ao nome do arquivo ('{path.stem}')")

    titles = [v.pattern(p, f"titles[{i}]") for i, p in enumerate(v.str_list(data["titles"], "titles"))]
    if not titles:
        raise v.fail("titles", "precisa de pelo menos 1 padrão")
    title_exclude = [
        v.pattern(p, f"title_exclude[{i}]") for i, p in enumerate(v.str_list(data["title_exclude"], "title_exclude"))
    ]
    skills = v.weighted(data["skills"], "skills", "weight")
    if len(skills) < MIN_SKILLS:
        raise v.fail("skills", f"precisa de pelo menos {MIN_SKILLS} itens")
    off_stack = v.weighted(data["off_stack"], "off_stack", "penalty")
    if "relevance" in data:
        relevance = [
            v.pattern(p, f"relevance[{i}]") for i, p in enumerate(v.str_list(data["relevance"], "relevance"))
        ]
        if not relevance:
            raise v.fail("relevance", "se informado, precisa de pelo menos 1 padrão")
    else:
        relevance = [pattern for _label, pattern, _weight in skills]

    terms = v.str_list(data["search_terms"], "search_terms")
    if not 1 <= len(terms) <= 10:
        raise v.fail("search_terms", "deve ter de 1 a 10 termos")
    terms = [v.text(t, f"search_terms[{i}]", 1, 60) for i, t in enumerate(terms)]

    repos = v.str_list(data["github_repos"], "github_repos")
    for i, repo in enumerate(repos):
        if not _REPO_RE.fullmatch(repo) or ".." in repo:
            raise v.fail(f"github_repos[{i}]", "use o formato dono/repositorio")

    return Track(
        id=track_id,
        name=v.text(data["name"], "name", 1, 80),
        description=v.text(data["description"], "description", 0, 300),
        titles=tuple(titles),
        title_exclude=tuple(title_exclude),
        skills=tuple(TrackSkill(label, pattern, weight) for label, pattern, weight in skills),
        off_stack=tuple(TrackPenalty(label, pattern, penalty) for label, pattern, penalty in off_stack),
        search_terms=tuple(terms),
        github_repos=tuple(repos),
        relevance=tuple(relevance),
    )


def load_tracks(directory: Path = TRACKS_DIR) -> dict[str, Track]:
    """Carrega todas as trilhas *.json de um diretório (falha na primeira inválida)."""
    tracks: dict[str, Track] = {}
    for path in sorted(Path(directory).glob("*.json")):
        track = load_track_file(path)
        tracks[track.id] = track
    return tracks


@functools.lru_cache(maxsize=1)
def get_tracks() -> dict[str, Track]:
    """Trilhas embarcadas no pacote (carregadas uma vez por processo)."""
    return load_tracks(TRACKS_DIR)


def resolve_tracks(track_ids: Iterable[str]) -> list[Track]:
    """Converte ids em trilhas, ignorando desconhecidos; sem nenhuma válida, usa a padrão."""
    available = get_tracks()
    resolved: list[Track] = []
    seen: set[str] = set()
    for track_id in track_ids or ():
        key = str(track_id).strip()
        if key in available and key not in seen:
            seen.add(key)
            resolved.append(available[key])
    return resolved or [available[DEFAULT_TRACK_ID]]
