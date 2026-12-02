"""Testes da camada multi-provedor de IA: configuração, pipeline, cota, fallback e estado."""

from __future__ import annotations

import json
import stat
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from job_agent.ai_providers import (
    STATUS_CACHE,
    AIStateStore,
    active_provider_id,
    get_provider,
    provider_status,
    resolve_provider_id,
)
from job_agent.ai_providers.base import AIProviderError
from job_agent.ai_providers.gemini_api import GeminiAPIProvider
from job_agent.ai_providers.prompts import EVALUATE_JOB_SCHEMA, to_gemini_schema
from job_agent.config import AppSettings, load_settings
from job_agent.db import JobDatabase
from job_agent.gemini_client import GeminiAPIError
from job_agent.models import JobAnalysis, RawJob, SourceResult
from job_agent.pipeline import JobSearchPipeline
from job_agent.salary_estimator import estimate_salary
from job_agent.sources.base import JobSource

PROFILE = {
    "name": "Candidata Teste",
    "target_role": "Dev Back-end Python",
    "core_skills": ["Python", "Django"],
    "preferences": {"tracks": ["backend-python"], "target_levels": ["junior"], "enabled_sources": ["fake"]},
}


class _EmptySource(JobSource):
    name = "fake"

    def fetch(self, queries, profile, settings):
        return SourceResult(source="fake", jobs=[])


class _GroundingSource(JobSource):
    name = "gemini_search"

    def __init__(self) -> None:
        self.called = False

    def fetch(self, queries, profile, settings):
        self.called = True
        return SourceResult(source="gemini_search", jobs=[])


class FakeProvider:
    """Provedor de assinatura simulado: conta chamadas e falha quando configurado."""

    id = "claude_cli"
    label = "Claude"
    kind = "cli"
    analysis_source = "claude_cli"
    supports_pdf = False

    def __init__(self, fail_with: Exception | None = None, fail_after: int = 0) -> None:
        self.calls: list[int] = []
        self.fail_with = fail_with
        self.fail_after = fail_after

    def evaluate_job(self, job, profile):
        self.calls.append(int(job["id"]))
        if self.fail_with is not None and len(self.calls) > self.fail_after:
            raise self.fail_with
        return JobAnalysis(match_score=90, analysis_source="claude_cli", summary="ok IA")


