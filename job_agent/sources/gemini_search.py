"""Conector de busca ativa na web usando Gemini Google Search Grounding."""

from __future__ import annotations

from typing import Any

from job_agent.config import AppSettings
from job_agent.search_plan import build_search_plan
from job_agent.gemini_client import GeminiAPIError, GeminiClient
from job_agent.models import SourceResult
from job_agent.sources.base import JobSource


class GeminiSearchJobSource(JobSource):
    """Usa Gemini + Google Search Grounding para descobrir vagas no Glassdoor, Indeed e web."""

    name = "gemini_search"

    def fetch(
        self, queries: list[str], profile: dict[str, Any], settings: AppSettings
    ) -> SourceResult:
        if not settings.gemini_api_key:
            return SourceResult(
                source=self.name,
                jobs=[],
                error="GEMINI_API_KEY não configurada — fonte Glassdoor & Indeed (via Gemini Web) ignorada.",
            )
        if getattr(settings, "ai_provider", "gemini_api") != "gemini_api":
            return SourceResult(
                source=self.name,
                jobs=[],
                error=(
                    "Busca web com IA (Glassdoor & Indeed) só funciona com a Gemini API escolhida "
                    "como provedor — fonte ignorada."
                ),
            )

        client = GeminiClient(
            api_key=settings.gemini_api_key,
            model=settings.gemini_model,
        )
        try:
            jobs = client.search_jobs_with_grounding(queries, profile, build_search_plan(profile, queries))
            return SourceResult(source=self.name, jobs=jobs, error="")
        except GeminiAPIError as exc:
            if exc.status_code == 429:
                return SourceResult(
                    source=self.name,
                    jobs=[],
                    error=(
                        "Glassdoor & Indeed (via Gemini Web / Google Search Grounding): cota de busca "
                        "web indisponível no plano gratuito do Google AI Studio (HTTP 429). As análises "
                        "de vagas com Gemini continuam funcionando normalmente — mantenha "
                        "'Glassdoor & Indeed (IA)' desmarcada no Radar ou ative o faturamento no AI Studio."
                    ),
                )
            return SourceResult(source=self.name, jobs=[], error=f"Glassdoor & Indeed (via Gemini Web): {exc}")
