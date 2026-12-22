"""LinkedIn fica desligado por padrão e só entra na busca quando a pessoa liga de propósito."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from job_agent.ai_providers import AIStateStore
from job_agent.config import AppSettings
from job_agent.db import JobDatabase
from job_agent.models import SourceResult
from job_agent.pipeline import DEFAULT_SOURCES, OPT_IN_SOURCES, JobSearchPipeline
from job_agent.sources import SOURCE_REGISTRY
from job_agent.sources.base import JobSource


class _CountingSource(JobSource):
    def __init__(self, name: str) -> None:
        self.name = name
        self.calls = 0

    def fetch(self, queries, profile, settings):
        self.calls += 1
        return SourceResult(source=self.name, jobs=[])


def _profile(enabled_sources: list[str] | None = None) -> dict:
    prefs: dict = {"tracks": ["backend-python"], "target_levels": ["junior"], "min_keyword_score": 0}
    if enabled_sources is not None:
        prefs["enabled_sources"] = enabled_sources
    return {"name": "Candidata Teste", "core_skills": ["Python"], "preferences": prefs}


class TestDefaultSources(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.db = JobDatabase(Path(self.tmp.name) / "jobs.db")
        self.db.init_db()
        self.store = AIStateStore(Path(self.tmp.name) / "ai_state.json")
        self.fakes = {name: _CountingSource(name) for name in (*DEFAULT_SOURCES, *OPT_IN_SOURCES)}

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _run(self, profile: dict, selected: list[str] | None = None) -> dict:
        pipeline = JobSearchPipeline(
            self.db,
            AppSettings(ai_provider="local"),
            profile,
            sources=self.fakes,
            ai_delay_seconds=0,
            ai_state=self.store,
        )
        return pipeline.run(selected_sources=selected, use_ai=False)

    def test_linkedin_is_opt_in_and_still_registered(self) -> None:
        self.assertIn("linkedin", OPT_IN_SOURCES)
        self.assertNotIn("linkedin", DEFAULT_SOURCES)
        self.assertIn("linkedin", SOURCE_REGISTRY)
        for name in DEFAULT_SOURCES:
            self.assertIn(name, SOURCE_REGISTRY)

    def test_default_run_skips_linkedin(self) -> None:
        summary = self._run(_profile())
        self.assertNotIn("linkedin", summary["sources"])
        self.assertEqual(self.fakes["linkedin"].calls, 0)
        self.assertEqual(self.fakes["gupy"].calls, 1)

    def test_profile_can_enable_linkedin(self) -> None:
        summary = self._run(_profile(["linkedin", "gupy"]))
        self.assertEqual(summary["sources"], ["linkedin", "gupy"])
        self.assertEqual(self.fakes["linkedin"].calls, 1)

    def test_explicit_selection_can_enable_linkedin(self) -> None:
        summary = self._run(_profile(), selected=["linkedin"])
        self.assertEqual(summary["sources"], ["linkedin"])
        self.assertEqual(self.fakes["linkedin"].calls, 1)


if __name__ == "__main__":
    unittest.main()