class TestSettingsMigration(unittest.TestCase):
    def _load(self, content: str) -> AppSettings:
        with tempfile.TemporaryDirectory() as tmp:
            env = Path(tmp) / ".env"
            env.write_text(content, encoding="utf-8")
            with patch.dict("os.environ", {}, clear=True):
                return load_settings(env)

    def test_only_gemini_key_keeps_gemini_api(self) -> None:
        self.assertEqual(self._load("GEMINI_API_KEY=AIzaChaveTeste123\n").ai_provider, "gemini_api")

    def test_nothing_is_local(self) -> None:
        self.assertEqual(self._load("").ai_provider, "local")

    def test_invalid_provider_is_local(self) -> None:
        self.assertEqual(self._load("AI_PROVIDER=auto\nGEMINI_API_KEY=AIzaChaveTeste123\n").ai_provider, "local")

    def test_claude_fields_and_bounds(self) -> None:
        s = self._load("AI_PROVIDER=claude_cli\nCLAUDE_MODEL=opus\nAI_CLI_MAX_ANALYSES_PER_RUN=7\nAI_CLI_MIN_LOCAL_SCORE=0\n")
        self.assertEqual((s.ai_provider, s.claude_model, s.ai_cli_max_analyses_per_run, s.ai_cli_min_local_score),
                         ("claude_cli", "opus", 7, 0))
        s = self._load("CLAUDE_MODEL=gpt-5\nAI_CLI_MAX_ANALYSES_PER_RUN=500\nAI_CLI_MIN_LOCAL_SCORE=-3\n")
        self.assertEqual((s.claude_model, s.ai_cli_max_analyses_per_run, s.ai_cli_min_local_score), ("haiku", 5, 50))

    def test_public_dict_has_new_fields(self) -> None:
        public = AppSettings(ai_provider="claude_cli", agy_model="gemini-4-neon-medium", codex_model="gpt-5.4-mini").to_public_dict()
        for key in ("ai_provider", "claude_model", "agy_model", "codex_model", "ai_cli_max_analyses_per_run", "ai_cli_min_local_score"):
            self.assertIn(key, public)
        self.assertEqual((public["agy_model"], public["codex_model"]), ("gemini-4-neon-medium", "gpt-5.4-mini"))

    def test_agy_and_codex_models_and_legacy_gemini_cli(self) -> None:
        s = self._load("AI_PROVIDER=agy_cli\nAGY_MODEL=gemini-3.8-flash-medium\nCODEX_MODEL=gpt-5-codex\n")
        self.assertEqual((s.ai_provider, s.agy_model, s.codex_model), ("agy_cli", "gemini-3.8-flash-medium", "gpt-5-codex"))
        bad = self._load("AI_PROVIDER=gemini_cli\nAGY_MODEL=--dangerously-skip-permissions\nCODEX_MODEL=-bad\n")
        self.assertEqual((bad.ai_provider, bad.agy_model, bad.codex_model), ("local", "gemini-4-hydrogen-low", "gpt-5.4-mini"))
        empty = self._load("AI_PROVIDER=agy_cli\nAGY_MODEL=\nCODEX_MODEL=\n")
        self.assertEqual((empty.agy_model, empty.codex_model), ("gemini-4-hydrogen-low", "gpt-5.4-mini"))

    def test_resolution(self) -> None:
        from job_agent.ai_providers.agy_cli import AgyCLIProvider
        from job_agent.ai_providers.codex_cli import CodexCLIProvider

        self.assertIsNone(resolve_provider_id(AppSettings()))
        self.assertEqual(resolve_provider_id(AppSettings(gemini_api_key="AIzaChave123")), "gemini_api")
        self.assertIsNone(resolve_provider_id(AppSettings(ai_provider="gemini_api")))  # sem chave
        self.assertIsNone(resolve_provider_id(AppSettings(ai_provider="gemini_cli")))  # legado cai para local
        self.assertEqual(resolve_provider_id(AppSettings(ai_provider="claude_cli")), "claude_cli")
        self.assertEqual(resolve_provider_id(AppSettings(ai_provider="agy_cli")), "agy_cli")
        self.assertEqual(resolve_provider_id(AppSettings(ai_provider="codex_cli")), "codex_cli")
        self.assertIsInstance(get_provider(AppSettings(gemini_api_key="AIzaChave123")), GeminiAPIProvider)
        self.assertIsInstance(get_provider(AppSettings(ai_provider="agy_cli")), AgyCLIProvider)
        self.assertIsInstance(get_provider(AppSettings(ai_provider="codex_cli")), CodexCLIProvider)

    def test_gemini_schema_unchanged_by_refactor(self) -> None:
        schema = to_gemini_schema(EVALUATE_JOB_SCHEMA)
        self.assertEqual(schema["type"], "OBJECT")
        self.assertNotIn("additionalProperties", json.dumps(schema))
        self.assertEqual(schema["properties"]["salary_estimate"]["properties"]["min"], {"type": "INTEGER"})

    def test_gemini_error_is_provider_error(self) -> None:
        err = GeminiAPIError("x", status_code=429)
        self.assertIsInstance(err, AIProviderError)
        self.assertEqual((err.kind, err.provider, err.stop_batch), ("quota", "gemini_api", True))
        self.assertEqual(GeminiAPIError("x", status_code=503).kind, "unknown")
        self.assertFalse(GeminiAPIError("rede").stop_batch)


class _PipelineCase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.db = JobDatabase(Path(self.tmp.name) / "jobs.db")
        self.db.init_db()
        self.store = AIStateStore(Path(self.tmp.name) / "ai_state.json")

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _add_jobs(self, scores: list[int]) -> list[int]:
        ids = []
        for i, score in enumerate(scores):
            job_id, _ = self.db.upsert_job(
                {
                    "source": "manual",
                    "title": f"Dev Python {i}",
                    "company": f"Empresa {i}",
                    "url": f"https://exemplo.com/vaga/{i}",
                    "match_score": score,
                    "analysis_source": "heuristic",
                }
            )
            ids.append(job_id)
        return ids

    def _pipeline(self, settings: AppSettings, sources=None) -> JobSearchPipeline:
        return JobSearchPipeline(
            self.db, settings, PROFILE, sources=sources or {"fake": _EmptySource()},
            ai_delay_seconds=0, ai_state=self.store,
        )


