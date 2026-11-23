"""Registro dos coletores de vagas disponíveis."""

from job_agent.sources.base import JobSource
from job_agent.sources.catho import CathoJobSource
from job_agent.sources.geekhunter import GeekHunterJobSource
from job_agent.sources.gemini_search import GeminiSearchJobSource
from job_agent.sources.github_vagas import GitHubVagasSource
from job_agent.sources.gupy import GupyJobSource
from job_agent.sources.jobs99 import Jobs99JobSource
from job_agent.sources.linkedin import LinkedInJobSource
from job_agent.sources.programathor import ProgramaThorJobSource
from job_agent.sources.remotar import RemotarJobSource
from job_agent.sources.vagas_com import VagasComJobSource

SOURCE_REGISTRY: dict[str, type[JobSource]] = {
    "linkedin": LinkedInJobSource,
    "programathor": ProgramaThorJobSource,
    "vagas_com": VagasComJobSource,
    "gupy": GupyJobSource,
    "github": GitHubVagasSource,
    "catho": CathoJobSource,
    "geekhunter": GeekHunterJobSource,
    "remotar": RemotarJobSource,
    "99jobs": Jobs99JobSource,
    "gemini_search": GeminiSearchJobSource,
}

__all__ = [
    "JobSource",
    "LinkedInJobSource",
    "ProgramaThorJobSource",
    "VagasComJobSource",
    "GupyJobSource",
    "GitHubVagasSource",
    "CathoJobSource",
    "GeekHunterJobSource",
    "RemotarJobSource",
    "Jobs99JobSource",
    "GeminiSearchJobSource",
    "SOURCE_REGISTRY",
]
