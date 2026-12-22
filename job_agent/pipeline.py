"""Orquestração do pipeline de coleta, filtragem, persistência e análise por IA."""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

from job_agent.cancellation import cancel_scope
from job_agent.config import AppSettings, redact_secrets
from job_agent.db import JobDatabase, normalize_url
from job_agent.filters import evaluate_filters, extract_salary, extract_tags
from job_agent.ai_providers import (
    CLI_PROVIDER_IDS,
    PROVIDER_LABELS,
    AIProviderError,
    cached_unavailable_error,
    AIStateStore,
    get_provider,
    resolve_provider_id,
    state_store_for,
)
from job_agent.gemini_client import GeminiAPIError, GeminiClient  # noqa: F401 - compat (patches de testes)
from job_agent.models import VALID_MODALITIES, RawJob, is_ai_analysis
from job_agent.profile_prefs import resolve_preferences
from job_agent.scorer import heuristic_analyze
from job_agent.sources import SOURCE_REGISTRY
from job_agent.sources.base import JobSource
from job_agent.tracks import resolve_tracks


def cancelled_summary_message(new_jobs: int, ai_analyzed: int) -> str:
    """Mensagem PT-BR do resultado de uma busca cancelada (números já salvos)."""
    vagas = "1 vaga nova salva" if new_jobs == 1 else f"{new_jobs} vagas novas salvas"
    analisadas = "1 analisada com IA" if ai_analyzed == 1 else f"{ai_analyzed} analisadas com IA"
    return f"Busca cancelada. {vagas}, {analisadas}."


# Fontes usadas quando o perfil não define `enabled_sources` e nenhuma fonte é pedida.
# O LinkedIn fica de fora: a coleta usa a API pública de visitante, que pode ir contra os
# termos de uso do site e quebra quando ele muda. Para usar, ative a fonte de propósito
# (botão na tela de busca, `--sources linkedin` na CLI ou `enabled_sources` no perfil, lido pela CLI).
OPT_IN_SOURCES: tuple[str, ...] = ("linkedin",)
DEFAULT_SOURCES: tuple[str, ...] = (
    "programathor",
    "vagas_com",
    "gupy",
    "github",
    "catho",
    "geekhunter",
    "remotar",
    "99jobs",
)