class TestPipelineWithSubscriptionProvider(_PipelineCase):
    CLAUDE = AppSettings(ai_provider="claude_cli", ai_cli_max_analyses_per_run=2, ai_cli_min_local_score=50)

    def test_limit_and_min_score_and_order(self) -> None:
        ids = self._add_jobs([40, 95, 70, 60, 85])
        fake = FakeProvider()
        with patch("job_agent.pipeline.get_provider", return_value=fake):
            result = self._pipeline(self.CLAUDE).run(selected_sources=["fake"])
        self.assertEqual(fake.calls, [ids[1], ids[4]])  # 95 e 85; 40 fica fora da nota mínima
        self.assertEqual(result["ai_analyzed"], 2)
        self.assertEqual(result["ai_provider"], "claude_cli")
        self.assertEqual(self.db.get_job(ids[1])["analysis_source"], "claude_cli")
        self.assertEqual(self.db.get_job(ids[1])["analysis_label"], "Claude")

    def test_quota_stops_batch_blocks_and_next_run_skips(self) -> None:
        self._add_jobs([90, 80, 70])
        settings = AppSettings(ai_provider="claude_cli", ai_cli_max_analyses_per_run=5)
        fake = FakeProvider(AIProviderError("Cota esgotada", kind="quota", provider="claude_cli"))
        with patch("job_agent.pipeline.get_provider", return_value=fake):
            result = self._pipeline(settings).run(selected_sources=["fake"])
        self.assertEqual(len(fake.calls), 1)
        self.assertEqual(result["status"], "completed_with_warnings")
        self.assertEqual(result["ai_skipped"], 3)
        self.assertIn("Cota do Claude esgotada", result["ai_warning"])
        self.assertIsNotNone(self.store.quota_blocked_until("claude_cli"))

        fake2 = FakeProvider()
        with patch("job_agent.pipeline.get_provider", return_value=fake2):
            result2 = self._pipeline(settings).run(selected_sources=["fake"])
        self.assertEqual(fake2.calls, [], "durante o bloqueio a CLI não é chamada")
        self.assertIn("Cota do Claude esgotada", result2["ai_warning"])

    def test_unexpected_connector_exception_never_fails_run(self) -> None:
        self._add_jobs([90, 80])
        fake = FakeProvider(KeyError("bug no conector"))
        with patch("job_agent.pipeline.get_provider", return_value=fake):
            result = self._pipeline(AppSettings(ai_provider="claude_cli")).run(selected_sources=["fake"])
        self.assertEqual(result["status"], "completed_with_warnings")
        self.assertEqual(len(fake.calls), 2, "erro inesperado não interrompe o lote")
        self.assertEqual(self.db.list_search_runs(limit=1)[0]["status"], "completed_with_warnings")

    def test_not_installed_stops_and_keeps_local_score(self) -> None:
        ids = self._add_jobs([90, 80])
        fake = FakeProvider(AIProviderError("sem claude", kind="not_installed", provider="claude_cli"))
        with patch("job_agent.pipeline.get_provider", return_value=fake):
            result = self._pipeline(AppSettings(ai_provider="claude_cli")).run(selected_sources=["fake"])
        self.assertEqual(len(fake.calls), 1)
        self.assertEqual(result["ai_skipped"], 2)
        self.assertEqual(self.db.get_job(ids[0])["analysis_source"], "heuristic")
        self.assertIsNone(self.store.quota_blocked_until("claude_cli"))

    def test_grounding_source_skipped_with_warning(self) -> None:
        grounding = _GroundingSource()
        sources = {"fake": _EmptySource(), "gemini_search": grounding}
        settings = AppSettings(ai_provider="claude_cli", gemini_api_key="AIzaChave123")
        with patch("job_agent.pipeline.get_provider", return_value=FakeProvider()):
            result = self._pipeline(settings, sources).run(selected_sources=["fake", "gemini_search"])
        self.assertFalse(grounding.called)
        self.assertIn("Busca web com IA", result["ai_warning"])
        self.assertNotIn("gemini_search", result["sources"])

    def test_local_mode_calls_nothing(self) -> None:
        self._add_jobs([90])
        result = self._pipeline(AppSettings(ai_provider="local", gemini_api_key="AIzaChave123")).run(
            selected_sources=["fake"]
        )
        self.assertEqual(result["ai_analyzed"], 0)
        self.assertEqual(result["ai_provider"], "local")

    def test_analyze_single_job_local_and_blocked(self) -> None:
        (job_id,) = self._add_jobs([90])
        with self.assertRaises(AIProviderError) as ctx:
            self._pipeline(AppSettings()).analyze_single_job(job_id)
        self.assertEqual(ctx.exception.kind, "config")

        self.store.block_quota("claude_cli")
        fake = FakeProvider()
        with patch("job_agent.pipeline.get_provider", return_value=fake):
            with self.assertRaises(AIProviderError) as ctx:
                self._pipeline(AppSettings(ai_provider="claude_cli")).analyze_single_job(job_id)
        self.assertEqual(ctx.exception.kind, "quota")
        self.assertEqual(fake.calls, [])

    def test_manual_job_falls_back_to_local_on_any_error(self) -> None:
        fake = FakeProvider(ValueError("bug"))
        with patch("job_agent.pipeline.get_provider", return_value=fake):
            res = self._pipeline(AppSettings(ai_provider="claude_cli")).add_manual_job(
                {"title": "Dev Python", "company": "X", "description": "Python e Django."}
            )
        self.assertEqual(res["job"]["analysis_source"], "heuristic")
        self.assertIn("Falha inesperada", res["ai_error"])


