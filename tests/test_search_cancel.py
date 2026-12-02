"""Cancelamento cooperativo da busca: pipeline, CLI de IA, fontes HTTP e rota POST /api/search/cancel."""

from __future__ import annotations

import json
import os
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest.mock import patch

from job_agent.ai_providers import AIStateStore
from job_agent.ai_providers import cli_runner
from job_agent.ai_providers.base import AIProviderError
from job_agent.ai_providers.cli_runner import run_cli
from job_agent.cancellation import cancel_scope, current_cancel_event, is_cancelled
from job_agent.config import AppSettings, load_profile, save_profile
from job_agent.db import JobDatabase
from job_agent.gemini_client import GeminiClient
from job_agent.models import JobAnalysis, RawJob, SourceResult
from job_agent.pipeline import JobSearchPipeline, cancelled_summary_message
from job_agent.sources.base import JobSource, SourceCancelledError, http_get_text
from job_agent.web.server import WebAppContext, create_server

PROFILE_FIXTURE = Path(__file__).resolve().parent / "fixtures" / "profile.json"

PROFILE = {
    "name": "Candidata Teste",
    "target_role": "Dev Back-end Python",
    "core_skills": ["Python", "Django"],
    "preferences": {
        "tracks": ["backend-python"],
        "target_levels": ["junior"],
        "enabled_sources": ["a", "b"],
        "min_keyword_score": 0,
    },
}


def _raw_job(source: str, idx: int) -> RawJob:
    return RawJob(
        source=source,
        title=f"Desenvolvedor Back-end Python Júnior {source}{idx}",
        company=f"Empresa {source}{idx}",
        url=f"https://exemplo.com/{source}/vaga/{idx}",
        location="Remoto",
        is_remote_hint=True,
        modality_hint="remoto",
        seniority_hint="junior",
        description="Vaga para desenvolvedor Python com Django, APIs REST e PostgreSQL.",
    )


class _CancellingSource(JobSource):
    """Devolve vagas e pede o cancelamento (simula o clique durante a coleta desta fonte)."""

    def __init__(self, name: str, event: threading.Event, count: int = 2) -> None:
        self.name = name
        self.event = event
        self.count = count
        self.calls = 0

    def fetch(self, queries, profile, settings):
        self.calls += 1
        self.event.set()
        return SourceResult(
            source=self.name,
            jobs=[_raw_job(self.name, i) for i in range(self.count)],
            error="Busca cancelada.",  # erro esperado da fonte interrompida: não vira erro da execução
        )


class _CountingSource(JobSource):
    def __init__(self, name: str) -> None:
        self.name = name
        self.calls = 0

    def fetch(self, queries, profile, settings):
        self.calls += 1
        return SourceResult(source=self.name, jobs=[_raw_job(self.name, 0)])


def _pid_alive(pid: int) -> bool:
    """Processo ainda rodando (zumbi ou ausente contam como encerrado)."""
    try:
        with open(f"/proc/{pid}/stat", encoding="utf-8") as fh:
            state = fh.read().rsplit(")", 1)[1].split()[0]
    except (OSError, IndexError):
        return False
    return state != "Z"


