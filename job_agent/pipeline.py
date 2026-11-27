"""Orquestração do pipeline de coleta, filtragem, persistência e análise por IA."""

from __future__ import annotations

import time
from typing import Any

from job_agent.config import AppSettings, redact_secrets
from job_agent.db import JobDatabase, normalize_url
from job_agent.filters import evaluate_filters, extract_salary, extract_tags
from job_agent.gemini_client import GeminiAPIError, GeminiClient
from job_agent.models import VALID_MODALITIES, RawJob
from job_agent.profile_prefs import resolve_preferences
from job_agent.scorer import heuristic_analyze
from job_agent.sources import SOURCE_REGISTRY
from job_agent.sources.base import JobSource
from job_agent.tracks import resolve_tracks


class JobSearchPipeline:
    """Coordena fontes, filtros, deduplicação SQLite e avaliação com Gemini."""

    def __init__(
        self,
        db: JobDatabase,
        settings: AppSettings,
        profile: dict[str, Any],
        sources: dict[str, JobSource] | None = None,
        ai_delay_seconds: float = 1.5,
    ) -> None:
        self.db = db
        self.settings = settings
        self.profile = profile
        self.ai_delay_seconds = ai_delay_seconds
        self.sources: dict[str, JobSource] = sources or {
            name: cls() for name, cls in SOURCE_REGISTRY.items()
        }

    def run(
        self,
        selected_sources: list[str] | None = None,
        use_ai: bool = True,
    ) -> dict[str, Any]:
        """Executa uma rodada completa de busca e análise de vagas."""
        prefs = self.profile.get("preferences") or {}
        default_sources = prefs.get("enabled_sources") or [
            "linkedin",
            "programathor",
            "vagas_com",
            "gupy",
            "github",
            "catho",
            "geekhunter",
            "remotar",
            "99jobs",
        ]
        requested = selected_sources if selected_sources is not None else list(default_sources)

        active_sources: list[str] = []
        seen_sources: set[str] = set()
        for src in requested:
            if src not in self.sources or src in seen_sources:
                continue
            if src == "gemini_search" and not self.settings.gemini_api_key and selected_sources is None:
                # Se não houver chave configurada na execução padrão, ignora gemini_search silenciosamente
                continue
            seen_sources.add(src)
            active_sources.append(src)

        if selected_sources is not None and not active_sources:
            raise ValueError("Nenhuma fonte de busca válida foi informada.")

        if not active_sources:
            active_sources = [
                "linkedin",
                "programathor",
                "vagas_com",
                "gupy",
                "github",
                "catho",
                "geekhunter",
                "remotar",
                "99jobs",
            ]

        if (
            selected_sources is None
            and use_ai
            and self.settings.gemini_api_key
            and "gemini_search" in self.sources
            and "gemini_search" not in active_sources
        ):
            active_sources.append("gemini_search")

        def _redact(msg: str) -> str:
            return redact_secrets(
                msg, self.settings.gemini_api_key, self.settings.github_token
            )

        run_id = self.db.create_search_run(active_sources)
        queries: list[str] = []  # vazio: cada fonte monta o plano com termos do perfil + trilhas
        min_keyword_score = int(prefs.get("min_keyword_score", 25))

        total_fetched = 0
        filtered_out = 0
        new_jobs = 0
        updated_jobs = 0
        ai_analyzed = 0
        errors: list[str] = []
        candidate_job_ids: list[int] = []

        try:
            for src_name in active_sources:
                source_obj = self.sources[src_name]
                try:
                    result = source_obj.fetch(queries, self.profile, self.settings)
                except Exception as exc:  # noqa: BLE001 - isola falha de uma fonte
                    errors.append(_redact(f"{src_name}: {exc}"))
                    continue

                if result.error:
                    errors.append(_redact(result.error))

                for raw_job in result.jobs:
                    total_fetched += 1
                    accepted, _reason, meta = evaluate_filters(raw_job, prefs)
                    if not accepted:
                        filtered_out += 1
                        continue

                    base_payload = {
                        "source": raw_job.source,
                        "title": raw_job.title,
                        "company": raw_job.company,
                        "url": raw_job.url,
                        "location": meta["location"],
                        "modality": meta["modality"],
                        "seniority": meta["seniority"],
                        "salary": meta["salary"],
                        "description": raw_job.description,
                        "tags": meta["tags"],
                        "published_at": raw_job.published_at,
                    }
                    heuristic = heuristic_analyze(base_payload, self.profile)
                    if heuristic.match_score < min_keyword_score and raw_job.source != "gemini_search":
                        filtered_out += 1
                        continue

                    base_payload.update(
                        {
                            "match_score": heuristic.match_score,
                            "analysis_source": heuristic.analysis_source,
                            "ai_summary": heuristic.summary,
                            "ai_strengths": heuristic.strengths,
                            "ai_gaps": heuristic.gaps,
                            "ai_cv_tips": heuristic.cv_tips,
                            "ai_pitch": heuristic.pitch,
                            "track": heuristic.track,
                        }
                    )
                    job_id, is_new = self.db.upsert_job(base_payload)
                    if is_new:
                        new_jobs += 1
                    else:
                        updated_jobs += 1
                    if job_id not in candidate_job_ids:
                        candidate_job_ids.append(job_id)

            if use_ai and self.settings.gemini_api_key:
                client = GeminiClient(
                    api_key=self.settings.gemini_api_key,
                    model=self.settings.gemini_model,
                )
                pending = self.db.get_jobs_pending_ai(
                    limit=self.settings.max_ai_analyses_per_run
                )
                for idx, job_dict in enumerate(pending):
                    if idx > 0 and self.ai_delay_seconds > 0:
                        time.sleep(self.ai_delay_seconds)
                    try:
                        analysis = client.evaluate_job(job_dict, self.profile)
                        self.db.update_job_analysis(int(job_dict["id"]), analysis)
                        ai_analyzed += 1
                    except GeminiAPIError as exc:
                        errors.append(_redact(f"Gemini (vaga #{job_dict['id']}): {exc}"))
                        if exc.status_code in (401, 403, 429):
                            break

        except Exception as exc:
            # Nunca deixa a execução presa em "running" no histórico
            errors.append(_redact(f"Falha inesperada na execução: {exc}"))
            self.db.finish_search_run(
                run_id=run_id,
                status="failed",
                total_fetched=total_fetched,
                filtered_out=filtered_out,
                new_jobs=new_jobs,
                updated_jobs=updated_jobs,
                ai_analyzed=ai_analyzed,
                errors=errors,
            )
            raise

        final_status = "completed" if not errors else "completed_with_warnings"
        self.db.finish_search_run(
            run_id=run_id,
            status=final_status,
            total_fetched=total_fetched,
            filtered_out=filtered_out,
            new_jobs=new_jobs,
            updated_jobs=updated_jobs,
            ai_analyzed=ai_analyzed,
            errors=errors,
        )

        return {
            "run_id": run_id,
            "status": final_status,
            "sources": active_sources,
            "total_fetched": total_fetched,
            "filtered_out": filtered_out,
            "new_jobs": new_jobs,
            "updated_jobs": updated_jobs,
            "ai_analyzed": ai_analyzed,
            "errors": errors,
        }

    def analyze_single_job(self, job_id: int) -> dict[str, Any]:
        """Executa avaliação Gemini sob demanda para uma vaga específica."""
        job = self.db.get_job(job_id)
        if not job:
            raise KeyError(f"Vaga #{job_id} não encontrada.")
        if not self.settings.gemini_api_key:
            raise GeminiAPIError(
                "Configure sua GEMINI_API_KEY na aba Configurações para usar a análise com IA."
            )

        client = GeminiClient(
            api_key=self.settings.gemini_api_key,
            model=self.settings.gemini_model,
        )
        analysis = client.evaluate_job(job, self.profile)
        self.db.update_job_analysis(job_id, analysis)
        updated = self.db.get_job(job_id)
        assert updated is not None
        return updated

    def add_manual_job(
        self, payload: dict[str, Any], run_ai: bool = True
    ) -> dict[str, Any]:
        """Cadastra uma vaga colada manualmente (ex.: LinkedIn) e avalia imediatamente."""
        title = str(payload.get("title") or "").strip()
        company = str(payload.get("company") or "").strip()
        description = str(payload.get("description") or "").strip()
        if not title or not company or not description:
            raise ValueError("Título, empresa e descrição são obrigatórios.")

        url = str(payload.get("url") or "").strip()
        if url and not normalize_url(url):
            raise ValueError("URL da vaga inválida. Informe um endereço http:// ou https://.")
        location = str(payload.get("location") or "").strip()
        modality = str(payload.get("modality") or "remoto").strip()
        if modality not in VALID_MODALITIES:
            modality = "nao_informado"
        seniority = str(payload.get("seniority") or "junior").strip()
        salary = str(payload.get("salary") or "").strip() or extract_salary(
            description, require_context=True
        )
        tracks = resolve_tracks(resolve_preferences(self.profile.get("preferences")).tracks)
        tags = extract_tags(f"{title}\n{description}", tracks)

        if not location:
            if modality == "remoto":
                location = "Remoto (Brasil)"
            elif modality == "remoto_internacional":
                location = "Remoto (Internacional)"

        raw = RawJob(
            source="manual",
            title=title,
            company=company,
            url=url,
            location=location,
            modality_hint=modality,
            seniority_hint=seniority,
            salary=salary,
            description=description,
        )
        job_dict = {
            "source": raw.source,
            "title": raw.title,
            "company": raw.company,
            "url": raw.url,
            "location": raw.location,
            "modality": modality,
            "seniority": seniority,
            "salary": raw.salary,
            "description": raw.description,
            "tags": tags,
            "published_at": str(payload.get("published_at") or "").strip(),
        }

        heuristic = heuristic_analyze(job_dict, self.profile)
        job_dict.update(
            {
                "match_score": heuristic.match_score,
                "analysis_source": heuristic.analysis_source,
                "ai_summary": heuristic.summary,
                "ai_strengths": heuristic.strengths,
                "ai_gaps": heuristic.gaps,
                "ai_cv_tips": heuristic.cv_tips,
                "ai_pitch": heuristic.pitch,
                "track": heuristic.track,
            }
        )
        job_id, _ = self.db.upsert_job(job_dict)

        ai_error = ""
        if run_ai and self.settings.gemini_api_key:
            try:
                saved = self.analyze_single_job(job_id)
                return {"job": saved, "ai_error": ""}
            except GeminiAPIError as exc:
                ai_error = str(exc)

        saved = self.db.get_job(job_id)
        assert saved is not None
        return {"job": saved, "ai_error": ai_error}

    def prune_outdated_new_jobs(self) -> dict[str, int]:
        """Reavalia vagas com status 'nova' contra os filtros atuais e remove incompatíveis."""
        prefs = self.profile.get("preferences") or {}
        min_keyword_score = int(prefs.get("min_keyword_score", 25))
        nova_jobs = self.db.list_jobs(status="nova", limit=1000)

        checked = len(nova_jobs)
        removed = 0
        kept = 0

        for job in nova_jobs:
            if job.get("source") == "manual":
                kept += 1
                continue

            modality = job.get("modality") or ""
            is_remote_hint: bool | None = True if modality in ("remoto", "remoto_internacional") else None
            modality_hint = "remoto" if is_remote_hint else ""
            if modality in ("hibrido", "presencial"):
                modality_hint = modality

            raw = RawJob(
                source=str(job.get("source") or ""),
                title=str(job.get("title") or ""),
                company=str(job.get("company") or ""),
                url=str(job.get("url") or ""),
                location=str(job.get("location") or ""),
                is_remote_hint=is_remote_hint,
                modality_hint=modality_hint,
                description=str(job.get("description") or ""),
                published_at=str(job.get("published_at") or ""),
            )
            accepted, _reason, meta = evaluate_filters(raw, prefs)
            if not accepted:
                self.db.delete_job(int(job["id"]))
                removed += 1
                continue

            heuristic = heuristic_analyze(
                {
                    **job,
                    "seniority": meta["seniority"],
                    "modality": meta["modality"],
                },
                self.profile,
            )
            if heuristic.match_score < min_keyword_score and job.get("source") != "gemini_search":
                self.db.delete_job(int(job["id"]))
                removed += 1
                continue

            if job.get("analysis_source") != "gemini":
                self.db.update_job_analysis(int(job["id"]), heuristic)
            kept += 1

        return {"checked": checked, "removed": removed, "kept": kept}