class TestGeminiKeyUsersSeeNoChange(_PipelineCase):
    def test_auto_with_key_still_uses_gemini_api(self) -> None:
        ids = self._add_jobs([30, 20])  # Gemini API não usa a nota mínima das CLIs
        fake_analysis = JobAnalysis(match_score=77, analysis_source="gemini", summary="Gemini")
        settings = AppSettings(gemini_api_key="AIzaChaveTeste123")
        with patch("job_agent.gemini_client.GeminiClient.evaluate_job", return_value=fake_analysis) as mock_eval:
            result = self._pipeline(settings).run(selected_sources=["fake"])
        self.assertEqual(mock_eval.call_count, 2)
        self.assertEqual(result["ai_provider"], "gemini_api")
        self.assertEqual(self.db.get_job(ids[0])["analysis_source"], "gemini")
        self.assertEqual(self.db.get_job(ids[0])["analysis_label"], "Gemini")


class TestStateAndStatus(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "ai_state.json"
        STATUS_CACHE.clear()

    def tearDown(self) -> None:
        STATUS_CACHE.clear()
        self.tmp.cleanup()

    def test_block_is_persisted_0600_and_expires(self) -> None:
        now = [datetime(2026, 11, 27, 12, 0, tzinfo=timezone.utc)]
        store = AIStateStore(self.path, now=lambda: now[0])
        until = store.block_quota("claude_cli")
        self.assertEqual(until, "2026-11-27T13:00:00Z")
        self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600)
        self.assertEqual(AIStateStore(self.path, now=lambda: now[0]).quota_blocked_until("claude_cli"), until)
        now[0] += timedelta(hours=1, seconds=1)
        self.assertIsNone(store.quota_blocked_until("claude_cli"))

    def test_corrupt_state_file_is_ignored(self) -> None:
        self.path.write_text("{lixo", encoding="utf-8")
        self.assertIsNone(AIStateStore(self.path).quota_blocked_until("claude_cli"))

    def test_status_applies_quota_block_and_active_falls_back(self) -> None:
        store = AIStateStore(self.path)
        store.block_quota("claude_cli")
        settings = AppSettings(ai_provider="claude_cli")
        ready = {"id": "claude_cli", "kind": "cli", "state": "ready", "quota_blocked_until": None}
        with patch("job_agent.ai_providers.claude_cli.ClaudeCLIProvider.status", return_value=dict(ready)):
            status = provider_status(settings, "claude_cli", store=store)
        self.assertEqual(status["state"], "quota_exhausted")
        self.assertIsNotNone(status["quota_blocked_until"])
        self.assertEqual(active_provider_id(settings, [status]), "local")

    def test_deep_success_clears_block(self) -> None:
        store = AIStateStore(self.path)
        store.block_quota("claude_cli")
        ready = {"id": "claude_cli", "kind": "cli", "state": "ready", "quota_blocked_until": None}
        with patch("job_agent.ai_providers.claude_cli.ClaudeCLIProvider.status", return_value=dict(ready)):
            status = provider_status(AppSettings(ai_provider="claude_cli"), "claude_cli", deep=True, store=store)
        self.assertEqual(status["state"], "ready")
        self.assertIsNone(store.quota_blocked_until("claude_cli"))

    def test_cli_providers_not_installed(self) -> None:
        for pid in ("agy_cli", "codex_cli"):
            status = provider_status(AppSettings(), pid, which=lambda _n: None, use_cache=False)
            self.assertEqual((status["state"], status["installed"]), ("not_installed", False))
        with self.assertRaises(ValueError):
            provider_status(AppSettings(), "rm -rf")

    def test_status_never_raises(self) -> None:
        with patch("job_agent.ai_providers.claude_cli.ClaudeCLIProvider.status", side_effect=RuntimeError("x")):
            status = provider_status(AppSettings(ai_provider="claude_cli"), "claude_cli", use_cache=False)
        self.assertEqual(status["state"], "unknown")