def _pid_exists(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


class _PipelineBase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.db = JobDatabase(Path(self.tmp.name) / "jobs.db")
        self.db.init_db()
        self.store = AIStateStore(Path(self.tmp.name) / "ai_state.json")

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _pipeline(self, sources, settings: AppSettings | None = None) -> JobSearchPipeline:
        return JobSearchPipeline(
            self.db,
            settings or AppSettings(ai_provider="local"),
            PROFILE,
            sources=sources,
            ai_delay_seconds=0,
            ai_state=self.store,
        )


class TestCancelBetweenSources(_PipelineBase):
    def test_stops_before_next_source_and_keeps_collected_jobs(self) -> None:
        event = threading.Event()
        first = _CancellingSource("a", event)
        second = _CountingSource("b")
        result = self._pipeline({"a": first, "b": second}).run(
            selected_sources=["a", "b"], use_ai=False, cancel_event=event
        )
        self.assertEqual((first.calls, second.calls), (1, 0))
        self.assertTrue(result["cancelled"])
        self.assertEqual(result["status"], "cancelled")
        self.assertEqual(result["new_jobs"], 2)
        self.assertEqual(result["errors"], [])
        self.assertEqual(result["message"], "Busca cancelada. 2 vagas novas salvas, 0 analisadas com IA.")
        self.assertEqual(len(self.db.list_jobs()), 2)
        run = self.db.list_search_runs(limit=1)[0]
        self.assertEqual(run["status"], "cancelled")
        self.assertEqual(run["new_jobs"], 2)
        self.assertTrue(run["finished_at"])

    def test_already_cancelled_collects_nothing(self) -> None:
        event = threading.Event()
        event.set()
        src = _CountingSource("a")
        result = self._pipeline({"a": src}).run(selected_sources=["a"], use_ai=False, cancel_event=event)
        self.assertEqual(src.calls, 0)
        self.assertTrue(result["cancelled"])
        self.assertEqual(result["new_jobs"], 0)

    def test_normal_run_reports_not_cancelled(self) -> None:
        result = self._pipeline({"a": _CountingSource("a")}).run(selected_sources=["a"], use_ai=False)
        self.assertFalse(result["cancelled"])
        self.assertEqual(result["message"], "")
        self.assertNotEqual(result["status"], "cancelled")

    def test_summary_message_singular_plural(self) -> None:
        self.assertEqual(
            cancelled_summary_message(12, 3), "Busca cancelada. 12 vagas novas salvas, 3 analisadas com IA."
        )
        self.assertEqual(
            cancelled_summary_message(1, 1), "Busca cancelada. 1 vaga nova salva, 1 analisada com IA."
        )


class TestCancelScopeHelpers(unittest.TestCase):
    def test_scope_is_per_thread_and_restored(self) -> None:
        event = threading.Event()
        seen: list[object] = []
        with cancel_scope(event):
            self.assertIs(current_cancel_event(), event)
            t = threading.Thread(target=lambda: seen.append(current_cancel_event()))
            t.start()
            t.join()
        self.assertEqual(seen, [None])
        self.assertIsNone(current_cancel_event())
        self.assertFalse(is_cancelled())

    def test_http_get_does_not_open_new_request_after_cancel(self) -> None:
        event = threading.Event()
        event.set()
        with patch("job_agent.sources.base.build_safe_opener") as opener, cancel_scope(event):
            with self.assertRaises(SourceCancelledError):
                http_get_text("https://exemplo.com/vagas")
        opener.assert_not_called()

    def test_gemini_client_stops_before_request(self) -> None:
        event = threading.Event()
        event.set()
        client = GeminiClient(api_key="AIzaChaveTeste123", model="gemini-3.5-flash-lite", max_retries=2)
        with patch("urllib.request.urlopen") as urlopen, cancel_scope(event):
            with self.assertRaises(AIProviderError) as ctx:
                client._generate_content_with_fallback({"contents": []})
        self.assertEqual(ctx.exception.kind, "cancelled")
        self.assertTrue(ctx.exception.stop_batch)
        urlopen.assert_not_called()

    def test_run_cli_does_not_spawn_when_already_cancelled(self) -> None:
        event = threading.Event()
        event.set()
        with patch("job_agent.ai_providers.cli_runner.subprocess.Popen") as popen, cancel_scope(event):
            with self.assertRaises(AIProviderError) as ctx:
                run_cli([sys.executable, "-c", "pass"], timeout=5, provider="claude_cli", use_lock=True)
        self.assertEqual(ctx.exception.kind, "cancelled")
        popen.assert_not_called()
        self.assertTrue(cli_runner._AI_CALL_LOCK.acquire(blocking=False), "trava presa")
        cli_runner._AI_CALL_LOCK.release()

    def test_waiting_for_busy_lock_aborts_on_cancel(self) -> None:
        event = threading.Event()
        self.assertTrue(cli_runner._AI_CALL_LOCK.acquire(blocking=False))
        try:
            threading.Timer(0.3, event.set).start()
            start = time.monotonic()
            with cancel_scope(event), self.assertRaises(AIProviderError) as ctx:
                run_cli([sys.executable, "-c", "pass"], timeout=5, provider="claude_cli",
                        use_lock=True, lock_timeout=10)
            self.assertLess(time.monotonic() - start, 2)
            self.assertEqual(ctx.exception.kind, "cancelled")
        finally:
            cli_runner._AI_CALL_LOCK.release()


class _SlowCLIProvider:
    """CLI falsa: 1ª vaga responde na hora; 2ª roda um processo lento (com filho) via run_cli."""

    id = "claude_cli"
    label = "Claude"
    kind = "cli"
    analysis_source = "claude_cli"
    supports_pdf = False

    def __init__(self, pid_file: Path) -> None:
        self.pid_file = pid_file
        self.calls: list[int] = []
        self.started = threading.Event()

    def evaluate_job(self, job, profile):
        self.calls.append(int(job["id"]))
        if len(self.calls) == 1:
            return JobAnalysis(match_score=91, analysis_source="claude_cli", summary="ok IA")
        script = (
            "import subprocess, sys, time\n"
            "c = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'])\n"
            f"open({str(self.pid_file)!r}, 'w').write(f'{{c.pid}}')\n"
            "time.sleep(60)\n"
        )
        self.started.set()
        run_cli([sys.executable, "-c", script], timeout=90, provider=self.id, use_lock=True)
        return JobAnalysis(match_score=10, analysis_source="claude_cli", summary="não deveria chegar")


class TestCancelDuringAIBatch(_PipelineBase):
    def tearDown(self) -> None:
        pid_file = Path(self.tmp.name) / "filho.pid"
        try:
            os.kill(int(pid_file.read_text()), 9)
        except (OSError, ValueError):
            pass
        super().tearDown()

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

    def test_kills_cli_process_tree_releases_lock_and_keeps_partial(self) -> None:
        ids = self._add_jobs([95, 90, 85])
        pid_file = Path(self.tmp.name) / "filho.pid"
        provider = _SlowCLIProvider(pid_file)
        event = threading.Event()
        settings = AppSettings(ai_provider="claude_cli", ai_cli_max_analyses_per_run=5, ai_cli_min_local_score=0)
        holder: dict[str, object] = {}
        captured_cli_pid: dict[str, int] = {}
        real_popen = cli_runner.subprocess.Popen

        def _spy_popen(*args, **kwargs):
            proc = real_popen(*args, **kwargs)
            captured_cli_pid["pid"] = proc.pid
            return proc

        def _run() -> None:
            with patch("job_agent.pipeline.get_provider", return_value=provider), patch(
                "job_agent.ai_providers.cli_runner.subprocess.Popen", side_effect=_spy_popen
            ):
                holder["result"] = self._pipeline({"a": _CountingSource("a")}, settings).run(
                    selected_sources=["a"], use_ai=True, cancel_event=event
                )

        worker = threading.Thread(target=_run, daemon=True)
        worker.start()
        self.assertTrue(provider.started.wait(10), "CLI lenta não começou")
        deadline = time.monotonic() + 10
        while not pid_file.exists() or not pid_file.read_text().strip():
            self.assertLess(time.monotonic(), deadline, "processo filho não subiu")
            time.sleep(0.05)
        child_pid = int(pid_file.read_text())
        cli_pid = captured_cli_pid["pid"]
        self.assertTrue(_pid_alive(cli_pid) and _pid_alive(child_pid))

        t0 = time.monotonic()
        event.set()
        worker.join(timeout=5)
        elapsed = time.monotonic() - t0
        self.assertFalse(worker.is_alive(), "pipeline não parou após o cancelamento")
        self.assertLess(elapsed, 2.5, f"cancelamento levou {elapsed:.2f} s")

        # CLI morta e colhida (sem zumbi); filho do mesmo grupo também morto.
        self.assertFalse(_pid_exists(cli_pid), "processo da CLI ficou zumbi ou vivo")
        deadline = time.monotonic() + 2
        while _pid_alive(child_pid) and time.monotonic() < deadline:
            time.sleep(0.05)
        self.assertFalse(_pid_alive(child_pid), "processo filho da CLI continuou rodando")
        self.assertTrue(cli_runner._AI_CALL_LOCK.acquire(blocking=False), "trava da CLI presa")
        cli_runner._AI_CALL_LOCK.release()

        result = holder["result"]
        assert isinstance(result, dict)
        self.assertTrue(result["cancelled"])
        self.assertEqual(result["status"], "cancelled")
        self.assertEqual(result["ai_analyzed"], 1)
        self.assertEqual(result["errors"], [])
        self.assertEqual(len(provider.calls), 2, "não pode avaliar vagas depois do cancelamento")
        self.assertEqual(self.db.get_job(ids[0])["analysis_source"], "claude_cli")
        self.assertEqual(self.db.get_job(ids[2])["analysis_source"], "heuristic")
        run = self.db.list_search_runs(limit=1)[0]
        self.assertEqual((run["status"], run["ai_analyzed"]), ("cancelled", 1))

    def test_cancel_between_jobs_skips_remaining(self) -> None:
        self._add_jobs([95, 90, 85])
        event = threading.Event()

        class _CancelAfterFirst:
            id = "claude_cli"
            label = "Claude"
            kind = "cli"
            analysis_source = "claude_cli"
            supports_pdf = False
            calls = 0

            def evaluate_job(self, job, profile):
                type(self).calls += 1
                event.set()
                return JobAnalysis(match_score=90, analysis_source="claude_cli", summary="ok")

        settings = AppSettings(ai_provider="claude_cli", ai_cli_max_analyses_per_run=5, ai_cli_min_local_score=0)
        with patch("job_agent.pipeline.get_provider", return_value=_CancelAfterFirst()):
            result = self._pipeline({"a": _CountingSource("a")}, settings).run(
                selected_sources=["a"], cancel_event=event
            )
        self.assertEqual(_CancelAfterFirst.calls, 1)
        self.assertEqual((result["ai_analyzed"], result["cancelled"]), (1, True))


class _GateSource(JobSource):
    """Fonte que segura a coleta (como uma requisição HTTP em andamento) até o teste liberar."""

    def __init__(self, name: str, gate: threading.Event, entered: threading.Event) -> None:
        self.name = name
        self.gate = gate
        self.entered = entered

    def fetch(self, queries, profile, settings):
        self.entered.set()
        self.gate.wait(10)
        return SourceResult(source=self.name, jobs=[_raw_job(self.name, 0)])


class TestCancelRoute(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        tmp_path = Path(self.tmp.name)
        self.db = JobDatabase(tmp_path / "web.db")
        self.db.init_db()
        self.profile_path = tmp_path / "profile.json"
        profile = load_profile(PROFILE_FIXTURE)
        profile.setdefault("preferences", {})["min_keyword_score"] = 0
        save_profile(self.profile_path, profile)
        self.gate = threading.Event()
        self.entered = threading.Event()
        self.second = _CountingSource("b")
        self.ctx = WebAppContext(
            db=self.db,
            profile_path=self.profile_path,
            env_path=tmp_path / ".env",
            custom_sources={"a": _GateSource("a", self.gate, self.entered), "b": self.second},
        )
        self.server = create_server("127.0.0.1", 0, self.ctx)
        self.base_url = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.gate.set()
        self.ctx.search_manager.wait_idle(5)
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)
        self.tmp.cleanup()

    def _request(self, method: str, path: str, body: dict | None = None, header: bool = True):
        headers = {"X-Karreira-Request": "1"} if header else {}
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(f"{self.base_url}{path}", data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8") or "{}")
        except urllib.error.HTTPError as exc:
            try:
                raw = exc.read().decode("utf-8")
            finally:
                exc.close()
            try:
                return exc.code, json.loads(raw or "{}")
            except json.JSONDecodeError:
                return exc.code, {"raw": raw}

    def test_requires_header(self) -> None:
        code, _ = self._request("POST", "/api/search/cancel", header=False)
        self.assertEqual(code, 403)

    def test_409_when_idle(self) -> None:
        code, body = self._request("POST", "/api/search/cancel")
        self.assertEqual((code, body), (409, {"error": "Nenhuma busca em andamento."}))
        code, body = self._request("GET", "/api/search/status")
        self.assertEqual(code, 200)
        self.assertFalse(body["search"]["cancelling"])

    def test_cancel_flow_idempotent_and_new_search_after(self) -> None:
        code, body = self._request("POST", "/api/search", {"use_ai": False, "sources": ["a", "b"]})
        self.assertEqual(code, 202, body)
        self.assertTrue(self.entered.wait(5))

        code, body = self._request("POST", "/api/search/cancel")
        self.assertEqual(code, 202, body)
        self.assertTrue(body["search"]["running"])
        self.assertTrue(body["search"]["cancelling"])
        code, body = self._request("POST", "/api/search/cancel")  # idempotente
        self.assertEqual(code, 202, body)

        code, body = self._request("GET", "/api/search/status")
        self.assertTrue(body["search"]["cancelling"])

        # Worker antigo ainda encerrando: nova busca recusada com mensagem clara.
        code, body = self._request("POST", "/api/search", {"use_ai": False, "sources": ["b"]})
        self.assertEqual(code, 409, body)
        self.assertIn("sendo cancelada", body["error"])

        self.gate.set()  # a requisição em andamento da fonte termina
        self.assertTrue(self.ctx.search_manager.wait_idle(5))
        code, body = self._request("GET", "/api/search/status")
        search = body["search"]
        self.assertFalse(search["running"])
        self.assertFalse(search["cancelling"])
        self.assertEqual(search["last_error"], "")
        last = search["last_result"]
        self.assertTrue(last["cancelled"])
        self.assertEqual(last["status"], "cancelled")
        self.assertEqual(last["new_jobs"], 1)
        self.assertEqual(last["message"], "Busca cancelada. 1 vaga nova salva, 0 analisadas com IA.")
        self.assertEqual(self.second.calls, 0, "fonte seguinte não pode rodar após cancelar")
        self.assertEqual(len(self.db.list_jobs()), 1)

        code, _ = self._request("POST", "/api/search/cancel")
        self.assertEqual(code, 409)

        code, body = self._request("POST", "/api/search", {"use_ai": False, "sources": ["b"]})
        self.assertEqual(code, 202, body)
        self.assertTrue(self.ctx.search_manager.wait_idle(5))
        code, body = self._request("GET", "/api/search/status")
        self.assertFalse(body["search"]["last_result"]["cancelled"])
        self.assertEqual(self.second.calls, 1)


if __name__ == "__main__":
    unittest.main()