class JobSearchPipeline:
    """Coordena fontes, filtros, deduplicação SQLite e avaliação com Gemini."""

    def __init__(
        self,
        db: JobDatabase,
        settings: AppSettings,
        profile: dict[str, Any],
        sources: dict[str, JobSource] | None = None,
        ai_delay_seconds: float = 1.5,
        ai_state: AIStateStore | None = None,
    ) -> None:
        self.db = db
        self.settings = settings
        self.profile = profile
        self.ai_delay_seconds = ai_delay_seconds
        self.ai_state = ai_state or state_store_for(Path(db.db_path).parent)
        self.sources: dict[str, JobSource] = sources or {
            name: cls() for name, cls in SOURCE_REGISTRY.items()
        }

    def run(
        self,
        selected_sources: list[str] | None = None,
        use_ai: bool = True,
        cancel_event: threading.Event | None = None,
    ) -> dict[str, Any]:
        """Executa uma rodada completa de busca e análise de vagas.

        `cancel_event` (opcional) interrompe de forma cooperativa: entre fontes, antes de cada
        requisição HTTP das fontes e antes de cada vaga do lote de IA (CLI em andamento é morta).
        O que já foi salvo permanece; o registro da execução termina com status `cancelled`.
        """
        cancel = cancel_event or threading.Event()
        with cancel_scope(cancel):
            return self._run(selected_sources, use_ai, cancel)

    def _run(
        self,
        selected_sources: list[str] | None,
        use_ai: bool,
        cancel: threading.Event,
    ) -> dict[str, Any]:
        prefs = self.profile.get("preferences") or {}
        default_sources = prefs.get("enabled_sources") or list(DEFAULT_SOURCES)
        requested = selected_sources if selected_sources is not None else list(default_sources)

        provider_id = resolve_provider_id(self.settings)
        # Busca web com IA (grounding) só existe na Gemini API: com outro provedor, a fonte é pulada.
        grounding_allowed = provider_id == "gemini_api"
        ai_warnings: list[str] = []

        active_sources: list[str] = []
        seen_sources: set[str] = set()
        for src in requested:
            if src not in self.sources or src in seen_sources:
                continue
            if src == "gemini_search" and not grounding_allowed:
                if self.settings.gemini_api_key or selected_sources is not None:
                    ai_warnings.append(
                        "Busca web com IA (Glassdoor & Indeed) só funciona com a Gemini API escolhida "
                        "como provedor; essa fonte foi pulada."
                    )
                # Sem chave na execução padrão: ignora gemini_search silenciosamente (comportamento antigo)
                continue
            seen_sources.add(src)
            active_sources.append(src)

        if selected_sources is not None and not active_sources:
            raise ValueError("Nenhuma fonte de busca válida foi informada.")

        if not active_sources:
            active_sources = list(DEFAULT_SOURCES)

        if (
            selected_sources is None
            and use_ai
            and grounding_allowed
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
        ai_skipped = 0

        try:
            for src_name in active_sources:
                if cancel.is_set():
                    break
                source_obj = self.sources[src_name]
                try:
                    result = source_obj.fetch(queries, self.profile, self.settings)
                except Exception as exc:  # noqa: BLE001 - isola falha de uma fonte
                    if not cancel.is_set():
                        errors.append(_redact(f"{src_name}: {exc}"))
                    continue

                # Fonte interrompida pelo cancelamento: o erro é esperado; as vagas já lidas são salvas.
                if result.error and not cancel.is_set():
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

            if use_ai and provider_id is not None and not cancel.is_set():
                ai_analyzed, ai_skipped = self._run_ai_batch(errors, ai_warnings, _redact, cancel)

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

        cancelled = cancel.is_set()
        if cancelled:
            final_status = "cancelled"
        else:
            final_status = "completed" if not (errors or ai_warnings) else "completed_with_warnings"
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
            "ai_provider": provider_id if (use_ai and provider_id) else "local",
            "ai_warning": " ".join(dict.fromkeys(ai_warnings)),
            "ai_skipped": ai_skipped,
            "cancelled": cancelled,
            "message": cancelled_summary_message(new_jobs, ai_analyzed) if cancelled else "",
        }

    def _run_ai_batch(
        self,
        errors: list[str],
        warnings: list[str],
        redact,
        cancel: threading.Event | None = None,
    ) -> tuple[int, int]:
        """Analisa com IA as vagas de maior nota local. Nenhuma falha aqui derruba a execução."""
        cancel = cancel or threading.Event()
        provider = get_provider(self.settings, batch=True)
        if provider is None:
            return 0, 0
        label = PROVIDER_LABELS.get(provider.id, provider.id)
        is_cli = provider.id in CLI_PROVIDER_IDS

        if is_cli:
            pending = self.db.get_jobs_pending_ai(
                limit=self.settings.ai_cli_max_analyses_per_run,
                min_score=self.settings.ai_cli_min_local_score,
            )
            blocked_until = self.ai_state.quota_blocked_until(provider.id)
            if blocked_until:
                if pending:
                    warnings.append(
                        f"Cota do {label} esgotada; {len(pending)} vaga(s) ficaram com a nota local. "
                        "Tento de novo em ~1 h."
                    )
                return 0, len(pending)
        else:
            pending = self.db.get_jobs_pending_ai(limit=self.settings.max_ai_analyses_per_run)

        analyzed = 0
        fallback_warning_added = False

        def _record_model_fallback() -> None:
            nonlocal fallback_warning_added
            fb_warn = getattr(provider, "model_fallback_warning", "")
            if fb_warn and not fallback_warning_added:
                warnings.append(fb_warn)
                fallback_warning_added = True

        for idx, job_dict in enumerate(pending):
            if idx > 0 and self.ai_delay_seconds > 0:
                cancel.wait(self.ai_delay_seconds)
            if cancel.is_set():
                _record_model_fallback()
                return analyzed, len(pending) - idx
            try:
                analysis = provider.evaluate_job(job_dict, self.profile)
                self.db.update_job_analysis(int(job_dict["id"]), analysis)
                analyzed += 1
                _record_model_fallback()
            except AIProviderError as exc:
                _record_model_fallback()
                if exc.kind == "cancelled" or cancel.is_set():
                    return analyzed, len(pending) - idx
                errors.append(redact(f"{label} (vaga #{job_dict['id']}): {exc}"))
                if exc.kind == "quota" and is_cli:
                    self.ai_state.block_quota(provider.id)
                if exc.stop_batch:
                    remaining = len(pending) - idx
                    if exc.kind == "quota":
                        warnings.append(
                            f"Cota do {label} esgotada; {remaining} vaga(s) ficaram com a nota local. "
                            "Tento de novo em ~1 h."
                        )
                    elif exc.kind == "timeout":
                        warnings.append(
                            f"O {label} não respondeu a tempo; as demais vagas ficaram na análise local."
                        )
                    else:
                        warnings.append(
                            f"A análise com {label} parou: {exc} {remaining} vaga(s) ficaram com a nota local."
                        )
                    return analyzed, remaining
            except Exception as exc:  # noqa: BLE001 - conector com bug não pode falhar a execução
                errors.append(redact(f"{label} (vaga #{job_dict['id']}): falha inesperada ({type(exc).__name__})."))
        _record_model_fallback()
        return analyzed, 0

    def analyze_single_job(self, job_id: int) -> dict[str, Any]:
        """Avaliação com IA sob demanda para uma vaga (não conta no limite por busca)."""
        job = self.db.get_job(job_id)
        if not job:
            raise KeyError(f"Vaga #{job_id} não encontrada.")
        provider = get_provider(self.settings)
        if provider is None:
            raise AIProviderError(
                "Escolha um provedor de IA em Ajustes (Gemini com chave ou Claude pela assinatura) "
                "para usar a análise com IA.",
                kind="config",
            )
        label = PROVIDER_LABELS.get(provider.id, provider.id)
        if provider.id in CLI_PROVIDER_IDS and self.ai_state.quota_blocked_until(provider.id):
            raise AIProviderError(
                f"Cota do {label} esgotada; tente de novo em ~1 h.", kind="quota", provider=provider.id
            )
        if provider.id in CLI_PROVIDER_IDS:
            unavailable = cached_unavailable_error(provider, label)
            if unavailable is not None:  # status em cache: CLI ausente ou sem login, nem executa
                raise unavailable
        try:
            analysis = provider.evaluate_job(job, self.profile)
        except AIProviderError as exc:
            if exc.kind == "quota" and provider.id in CLI_PROVIDER_IDS:
                self.ai_state.block_quota(provider.id)
            if not exc.provider:
                exc.provider = provider.id
            raise
        except Exception as exc:  # noqa: BLE001
            raise AIProviderError(
                f"Falha inesperada na análise com {label} ({type(exc).__name__}).",
                kind="unknown",
                provider=provider.id,
            ) from exc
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
        if run_ai and resolve_provider_id(self.settings) is not None:
            try:
                saved = self.analyze_single_job(job_id)
                return {"job": saved, "ai_error": ""}
            except AIProviderError as exc:
                ai_error = str(exc)
            except Exception as exc:  # noqa: BLE001 - a vaga já foi salva com a nota local
                ai_error = f"Falha inesperada na análise com IA ({type(exc).__name__})."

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

            if not is_ai_analysis(job.get("analysis_source")):
                self.db.update_job_analysis(int(job["id"]), heuristic)
            kept += 1

        return {"checked": checked, "removed": removed, "kept": kept}