class TestSalaryAndDbWithNewSources(_PipelineCase):
    def test_claude_salary_estimate_source_ai(self) -> None:
        job = {
            "title": "Dev Python", "company": "Acme", "track": "backend-python", "seniority": "pleno",
            "modality": "remoto", "salary": "", "description": "", "analysis_source": "claude_cli",
            "ai_salary_json": json.dumps({"min": 7000, "max": 9500, "currency": "BRL", "regime": "clt"}),
        }
        info = estimate_salary(job)
        self.assertEqual((info["source"], info["ai_provider"], info["source_label"]),
                         ("ai", "claude_cli", "Estimativa Claude"))
        usd = dict(job, ai_salary_json=json.dumps({"min": 3000, "max": 5000, "currency": "USD"}))
        self.assertNotEqual(estimate_salary(usd)["source"], "ai", "moeda × modalidade continua valendo")
        agy_job = dict(job, analysis_source="agy_cli")
        agy_info = estimate_salary(agy_job)
        self.assertEqual(
            (agy_info["source"], agy_info["ai_provider"], agy_info["source_label"]),
            ("ai", "agy_cli", "Estimativa Gemini (assinatura)"),
        )

    def test_db_preserves_any_ai_analysis_and_counts_it(self) -> None:
        (job_id,) = self._add_jobs([60])
        self.db.update_job_analysis(job_id, JobAnalysis(match_score=88, analysis_source="claude_cli", summary="IA"))
        self.db.upsert_job({"source": "manual", "title": "Dev Python 0", "company": "Empresa 0",
                            "url": "https://exemplo.com/vaga/0", "match_score": 10, "analysis_source": "heuristic"})
        saved = self.db.get_job(job_id)
        self.assertEqual((saved["analysis_source"], saved["match_score"]), ("claude_cli", 88))
        self.assertEqual(self.db.get_jobs_pending_ai(limit=10), [])
        stats = self.db.get_stats()
        self.assertEqual((stats["ai_analyzed"], stats["gemini_analyzed"], stats["heuristic_only"]), (1, 0, 0))


if __name__ == "__main__":
    unittest.main()


class TestAgySubscriptionLabel(unittest.TestCase):
    """agy_cli aparece como "Gemini (assinatura)" em todo texto visível; gemini_api continua "Gemini"."""

    def test_labels_everywhere(self) -> None:
        from job_agent.ai_providers import PROVIDER_LABELS, fallback_warning
        from job_agent.ai_providers.agy_cli import AgyCLIProvider
        from job_agent.models import ANALYSIS_LABELS, analysis_label

        self.assertEqual(PROVIDER_LABELS["agy_cli"], "Gemini (assinatura)")
        self.assertEqual(PROVIDER_LABELS["gemini_api"], "Gemini")
        self.assertEqual(ANALYSIS_LABELS["agy_cli"], "Gemini (assinatura)")
        self.assertEqual(analysis_label("agy_cli"), "Gemini (assinatura)")
        self.assertEqual(analysis_label("gemini"), "Gemini")
        self.assertEqual(AgyCLIProvider.label, "Gemini (assinatura)")
        label = PROVIDER_LABELS["agy_cli"]
        self.assertEqual(fallback_warning(AIProviderError("x", kind="quota"), label, "o pacote local"),
                         "Cota do Gemini (assinatura) esgotada; usei o pacote local.")
        self.assertEqual(fallback_warning(AIProviderError("x", kind="timeout"), label, "a leitura local"),
                         "O Gemini (assinatura) não respondeu a tempo; usei a leitura local.")
