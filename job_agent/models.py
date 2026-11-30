"""Modelos de dados e constantes do Job Hunter Agent."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

VALID_STATUSES: tuple[str, ...] = (
    "nova",
    "salva",
    "aplicada",
    "entrevista",
    "ignorada",
)

# Níveis de senioridade, do menos ao mais sênior
LEVELS: tuple[str, ...] = ("estagio", "junior", "pleno", "senior", "lideranca")
LEVEL_LABELS: dict[str, str] = {
    "estagio": "Estágio",
    "junior": "Júnior",
    "pleno": "Pleno",
    "senior": "Sênior",
    "lideranca": "Liderança",
}

# analysis_source gravado em jobs: "heuristic" (local) ou um provedor de IA.
# "gemini" continua sendo a Gemini API (linhas antigas intactas); "gemini_cli" fica como legado de leitura.
AI_ANALYSIS_SOURCES: tuple[str, ...] = ("gemini", "claude_cli", "agy_cli", "codex_cli", "gemini_cli")
ANALYSIS_LABELS: dict[str, str] = {
    "heuristic": "Heurística",
    "gemini": "Gemini",
    "claude_cli": "Claude",
    "agy_cli": "Gemini (assinatura)",
    "codex_cli": "Codex",
    "gemini_cli": "Gemini CLI",
}
# analysis_source -> id do provedor (salary_info.ai_provider)
ANALYSIS_SOURCE_PROVIDER: dict[str, str] = {
    "gemini": "gemini_api",
    "claude_cli": "claude_cli",
    "agy_cli": "agy_cli",
    "codex_cli": "codex_cli",
    "gemini_cli": "gemini_cli",
}


def is_ai_analysis(source: object) -> bool:
    """True quando a vaga foi avaliada por algum provedor de IA."""
    return source in AI_ANALYSIS_SOURCES


def analysis_label(source: object) -> str:
    return ANALYSIS_LABELS.get(str(source or ""), "Heurística")


VALID_MODALITIES: tuple[str, ...] = (
    "remoto",
    "remoto_internacional",
    "hibrido",
    "presencial",
    "nao_informado",
)

VALID_SOURCES: tuple[str, ...] = (
    "linkedin",
    "programathor",
    "vagas_com",
    "gupy",
    "github",
    "catho",
    "geekhunter",
    "remotar",
    "99jobs",
    "gemini_search",
    "manual",
)


@dataclass
class RawJob:
    """Representa uma vaga bruta coletada de uma fonte externa ou cadastro manual."""

    source: str
    title: str
    company: str
    url: str = ""
    location: str = ""
    city: str = ""
    state: str = ""
    is_remote_hint: bool | None = None
    modality_hint: str = ""
    seniority_hint: str = ""
    salary: str = ""
    description: str = ""
    published_at: str = ""
    labels: list[str] = field(default_factory=list)
    external_id: str = ""


@dataclass
class JobAnalysis:
    """Resultado da avaliação de compatibilidade entre vaga e currículo."""

    match_score: int
    analysis_source: str  # "heuristic" ou um de AI_ANALYSIS_SOURCES
    summary: str
    strengths: list[str] = field(default_factory=list)
    gaps: list[str] = field(default_factory=list)
    cv_tips: list[str] = field(default_factory=list)
    pitch: str = ""
    track: str = ""  # id da trilha em que a vaga teve a melhor nota (heurística)
    salary_estimate: dict[str, Any] | None = None  # estimativa salarial opcional (IA)


@dataclass
class SourceResult:
    """Resultado consolidado da coleta em uma única fonte."""

    source: str
    jobs: list[RawJob] = field(default_factory=list)
    error: str = ""


@dataclass
class JobRecord:
    """Representa uma vaga persistida no banco de dados."""

    id: int
    fingerprint: str
    source: str
    title: str
    company: str
    url: str
    location: str
    modality: str
    seniority: str
    salary: str
    description: str
    tags: list[str]
    match_score: int
    analysis_source: str
    ai_summary: str
    ai_strengths: list[str]
    ai_gaps: list[str]
    ai_cv_tips: list[str]
    ai_pitch: str
    status: str
    notes: str
    published_at: str
    created_at: str
    updated_at: str

    def to_dict(self) -> dict[str, Any]:
        """Converte o registro em dicionário serializável para JSON."""
        return {
            "id": self.id,
            "fingerprint": self.fingerprint,
            "source": self.source,
            "title": self.title,
            "company": self.company,
            "url": self.url,
            "location": self.location,
            "modality": self.modality,
            "seniority": self.seniority,
            "salary": self.salary,
            "description": self.description,
            "tags": self.tags,
            "match_score": self.match_score,
            "analysis_source": self.analysis_source,
            "ai_summary": self.ai_summary,
            "ai_strengths": self.ai_strengths,
            "ai_gaps": self.ai_gaps,
            "ai_cv_tips": self.ai_cv_tips,
            "ai_pitch": self.ai_pitch,
            "status": self.status,
            "notes": self.notes,
            "published_at": self.published_at,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


@dataclass
class SearchRun:
    """Registro histórico de uma execução do pipeline de busca."""

    id: int
    started_at: str
    finished_at: str
    sources: list[str]
    status: str
    total_fetched: int
    filtered_out: int
    new_jobs: int
    updated_jobs: int
    ai_analyzed: int
    errors: list[str]
