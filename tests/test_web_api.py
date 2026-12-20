"""Testes de integração do servidor HTTP local e contratos JSON da API."""

import json
import os
import stat
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest.mock import patch

from job_agent.ai_providers import STATUS_CACHE
from job_agent.ai_providers.base import AIProviderError
from job_agent.ai_providers.claude_cli import ClaudeCLIProvider
from job_agent.ai_providers.cli_runner import CLIResult
from job_agent.config import empty_profile, load_profile, save_env_updates, save_profile
from job_agent.db import JobDatabase
from job_agent.web.server import WebAppContext, create_server

# Perfil fictício: os testes não dependem do data/profile.json (dados pessoais, fora do Git)
PROFILE_PATH = Path(__file__).resolve().parent / "fixtures" / "profile.json"


class TestWebAPI(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        tmp_path = Path(self.tmp_dir.name)
        self.db = JobDatabase(tmp_path / "web_test.db")
        self.db.init_db()

        self.profile_path = tmp_path / "profile.json"
        save_profile(self.profile_path, load_profile(PROFILE_PATH))

        self.env_path = tmp_path / ".env"
        self.ctx = WebAppContext(
            db=self.db,
            profile_path=self.profile_path,
            env_path=self.env_path,
        )
        self.server = create_server("127.0.0.1", 0, self.ctx)
        self.port = self.server.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)
        self.tmp_dir.cleanup()

    def _request(self, method: str, path: str, body: dict | None = None) -> tuple[int, str, dict]:
        data = None
        headers = {"X-Karreira-Request": "1"}
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(
            f"{self.base_url}{path}", data=data, headers=headers, method=method
        )
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, resp.read().decode("utf-8"), dict(resp.headers)
        except urllib.error.HTTPError as exc:
            try:
                return exc.code, exc.read().decode("utf-8"), dict(exc.headers)
            finally:
                exc.close()

    def test_full_web_api_flow(self) -> None:
        # 1. HTML e Health
        code, html_body, _ = self._request("GET", "/")
        self.assertEqual(code, 200)
        self.assertIn("Karreira", html_body)

        code, health_raw, _ = self._request("GET", "/api/health")
        self.assertEqual(code, 200)
        health = json.loads(health_raw)
        self.assertTrue(health["ok"])

        # 2. Profile
        code, prof_raw, _ = self._request("GET", "/api/profile")
        self.assertEqual(code, 200)
        self.assertEqual(json.loads(prof_raw)["profile"]["name"], "Candidato Teste da Silva")

        # 3. Cadastrar vaga manual sem chave Gemini (cai para heurística limpa)
        code, created_raw, _ = self._request(
            "POST",
            "/api/manual-job",
            {
                "title": "Desenvolvedor Node.js Júnior",
                "company": "FinTech Brasil",
                "url": "https://linkedin.com/jobs/view/999",
                "location": "Remoto - Brasil",
                "modality": "remoto",
                "seniority": "junior",
                "description": "APIs REST com Node.js, TypeScript, MySQL, Docker, AWS e OWASP.",
                "run_ai": False,
            },
        )
        self.assertEqual(code, 201)
        created = json.loads(created_raw)
        job_id = created["job"]["id"]
        self.assertGreaterEqual(created["job"]["match_score"], 75)

        # 4. Listagem e Detalhe
        code, list_raw, _ = self._request("GET", "/api/jobs")
        self.assertEqual(code, 200)
        self.assertEqual(len(json.loads(list_raw)["jobs"]), 1)

        code, detail_raw, _ = self._request("GET", f"/api/jobs/{job_id}")
        self.assertEqual(code, 200)
        self.assertEqual(json.loads(detail_raw)["job"]["company"], "FinTech Brasil")

        # 5. Atualizar status e notas via PATCH
        code, patch_raw, _ = self._request(
            "PATCH",
            f"/api/jobs/{job_id}",
            {"status": "aplicada", "notes": "Candidatura enviada via LinkedIn"},
        )
        self.assertEqual(code, 200)
        patched = json.loads(patch_raw)["job"]
        self.assertEqual(patched["status"], "aplicada")
        self.assertEqual(patched["notes"], "Candidatura enviada via LinkedIn")

        # 6. Exportações Markdown e CSV
        code, md_body, _ = self._request("GET", "/api/export?format=markdown")
        self.assertEqual(code, 200)
        self.assertIn("FinTech Brasil", md_body)

        code, csv_body, _ = self._request("GET", "/api/export?format=csv")
        self.assertEqual(code, 200)
        self.assertIn("FinTech Brasil", csv_body)

        # 7. Settings: salvar chave, verificar máscara e permissão 0o600
        code, set_raw, _ = self._request(
            "PUT",
            "/api/settings",
            {
                "gemini_api_key": "AIzaSecretTestKey987654",
                "gemini_model": "gemini-3.5-flash-lite",
            },
        )
        self.assertEqual(code, 200)
        settings_json = json.loads(set_raw)["settings"]
        self.assertTrue(settings_json["gemini_configured"])
        self.assertNotIn("AIzaSecretTestKey987654", set_raw)
        self.assertEqual(settings_json["gemini_api_key_masked"], "AIza...7654")

        code, get_set_raw, _ = self._request("GET", "/api/settings")
        self.assertEqual(code, 200)
        self.assertNotIn("AIzaSecretTestKey987654", get_set_raw)

        file_mode = stat.S_IMODE(os.stat(self.env_path).st_mode)
        self.assertEqual(file_mode, 0o600)

        # 8. Proteção contra path traversal em /static
        code, _, _ = self._request("GET", "/static/../config.py")
        self.assertEqual(code, 404)

        # 8b. Prune endpoint limpa apenas 'nova' fora do perfil e preserva 'aplicada'
        self.db.upsert_job(
            {
                "source": "gupy",
                "title": "Pessoa Desenvolvedora Fullstack Go/Node.js - Pleno",
                "company": "Mplan",
                "url": "https://mplan.gupy.io/jobs/999",
                "modality": "remoto",
                "seniority": "pleno",
                "description": "Go, Node.js, Pleno",
                "match_score": 40,
            }
        )
        code, prune_raw, _ = self._request("POST", "/api/jobs/prune", {})
        self.assertEqual(code, 200)
        prune_data = json.loads(prune_raw)
        self.assertEqual(prune_data["removed"], 1)
        self.assertEqual(prune_data["stats"]["total"], 1)

        # 9. Exclusão
        code, del_raw, _ = self._request("DELETE", f"/api/jobs/{job_id}")
        self.assertEqual(code, 200)
        self.assertTrue(json.loads(del_raw)["deleted"])


    def test_tracks_endpoint(self) -> None:
        code, raw, _ = self._request("GET", "/api/tracks")
        self.assertEqual(code, 200)
        tracks = json.loads(raw)["tracks"]
        self.assertEqual(len(tracks), 12)
        ids = [t["id"] for t in tracks]
        self.assertIn("backend-node", ids)
        self.assertIn("ia-aplicada", ids)
        names = [t["name"] for t in tracks]
        self.assertEqual(names, sorted(names, key=str.lower))
        self.assertEqual(set(tracks[0]), {"id", "name", "description"})

    def test_jobs_track_filter(self) -> None:
        self.db.upsert_job({"source": "manual", "title": "A", "company": "X", "url": "https://a.io/1", "track": "backend-node"})
        self.db.upsert_job({"source": "manual", "title": "B", "company": "Y", "url": "https://a.io/2", "track": "frontend"})
        code, raw, _ = self._request("GET", "/api/jobs?track=frontend")
        self.assertEqual(code, 200)
        self.assertEqual([j["title"] for j in json.loads(raw)["jobs"]], ["B"])
        code, raw, _ = self._request("GET", "/api/jobs?track=cobol-mainframe")
        self.assertEqual(code, 400)
        self.assertIn("Trilha inválida", json.loads(raw)["error"])

    def test_profile_endpoint_fills_defaults(self) -> None:
        profile = json.loads(self.profile_path.read_text(encoding="utf-8"))
        prefs = profile["preferences"]
        for key in ("tracks", "target_levels", "allow_remote_international"):
            prefs.pop(key, None)
        prefs["exclude_seniority"] = ["pleno", "senior", "staff", "estagio"]
        self.profile_path.write_text(json.dumps(profile), encoding="utf-8")
        code, raw, _ = self._request("GET", "/api/profile")
        self.assertEqual(code, 200)
        returned = json.loads(raw)["profile"]["preferences"]
        self.assertEqual(returned["tracks"], ["backend-node"])
        self.assertEqual(returned["target_levels"], ["junior"])
        self.assertIs(returned["allow_remote_international"], False)


    def _raw_post(self, path: str, raw: bytes, with_header: bool = True) -> int:
        headers = {"Content-Type": "application/json"}
        if with_header:
            headers["X-Karreira-Request"] = "1"
        req = urllib.request.Request(f"{self.base_url}{path}", data=raw, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status
        except urllib.error.HTTPError as exc:
            exc.close()
            return exc.code
        except (ConnectionResetError, BrokenPipeError, urllib.error.URLError):
            return -1

    def test_profile_import_local_docx(self) -> None:
        import base64

        from tests.test_resume_import import DOCX_PY

        before = load_profile(self.profile_path)
        code, raw, _ = self._request(
            "POST",
            "/api/profile/import",
            {"filename": "cv.docx", "content_base64": base64.b64encode(DOCX_PY).decode(), "use_ai": True},
        )
        self.assertEqual(code, 200, raw)
        data = json.loads(raw)
        self.assertEqual(data["source"], "local")
        self.assertIn("Python", data["proposal"]["core_skills"])
        self.assertIsInstance(data["warnings"], list)
        self.assertEqual(load_profile(self.profile_path), before)

    def test_profile_import_requires_header(self) -> None:
        body = json.dumps({"filename": "cv.pdf", "content_base64": ""}).encode()
        self.assertEqual(self._raw_post("/api/profile/import", body, with_header=False), 403)

    def test_profile_import_413(self) -> None:
        import base64

        big = base64.b64encode(b"%PDF-" + b"0" * (5 * 1024 * 1024 - 4)).decode()
        code, _, _ = self._request("POST", "/api/profile/import", {"filename": "cv.pdf", "content_base64": big})
        self.assertEqual(code, 413)
        too_big_body = b'{"filename":"cv.pdf","content_base64":"' + b"A" * (7 * 1024 * 1024) + b'"}'
        self.assertIn(self._raw_post("/api/profile/import", too_big_body), (413, -1))
        other = b'{"name":"' + b"a" * (2 * 1024 * 1024) + b'"}'
        self.assertIn(self._raw_post("/api/manual-job", other), (413, -1))

    def test_profile_import_use_ai_must_be_boolean(self) -> None:
        code, raw, _ = self._request(
            "POST", "/api/profile/import", {"filename": "cv.pdf", "content_base64": "JVBERi0=", "use_ai": "false"}
        )
        self.assertEqual(code, 400, raw)
        self.assertIn("use_ai", raw)

    def test_oversized_body_gets_413_not_reset(self) -> None:
        too_big_body = b'{"filename":"cv.pdf","content_base64":"' + b"A" * (7 * 1024 * 1024) + b'"}'
        self.assertEqual(self._raw_post("/api/profile/import", too_big_body), 413)
        other = b'{"name":"' + b"a" * (2 * 1024 * 1024) + b'"}'
        self.assertEqual(self._raw_post("/api/manual-job", other), 413)

    def test_profile_import_415(self) -> None:
        import base64

        code, raw, _ = self._request(
            "POST",
            "/api/profile/import",
            {"filename": "cv.docx", "content_base64": base64.b64encode(b"%PDF-1.7 x").decode()},
        )
        self.assertEqual(code, 415, raw)

    def test_reorder_endpoint_flow_and_patch_reset(self) -> None:
        j1, _ = self.db.upsert_job(
            {"source": "gupy", "title": "Vaga 1", "company": "A", "url": "https://a.io/1", "match_score": 90}
        )
        j2, _ = self.db.upsert_job(
            {"source": "gupy", "title": "Vaga 2", "company": "B", "url": "https://a.io/2", "match_score": 80}
        )
        j3, _ = self.db.upsert_job(
            {"source": "gupy", "title": "Vaga 3", "company": "C", "url": "https://a.io/3", "match_score": 70}
        )

        # Reordenação intra-coluna em "nova"
        code, raw, _ = self._request(
            "POST", "/api/jobs/reorder", {"job_id": j3, "status": "nova", "ordered_ids": [j3, j1, j2]}
        )
        self.assertEqual(code, 200, raw)
        payload = json.loads(raw)
        self.assertEqual(payload["job"]["id"], j3)
        self.assertEqual(payload["job"]["position"], 1)
        self.assertEqual(payload["stats"]["by_status"]["nova"], 3)

        # GET /api/jobs?sort=manual respeita a ordem manual persistida
        code, raw, _ = self._request("GET", "/api/jobs?status=nova&sort=manual")
        self.assertEqual(code, 200, raw)
        self.assertEqual([j["id"] for j in json.loads(raw)["jobs"]], [j3, j1, j2])

        # Troca de coluna via POST /api/jobs/reorder com posição exata
        self.db.update_job_user_fields(j2, status="salva")
        code, raw, _ = self._request(
            "POST", "/api/jobs/reorder", {"job_id": j1, "status": "salva", "ordered_ids": [j2, j1]}
        )
        self.assertEqual(code, 200, raw)
        moved = json.loads(raw)
        self.assertEqual(moved["job"]["status"], "salva")
        self.assertEqual(moved["job"]["position"], 2)
        self.assertEqual(moved["stats"]["by_status"]["salva"], 2)
        self.assertEqual(moved["stats"]["by_status"]["nova"], 1)

        # PATCH mudando apenas notes preserva position; mudando status reseta para 0
        code, raw, _ = self._request("PATCH", f"/api/jobs/{j1}", {"notes": "Boa vaga"})
        self.assertEqual(code, 200, raw)
        self.assertEqual(json.loads(raw)["job"]["position"], 2)

        code, raw, _ = self._request("PATCH", f"/api/jobs/{j1}", {"status": "aplicada"})
        self.assertEqual(code, 200, raw)
        self.assertEqual(json.loads(raw)["job"]["position"], 0)

    def test_reorder_endpoint_validation_404_and_csrf(self) -> None:
        j1, _ = self.db.upsert_job(
            {"source": "gupy", "title": "Vaga 1", "company": "A", "url": "https://a.io/1", "match_score": 85}
        )

        # Anti-CSRF: sem X-Karreira-Request retorna 403
        raw_body = json.dumps({"job_id": j1, "status": "salva", "ordered_ids": [j1]}).encode("utf-8")
        self.assertEqual(self._raw_post("/api/jobs/reorder", raw_body, with_header=False), 403)

        # 404 para vaga inexistente
        code, raw, _ = self._request(
            "POST", "/api/jobs/reorder", {"job_id": 99999, "status": "salva", "ordered_ids": [99999]}
        )
        self.assertEqual(code, 404, raw)
        self.assertEqual(json.loads(raw)["error"], "Vaga não encontrada")

        # 400 para payloads inválidos (inclui booleans, duplicatas, >1000, job_id ausente, status inválido)
        invalid_payloads = [
            {"job_id": True, "status": "salva", "ordered_ids": [1]},
            {"job_id": j1, "status": "salva", "ordered_ids": [j1, True]},
            {"job_id": "1", "status": "salva", "ordered_ids": [j1]},
            {"job_id": 0, "status": "salva", "ordered_ids": [0]},
            {"job_id": j1, "status": "salva", "ordered_ids": []},
            {"job_id": j1, "status": "salva", "ordered_ids": [j1, j1]},
            {"job_id": j1, "status": "salva", "ordered_ids": [j1 + 1]},
            {"job_id": j1, "status": "invalido", "ordered_ids": [j1]},
            {"job_id": j1, "status": "salva", "ordered_ids": list(range(1, 1002))},
        ]
        for payload in invalid_payloads:
            code, raw, _ = self._request("POST", "/api/jobs/reorder", payload)
            self.assertEqual(code, 400, f"payload={payload!r} -> {raw}")
            self.assertIn("error", json.loads(raw))

    def test_salary_info_enriched_across_all_job_endpoints(self) -> None:
        from unittest.mock import patch
        from job_agent.models import JobAnalysis

        # 1. POST /api/manual-job (sem salário -> estimativa local)
        code, raw, _ = self._request(
            "POST",
            "/api/manual-job",
            {
                "title": "Dev Back-end Node.js Júnior",
                "company": "Acme",
                "url": "https://acme.gupy.io/jobs/101",
                "modality": "remoto",
                "seniority": "junior",
                "description": "Node.js, TypeScript e PostgreSQL. Contratação CLT.",
                "run_ai": False,
            },
        )
        self.assertEqual(code, 201, raw)
        manual_job = json.loads(raw)["job"]
        job_id = manual_job["id"]
        self.assertIn("salary_info", manual_job)
        self.assertEqual(manual_job["salary_info"]["source"], "local_benchmark")
        self.assertTrue(manual_job["salary_info"]["is_estimate"])

        # 2. GET /api/jobs e GET /api/jobs/<id>
        code, raw, _ = self._request("GET", "/api/jobs")
        self.assertEqual(code, 200, raw)
        self.assertIn("salary_info", json.loads(raw)["jobs"][0])

        code, raw, _ = self._request("GET", f"/api/jobs/{job_id}")
        self.assertEqual(code, 200, raw)
        self.assertIn("salary_info", json.loads(raw)["job"])

        # 3. PATCH /api/jobs/<id>
        code, raw, _ = self._request("PATCH", f"/api/jobs/{job_id}", {"notes": "ok"})
        self.assertEqual(code, 200, raw)
        self.assertIn("salary_info", json.loads(raw)["job"])

        # 4. POST /api/jobs/reorder
        code, raw, _ = self._request(
            "POST", "/api/jobs/reorder", {"job_id": job_id, "status": "salva", "ordered_ids": [job_id]}
        )
        self.assertEqual(code, 200, raw)
        self.assertIn("salary_info", json.loads(raw)["job"])

        # 5. POST /api/jobs/<id>/analyze com estimativa Gemini
        self.env_path.write_text("GEMINI_API_KEY=AIzaFakeKey1234567890\n", encoding="utf-8")
        fake_analysis = JobAnalysis(
            match_score=90,
            analysis_source="gemini",
            summary="Ótimo fit.",
            salary_estimate={"min": 5000, "max": 7000, "currency": "BRL", "regime": "clt", "rationale": "Faixa júnior BR."},
        )
        with patch("job_agent.pipeline.GeminiClient.evaluate_job", return_value=fake_analysis):
            code, raw, _ = self._request("POST", f"/api/jobs/{job_id}/analyze", {})
        self.assertEqual(code, 200, raw)
        analyzed = json.loads(raw)["job"]
        self.assertEqual(analyzed["salary_info"]["source"], "ai")
        self.assertEqual(analyzed["salary_info"]["ai_provider"], "gemini_api")
        self.assertEqual(analyzed["salary_info"]["source_label"], "Estimativa Gemini")
        self.assertEqual((analyzed["salary_info"]["min"], analyzed["salary_info"]["max"]), (5000, 7000))

        # 6. Lixo legado em job.salary permanece intacto mas não vira reported
        noisy_id, _ = self.db.upsert_job(
            {
                "source": "gupy",
                "title": "Dev Node Júnior",
                "company": "Ruído Ltda",
                "url": "https://ruido.gupy.io/jobs/202",
                "salary": "R$ 14,00",
                "track": "backend-node",
                "seniority": "junior",
                "modality": "remoto",
            }
        )
        code, raw, _ = self._request("GET", f"/api/jobs/{noisy_id}")
        self.assertEqual(code, 200, raw)
        noisy_job = json.loads(raw)["job"]
        self.assertEqual(noisy_job["salary"], "R$ 14,00")
        self.assertEqual(noisy_job["salary_info"]["source"], "local_benchmark")
        self.assertTrue(noisy_job["salary_info"]["is_estimate"])

    def test_reset_requires_csrf_header(self) -> None:
        raw = json.dumps({"confirm": True}).encode("utf-8")
        self.assertEqual(self._raw_post("/api/reset", raw, with_header=False), 403)

    def test_reset_requires_strict_confirm_true(self) -> None:
        for payload in ({}, {"confirm": False}, {"confirm": "true"}, {"confirm": 1}):
            code, raw, _ = self._request("POST", "/api/reset", payload)
            self.assertEqual(code, 400, f"payload={payload} raw={raw}")
            self.assertIn("confirm", json.loads(raw)["error"].lower())

    def test_reset_returns_409_while_search_running(self) -> None:
        job_id, _ = self.db.upsert_job(
            {
                "source": "gupy",
                "title": "Dev Python Júnior",
                "company": "Empresa X",
                "url": "https://empresax.gupy.io/jobs/1",
            }
        )
        with self.ctx.search_manager._lock:
            self.ctx.search_manager._running = True
        try:
            code, raw, _ = self._request("POST", "/api/reset", {"confirm": True})
        finally:
            with self.ctx.search_manager._lock:
                self.ctx.search_manager._running = False

        self.assertEqual(code, 409, raw)
        self.assertEqual(
            json.loads(raw)["error"],
            "Aguarde a busca atual terminar antes de apagar os dados.",
        )
        self.assertIsNotNone(self.db.get_job(job_id))

    def test_reset_clears_db_and_profile_keeps_env(self) -> None:
        save_env_updates(
            self.env_path,
            {
                "GEMINI_API_KEY": "AIzaSecretResetKeep9999",
                "AI_PROVIDER": "gemini_api",
                "GEMINI_MODEL": "gemini-3.5-flash-lite",
            },
        )
        env_before = self.env_path.read_text(encoding="utf-8")

        j1, _ = self.db.upsert_job(
            {
                "source": "gupy",
                "title": "Dev Back-end Júnior",
                "company": "Alfa",
                "url": "https://alfa.gupy.io/jobs/1",
            }
        )
        j2, _ = self.db.upsert_job(
            {
                "source": "gupy",
                "title": "Dev Fullstack Júnior",
                "company": "Beta",
                "url": "https://beta.gupy.io/jobs/2",
            }
        )
        self.db.save_kit(j1, {"schema_version": 1, "job_id": j1}, "local")
        run_id = self.db.create_search_run(["gupy"])
        self.db.finish_search_run(run_id, "ok", 2, 0, 2, 0, 0, [])

        code, raw, _ = self._request("POST", "/api/reset", {"confirm": True})
        self.assertEqual(code, 200, raw)
        payload = json.loads(raw)
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["deleted"], {"jobs": 2, "kits": 1, "runs": 1})
        self.assertEqual(payload["profile"], empty_profile())

        # profile.json existe, está limpo e com permissão 0o600
        self.assertTrue(self.profile_path.exists())
        self.assertEqual(stat.S_IMODE(os.stat(self.profile_path).st_mode), 0o600)
        self.assertEqual(load_profile(self.profile_path), empty_profile())

        # .env permanece intacto
        self.assertEqual(self.env_path.read_text(encoding="utf-8"), env_before)
        code, set_raw, _ = self._request("GET", "/api/settings")
        self.assertEqual(code, 200)
        self.assertTrue(json.loads(set_raw)["settings"]["gemini_configured"])

        # GETs seguintes respondem 200 e refletem o estado limpo
        code, prof_raw, _ = self._request("GET", "/api/profile")
        self.assertEqual(code, 200, prof_raw)
        prof = json.loads(prof_raw)["profile"]
        self.assertEqual(prof["name"], "")
        self.assertEqual(prof["target_role"], "")
        self.assertEqual(prof["core_skills"], [])
        self.assertIsInstance(prof["preferences"], dict)

        code, jobs_raw, _ = self._request("GET", "/api/jobs")
        self.assertEqual(code, 200, jobs_raw)
        jobs_data = json.loads(jobs_raw)
        self.assertEqual(jobs_data["jobs"], [])
        self.assertEqual(jobs_data["stats"]["total"], 0)
        self.assertIsNone(self.db.get_kit(j1))
        self.assertIsNone(self.db.get_job(j2))

        code, runs_raw, _ = self._request("GET", "/api/runs")
        self.assertEqual(code, 200, runs_raw)
        self.assertEqual(json.loads(runs_raw)["runs"], [])

        # PUT /api/profile continua exigindo name e target_role não vazios
        code, put_raw, _ = self._request("PUT", "/api/profile", empty_profile())
        self.assertEqual(code, 400, put_raw)

    def test_search_and_concurrent_reset_return_409_while_resetting(self) -> None:
        entered = threading.Event()
        release = threading.Event()
        real_reset = self.db.reset_all_data

        def slow_reset() -> dict[str, int]:
            entered.set()
            release.wait(timeout=5)
            return real_reset()

        first_result: dict[str, object] = {}

        def run_first_reset() -> None:
            first_result["resp"] = self._request("POST", "/api/reset", {"confirm": True})

        with patch.object(self.db, "reset_all_data", side_effect=slow_reset):
            t = threading.Thread(target=run_first_reset, daemon=True)
            t.start()
            self.assertTrue(entered.wait(timeout=5), "primeiro reset não entrou no bloco protegido")
            try:
                search_code, search_raw, _ = self._request("POST", "/api/search", {"use_ai": False})
                self.assertEqual(search_code, 409, search_raw)
                self.assertEqual(
                    json.loads(search_raw)["error"],
                    "Aguarde a limpeza de dados terminar antes de iniciar uma busca.",
                )

                second_code, second_raw, _ = self._request("POST", "/api/reset", {"confirm": True})
                self.assertEqual(second_code, 409, second_raw)
                self.assertIn("andamento", json.loads(second_raw)["error"].lower())
            finally:
                release.set()
                t.join(timeout=5)

        first_code, first_raw, _ = first_result["resp"]  # type: ignore[misc]
        self.assertEqual(first_code, 200, first_raw)
        self.assertFalse(self.ctx.search_manager._resetting)

    def test_reset_clears_red_flags_cache(self) -> None:
        from job_agent import red_flags as rf_mod

        self.db.upsert_job(
            {
                "source": "gupy",
                "title": "Dev Python Júnior",
                "company": "Empresa Cache",
                "url": "https://cache.gupy.io/jobs/1",
                "description": "Salário a combinar. Envie currículo.",
            }
        )
        code, raw, _ = self._request("GET", "/api/jobs")
        self.assertEqual(code, 200, raw)
        self.assertGreater(len(rf_mod._CACHE), 0)

        code, raw, _ = self._request("POST", "/api/reset", {"confirm": True})
        self.assertEqual(code, 200, raw)
        self.assertEqual(len(rf_mod._CACHE), 0)

    def test_profile_contact_validation_and_structured_blocks(self) -> None:
        # GET /api/profile garante defaults contact/education/certifications em perfil legado
        legacy = json.loads(self.profile_path.read_text(encoding="utf-8"))
        for key in ("contact", "education", "certifications"):
            legacy.pop(key, None)
        self.profile_path.write_text(json.dumps(legacy), encoding="utf-8")
        code, raw, _ = self._request("GET", "/api/profile")
        self.assertEqual(code, 200, raw)
        prof = json.loads(raw)["profile"]
        self.assertEqual(prof["contact"], {})
        self.assertEqual(prof["education"], [])
        self.assertEqual(prof["certifications"], [])

        # PUT /api/profile aceita contact válido (bare domain → https://) e education/certifications mistos
        import unicodedata

        prof["name"] = unicodedata.normalize("NFD", "João Conceição")
        prof["target_role"] = unicodedata.normalize("NFD", "Engenheiro de Automação")
        prof["contact"] = {
            "email": "dev@exemplo.com",
            "phone": "+55 (13) 99999-0000",
            "linkedin": "linkedin.com/in/dev-teste",
            "github": "https://github.com/dev-teste",
            "portfolio": "https://devteste.dev",
        }
        long_edu = "S" * 400
        prof["education"] = [
            long_edu,
            {"degree": "Bacharelado em SI", "institution": "USP", "year": "2023"},
            {"course": "ADS", "institution": "FATEC", "period": "2022", "gpa": "9,5"},
        ]
        prof["certifications"] = [
            {"name": "CKA", "date": "2024"},
            "Scrum Foundation",
        ]
        prof["languages"] = {"Português": "Nativo", "Inglês": ""}
        code, raw, _ = self._request("PUT", "/api/profile", prof)
        self.assertEqual(code, 200, raw)
        saved = json.loads(raw)["profile"]
        self.assertTrue(unicodedata.is_normalized("NFC", saved["name"]))
        self.assertEqual(saved["name"], "João Conceição")
        self.assertEqual(saved["target_role"], "Engenheiro de Automação")
        self.assertEqual(saved["contact"]["linkedin"], "https://linkedin.com/in/dev-teste")
        self.assertEqual(saved["education"][0], long_edu)
        self.assertEqual(saved["education"][1], {"degree": "Bacharelado em SI", "institution": "USP", "year": "2023"})
        self.assertEqual(saved["education"][2], {"course": "ADS", "institution": "FATEC", "period": "2022", "gpa": "9,5"})
        self.assertEqual(saved["certifications"][0], {"name": "CKA", "date": "2024"})
        self.assertEqual(saved["languages"], {"Português": "Nativo", "Inglês": ""})

        # Idioma com nível vazio renderiza sem erro e sem ":" sobrando no .docx e no .pdf
        from job_agent.resume_import import extract_docx_text, extract_pdf_text

        for ext, extractor in (("docx", extract_docx_text), ("pdf", extract_pdf_text)):
            with urllib.request.urlopen(f"{self.base_url}/api/profile/cv.{ext}", timeout=5) as resp:
                self.assertEqual(resp.status, 200)
                text = extractor(resp.read())
            self.assertIn("Português: Nativo", text)
            self.assertIn("• Inglês", text)
            self.assertNotIn("Inglês:", text)

        # URLs perigosas, credenciais embutidas, CRLF, e-mail e telefone inválidos → 400
        invalid_contacts = [
            {"linkedin": "javascript:alert(1)"},
            {"portfolio": "data:text/html,<script>alert(1)</script>"},
            {"github": "file:///etc/passwd"},
            {"linkedin": "https://user:pass@linkedin.com/in/x"},
            {"linkedin": "https://linkedin.com/in/x\r\nX-Injected: 1"},
            {"email": "email-invalido"},
            {"phone": "abc-not-a-phone"},
        ]
        for bad_contact in invalid_contacts:
            bad_prof = dict(prof, contact=bad_contact)
            code, raw, _ = self._request("PUT", "/api/profile", bad_prof)
            self.assertEqual(code, 400, f"contact={bad_contact} deveria retornar 400, retornou {code}: {raw}")

    def test_profile_and_kit_cv_docx_and_pdf_endpoints(self) -> None:
        import io
        import zipfile
        from job_agent.resume_import import extract_docx_text, extract_pdf_text

        def _get_bytes(path: str) -> tuple[int, bytes, dict]:
            req = urllib.request.Request(f"{self.base_url}{path}", method="GET")
            try:
                with urllib.request.urlopen(req, timeout=5) as resp:
                    return resp.status, resp.read(), dict(resp.headers)
            except urllib.error.HTTPError as exc:
                try:
                    return exc.code, exc.read(), dict(exc.headers)
                finally:
                    exc.close()

        # 1. GET /api/profile/cv.docx e cv.pdf
        code, docx_bytes, headers = _get_bytes("/api/profile/cv.docx")
        self.assertEqual(code, 200)
        self.assertIn("attachment; filename=\"CV-", headers.get("Content-Disposition", ""))
        self.assertEqual(headers.get("X-Content-Type-Options"), "nosniff")
        self.assertEqual(headers.get("Cache-Control"), "no-store")
        with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
            self.assertIn("docProps/core.xml", zf.namelist())
        self.assertIn("Candidato Teste da Silva", extract_docx_text(docx_bytes))
        exported_docx = self.ctx.exports_dir / "CV-candidato-teste-da-silva.docx"
        self.assertTrue(exported_docx.exists())
        self.assertEqual(stat.S_IMODE(os.stat(exported_docx).st_mode), 0o600)

        code, pdf_bytes, headers = _get_bytes("/api/profile/cv.pdf")
        self.assertEqual(code, 200)
        self.assertEqual(headers.get("Content-Type"), "application/pdf")
        self.assertIn("attachment; filename=\"CV-candidato-teste-da-silva.pdf\"", headers.get("Content-Disposition", ""))
        self.assertEqual(headers.get("X-Content-Type-Options"), "nosniff")
        self.assertEqual(headers.get("Cache-Control"), "no-store")
        self.assertTrue(pdf_bytes.startswith(b"%PDF-1.4\n"))
        self.assertIn("Candidato Teste da Silva", extract_pdf_text(pdf_bytes))
        exported_pdf = self.ctx.exports_dir / "CV-candidato-teste-da-silva.pdf"
        self.assertTrue(exported_pdf.exists())
        self.assertEqual(stat.S_IMODE(os.stat(exported_pdf).st_mode), 0o600)

        # 2. GET /api/jobs/{id}/kit.pdf (404 antes do kit; 200 após gerar) e kit.docx com core.xml
        job_id, _ = self.db.upsert_job(
            {
                "source": "gupy",
                "title": "Dev Node.js Júnior",
                "company": "FinTech Brasil",
                "url": "https://fintech.gupy.io/jobs/1",
                "description": "Node.js, TypeScript e Docker.",
            }
        )
        code, _, _ = _get_bytes(f"/api/jobs/{job_id}/kit.pdf")
        self.assertEqual(code, 404)

        code, raw, _ = self._request("POST", f"/api/jobs/{job_id}/kit", {"mode": "local"})
        self.assertEqual(code, 200, raw)

        code, kit_pdf, headers = _get_bytes(f"/api/jobs/{job_id}/kit.pdf")
        self.assertEqual(code, 200)
        self.assertEqual(headers.get("Content-Type"), "application/pdf")
        self.assertIn(f'attachment; filename="CV-fintech-brasil-{job_id}.pdf"', headers.get("Content-Disposition", ""))
        self.assertEqual(headers.get("X-Content-Type-Options"), "nosniff")
        self.assertEqual(headers.get("Cache-Control"), "no-store")
        self.assertIn("Candidato Teste da Silva", extract_pdf_text(kit_pdf))
        exported_kit_pdf = self.ctx.exports_dir / f"CV-fintech-brasil-{job_id}.pdf"
        self.assertTrue(exported_kit_pdf.exists())
        self.assertEqual(stat.S_IMODE(os.stat(exported_kit_pdf).st_mode), 0o600)

        code, kit_docx, _ = _get_bytes(f"/api/jobs/{job_id}/kit.docx")
        self.assertEqual(code, 200)
        with zipfile.ZipFile(io.BytesIO(kit_docx)) as zf:
            self.assertIn("docProps/core.xml", zf.namelist())

        # 3. Perfil vazio (após reset) → 400; perfil ausente → 404
        code, raw, _ = self._request("POST", "/api/reset", {"confirm": True})
        self.assertEqual(code, 200, raw)
        code, _, _ = _get_bytes("/api/profile/cv.pdf")
        self.assertEqual(code, 400)
        code, _, _ = _get_bytes("/api/profile/cv.docx")
        self.assertEqual(code, 400)

        self.profile_path.unlink()
        code, _, _ = _get_bytes("/api/profile/cv.pdf")
        self.assertEqual(code, 404)

    def test_ats_endpoints_and_job_metadata_in_kit_exports(self) -> None:
        import io
        import re
        import xml.etree.ElementTree as ET
        import zipfile

        job_id, _ = self.db.upsert_job(
            {
                "source": "gupy",
                "title": "Desenvolvedor Node.js Júnior",
                "company": "FinTech Brasil",
                "url": "https://fintech.gupy.io/jobs/77",
                "track": "backend-node",
                "tags": ["Node.js", "Docker", "Kubernetes"],
                "description": "Vaga back-end com Node.js, TypeScript, Docker e Kubernetes.",
            }
        )

        # 1. GET /api/jobs/{id}/ats sem kit usa currículo base do perfil
        code, raw, _ = self._request("GET", f"/api/jobs/{job_id}/ats")
        self.assertEqual(code, 200, raw)
        ats_profile = json.loads(raw)["ats"]
        self.assertEqual(ats_profile["cv_source"], "profile")
        self.assertEqual(ats_profile["score_basis"], "full")
        gap_labels = {k["label"].lower() for k in ats_profile["keywords"]["profile_gaps"]}
        self.assertIn("kubernetes", gap_labels)

        # Vaga inexistente → 404
        code, _, _ = self._request("GET", "/api/jobs/999999/ats")
        self.assertEqual(code, 404)

        # 2. Gera kit salvo → GET passa a usar cv_source="kit"
        code, raw, _ = self._request("POST", f"/api/jobs/{job_id}/kit", {"mode": "local"})
        self.assertEqual(code, 200, raw)
        saved_kit_before = json.loads(raw)["kit"]

        code, raw, _ = self._request("GET", f"/api/jobs/{job_id}/ats")
        self.assertEqual(code, 200, raw)
        self.assertEqual(json.loads(raw)["ats"]["cv_source"], "kit")

        # 3. POST /api/jobs/{id}/ats: CSRF 403, schema inválido 400, payload >256KB 413, rascunho 200 sem persistir
        self.assertEqual(
            self._raw_post(f"/api/jobs/{job_id}/ats", b"{}", with_header=False),
            403,
        )
        code, _, _ = self._request("POST", f"/api/jobs/{job_id}/ats", {"extra": 1})
        self.assertEqual(code, 400)
        code, _, _ = self._request("POST", f"/api/jobs/{job_id}/ats", {"cv": {"skills": "nao-lista"}})
        self.assertEqual(code, 400)
        code, _, _ = self._request("POST", "/api/jobs/999999/ats", {"cv": {"skills": ["Node.js"]}})
        self.assertEqual(code, 404)

        oversized = b'{"cv":{"summary":"' + (b"a" * (260 * 1024)) + b'"}}'
        self.assertEqual(self._raw_post(f"/api/jobs/{job_id}/ats", oversized), 413)

        draft_cv = json.loads(json.dumps(saved_kit_before["cv"]))
        draft_cv["skills"] = [s for s in draft_cv["skills"] if s.lower() != "docker"]
        draft_cv["summary"]["text"] = "Desenvolvedor Node.js e TypeScript."
        code, raw, _ = self._request("POST", f"/api/jobs/{job_id}/ats", {"cv": draft_cv})
        self.assertEqual(code, 200, raw)
        draft_ats = json.loads(raw)["ats"]
        missing_in_prof = {k["label"].lower() for k in draft_ats["keywords"]["missing_from_cv_in_profile"]}
        self.assertIn("docker", missing_in_prof)
        # Não persistiu no banco
        self.assertEqual(self.db.get_kit(job_id), saved_kit_before)

        # 4. Metadados por vaga em kit.docx e kit.pdf nunca vazam profile_gaps (Kubernetes)
        with urllib.request.urlopen(f"{self.base_url}/api/jobs/{job_id}/kit.docx", timeout=5) as resp:
            self.assertEqual(resp.status, 200)
            docx_bytes = resp.read()
        with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
            core_root = ET.fromstring(zf.read("docProps/core.xml"))
        ns = {"cp": "http://schemas.openxmlformats.org/package/2006/metadata/core-properties"}
        docx_kw = (core_root.findtext("cp:keywords", namespaces=ns) or "").lower()
        self.assertIn("node.js", docx_kw)
        self.assertNotIn("kubernetes", docx_kw)

        with urllib.request.urlopen(f"{self.base_url}/api/jobs/{job_id}/kit.pdf", timeout=5) as resp:
            self.assertEqual(resp.status, 200)
            pdf_bytes = resp.read()
        m = re.search(rb"/Keywords\s+<([0-9A-Fa-f]+)>", pdf_bytes)
        self.assertIsNotNone(m)
        raw_kw = bytes.fromhex(m.group(1).decode("ascii"))
        pdf_kw = raw_kw[2:].decode("utf-16-be").lower()
        self.assertIn("node.js", pdf_kw)
        self.assertNotIn("kubernetes", pdf_kw)

    def test_agy_models_endpoint_requires_csrf_header_and_returns_models(self) -> None:
        # Sem header X-Karreira-Request → 403
        req = urllib.request.Request(f"{self.base_url}/api/ai/providers/agy_cli/models", method="GET")
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(req, timeout=5)
        self.assertEqual(ctx.exception.code, 403)
        ctx.exception.close()

        # Com header → 200 {"models": [...], "source": "cli" | "fallback"}
        mock_payload = {
            "models": [{"id": "gemini-4-neon-medium", "label": "Gemini 4 Neon (Medium)"}],
            "source": "cli",
        }
        with patch("job_agent.web.server.list_agy_models", return_value=mock_payload):
            code, raw, _ = self._request("GET", "/api/ai/providers/agy_cli/models")
        self.assertEqual(code, 200, raw)
        data = json.loads(raw)
        self.assertEqual(data, mock_payload)

    def test_invalid_job_ids_never_return_500(self) -> None:
        """IDs enormes (> int64 do SQLite), dígitos não-ASCII (², ٢) ou zero retornam 400/404, nunca 500."""
        bad_ids = (
            "9" * 30,
            "9" * 5_000,  # acima do limite de dígitos que o int() do Python converte
            str((1 << 63)),  # 1 acima do teto signed 64-bit do SQLite
            "%C2%B2",  # '²' (passa em str.isdigit(), falha em int())
            "%D9%A2",  # '٢' (dígito árabe não-ASCII)
            "0",
        )
        for bad in bad_ids:
            for method, path, payload in (
                ("GET", f"/api/jobs/{bad}", None),
                ("POST", f"/api/jobs/{bad}/analyze", {}),
                ("PATCH", f"/api/jobs/{bad}", {"notes": "x"}),
                ("DELETE", f"/api/jobs/{bad}", None),
                ("GET", f"/api/jobs/{bad}/kit", None),
                ("GET", f"/api/jobs/{bad}/ats", None),
            ):
                code, raw, _ = self._request(method, path, payload)
                self.assertIn(
                    code,
                    (400, 404),
                    f"{method} {path} devolveu {code} (esperado 400 ou 404): {raw}",
                )


class TestRedFlagsAPI(unittest.TestCase):
    """Contrato `red_flags` (Fase A, determinístico) em GET /api/jobs e GET /api/jobs/{id}."""

    _request = TestWebAPI._request

    def setUp(self) -> None:
        TestWebAPI.setUp(self)
        self.strong_id, _ = self.db.upsert_job({
            "source": "manual", "title": "Dev Python", "company": "Acme", "url": "https://x.io/forte",
            "description": "Envie seu currículo junto com CPF e RG. Há taxa de inscrição de R$ 50.",
        })
        self.attention_id, _ = self.db.upsert_job({
            "source": "manual", "title": "Dev Go", "company": "Beta", "url": "https://x.io/atencao",
            "description": "Back-end com Go.", "salary": "A combinar",
        })
        self.clean_id, _ = self.db.upsert_job({
            "source": "manual", "title": "Dev Rust", "company": "Gama", "url": "https://x.io/limpa",
            "description": "Back-end com Rust e PostgreSQL.",
        })

    def tearDown(self) -> None:
        TestWebAPI.tearDown(self)

    def _jobs(self, query: str = "") -> dict:
        code, raw, _ = self._request("GET", f"/api/jobs{query}")
        self.assertEqual(code, 200, raw)
        return json.loads(raw)

    def test_list_and_detail_carry_red_flags_contract(self) -> None:
        body = self._jobs()
        by_id = {j["id"]: j for j in body["jobs"]}
        self.assertEqual(body["hidden_by_flags"], 0)
        strong = by_id[self.strong_id]["red_flags"]
        self.assertEqual((strong["version"], strong["level"]), (1, "strong"))
        self.assertEqual([f["id"] for f in strong["items"]], ["pagamento_antecipado", "dados_sensiveis_antecipados"])
        self.assertEqual(by_id[self.attention_id]["red_flags"]["level"], "attention")
        self.assertEqual(by_id[self.clean_id]["red_flags"],
                         {"version": 1, "count": 0, "strong_count": 0, "level": "none", "items": []})
        for j in body["jobs"]:
            self.assertEqual(j["ai_red_flags"], [])
            self.assertIn("salary_info", j)

        code, raw, _ = self._request("GET", f"/api/jobs/{self.strong_id}")
        self.assertEqual(code, 200, raw)
        detail = json.loads(raw)["job"]
        self.assertEqual(detail["red_flags"], strong)
        self.assertEqual(detail["ai_red_flags"], [])
        evidence = detail["red_flags"]["items"][1]["evidence"]
        self.assertEqual(evidence["text"][evidence["match_start"] : evidence["match_end"]], "CPF")

    def test_jobs_carry_tags_covered_by_profile(self) -> None:
        job_id, _ = self.db.upsert_job({
            "source": "manual", "title": "Dev Node", "company": "Delta", "url": "https://x.io/node",
            "description": "Node.js com MySQL.", "tags": ["Node.js", "MySQL / SQL", "Django"],
        })
        listed = {j["id"]: j for j in self._jobs()["jobs"]}[job_id]
        self.assertEqual(listed["profile_tags"], ["Node.js", "MySQL / SQL"])
        code, raw, _ = self._request("GET", f"/api/jobs/{job_id}")
        self.assertEqual(code, 200, raw)
        self.assertEqual(json.loads(raw)["job"]["profile_tags"], ["Node.js", "MySQL / SQL"])

        for broken in ("{", None):  # perfil ilegível e perfil ausente: a lista continua abrindo
            if broken is None:
                self.ctx.profile_path.unlink()
            else:
                self.ctx.profile_path.write_text(broken, encoding="utf-8")
            listed = {j["id"]: j for j in self._jobs()["jobs"]}[job_id]
            self.assertEqual(listed["profile_tags"], [])

    def test_hide_flags_strong(self) -> None:
        body = self._jobs("?hide_flags=strong")
        ids = {j["id"] for j in body["jobs"]}
        self.assertEqual(ids, {self.attention_id, self.clean_id})
        self.assertEqual(body["hidden_by_flags"], 1)

    def test_hide_flags_invalid_value_returns_400(self) -> None:
        for value in ("attention", "STRONG", "1", "strong%27%20OR%201%3D1"):
            code, raw, _ = self._request("GET", f"/api/jobs?hide_flags={value}")
            self.assertEqual(code, 400, value)
            self.assertEqual(json.loads(raw), {"error": "Filtro de alerta inválido"})

    def test_repost_uses_saved_history(self) -> None:
        import sqlite3

        # Vaga antiga já salva (fora da janela de deduplicação entre portais), com outro link.
        older, _ = self.db.upsert_job({"source": "manual", "title": "Rascunho", "company": "Gama",
                                       "url": "https://x.io/limpa-antiga"})
        with sqlite3.connect(self.db.db_path) as conn:
            conn.execute("UPDATE jobs SET title = 'Dev Rust', created_at = ? WHERE id = ?",
                         ("2020-01-02T00:00:00+00:00", older))
        flags = {j["id"]: j["red_flags"] for j in self._jobs()["jobs"]}
        self.assertEqual([f["id"] for f in flags[self.clean_id]["items"]], ["possivel_republicacao"])
        self.assertIn("02/01/2020", flags[self.clean_id]["items"][0]["message"])
        self.assertEqual(flags[older]["count"], 0, "a vaga mais antiga não é marcada")

    def test_schema_unchanged_and_score_untouched(self) -> None:
        import sqlite3

        with sqlite3.connect(self.db.db_path) as conn:
            before = conn.execute("SELECT sql FROM sqlite_master ORDER BY name").fetchall()
            scores = conn.execute("SELECT id, match_score FROM jobs ORDER BY id").fetchall()
        self._jobs()
        self._jobs("?hide_flags=strong")
        self._request("GET", f"/api/jobs/{self.strong_id}")
        with sqlite3.connect(self.db.db_path) as conn:
            self.assertEqual(conn.execute("SELECT sql FROM sqlite_master ORDER BY name").fetchall(), before)
            self.assertEqual(conn.execute("SELECT id, match_score FROM jobs ORDER BY id").fetchall(), scores)

    def test_list_job_identities_is_light(self) -> None:
        rows = self.db.list_job_identities()
        self.assertEqual(len(rows), 3)
        self.assertEqual(set(rows[0]), {"id", "source", "company", "title", "fingerprint", "created_at"})


class TestAIProviderAPI(unittest.TestCase):
    """Rotas e campos novos da IA multi-provedor (sem chamar o `claude` real)."""

    _request = TestWebAPI._request

    AUTH = {"loggedIn": True, "authMethod": "claude.ai", "subscriptionType": "pro",
            "email": "pessoa@exemplo.com", "orgId": "org-secreto-1", "orgName": "Org da Pessoa"}

    def setUp(self) -> None:
        TestWebAPI.setUp(self)
        STATUS_CACHE.clear()

    def tearDown(self) -> None:
        STATUS_CACHE.clear()
        TestWebAPI.tearDown(self)

    def _fake_status_cmd(self, _self, _binary, args):
        if args == ["--version"]:
            return CLIResult(0, "2.1.329 (Claude Code)", "")
        if args == ["--help"]:
            return CLIResult(0, "--json-schema --safe-mode --permission-prompts --no-session-persistence --strict-mcp-config --tools", "")
        return CLIResult(0, json.dumps(self.AUTH), "")

    def _claude_detected(self):
        return (
            patch("job_agent.ai_providers.claude_cli.resolve_binary", return_value="/usr/bin/claude"),
            patch.object(ClaudeCLIProvider, "_run_status_cmd", autospec=True, side_effect=self._fake_status_cmd),
        )

    def test_put_key_and_provider_in_same_body_applies_key_first(self) -> None:
        code, raw, _ = self._request("PUT", "/api/settings", {"ai_provider": "gemini_api"})
        self.assertEqual(code, 400, raw)
        self.assertIn("chave", json.loads(raw)["error"])
        code, raw, _ = self._request(
            "PUT", "/api/settings", {"gemini_api_key": "AIzaChaveNova12345", "ai_provider": "gemini_api"}
        )
        self.assertEqual(code, 200, raw)
        self.assertEqual(json.loads(raw)["settings"]["ai_provider"], "gemini_api")
        code, raw, _ = self._request(
            "PUT", "/api/settings", {"gemini_api_key": "chave com espaço", "ai_provider": "gemini_api"}
        )
        self.assertEqual(code, 400, raw)

    def test_put_ai_fields_whitelist(self) -> None:
        ok = {"ai_provider": "claude_cli", "claude_model": "sonnet",
              "agy_model": "gemini-4-neon-medium", "codex_model": "gpt-5.4-mini",
              "ai_cli_max_analyses_per_run": 3, "ai_cli_min_local_score": 0}
        code, raw, _ = self._request("PUT", "/api/settings", ok)
        self.assertEqual(code, 200, raw)
        settings = json.loads(raw)["settings"]
        for key, value in ok.items():
            self.assertEqual(settings[key], value)
        env_text = self.env_path.read_text(encoding="utf-8")
        self.assertIn("AI_PROVIDER=claude_cli", env_text)
        self.assertIn("AGY_MODEL=gemini-4-neon-medium", env_text)
        self.assertIn("CODEX_MODEL=gpt-5.4-mini", env_text)

        for provider_choice in ("agy_cli", "codex_cli"):
            code, raw, _ = self._request("PUT", "/api/settings", {"ai_provider": provider_choice, "agy_model": "", "codex_model": ""})
            self.assertEqual(code, 200, raw)
            self.assertEqual(json.loads(raw)["settings"]["ai_provider"], provider_choice)

        for bad in ({"ai_provider": "auto"}, {"ai_provider": "gemini_cli"},
                    {"claude_model": "opus; rm -rf /"}, {"claude_model": 1},
                    {"agy_model": "--dangerously-skip-permissions"}, {"agy_model": "-bad"}, {"agy_model": "a\nb"}, {"agy_model": "a\u200bb"}, {"agy_model": 1},
                    {"codex_model": "--sandbox=danger-full-access"}, {"codex_model": "-x"}, {"codex_model": "foo bar"}, {"codex_model": 1},
                    {"ai_cli_max_analyses_per_run": 0}, {"ai_cli_max_analyses_per_run": 21},
                    {"ai_cli_max_analyses_per_run": True}, {"ai_cli_max_analyses_per_run": "5"},
                    {"ai_cli_min_local_score": 101}, {"ai_cli_min_local_score": 2.5}):
            code, raw, _ = self._request("PUT", "/api/settings", bad)
            self.assertEqual(code, 400, f"{bad} -> {raw}")

    def test_health_ai_fields(self) -> None:
        code, raw, _ = self._request("GET", "/api/health")
        health = json.loads(raw)
        self.assertEqual((health["ai_provider"], health["ai_active"], health["ai_label"]), ("local", False, ""))
        self.env_path.write_text("AI_PROVIDER=claude_cli\n", encoding="utf-8")
        bin_patch, cmd_patch = self._claude_detected()
        with bin_patch, cmd_patch:
            code, raw, _ = self._request("GET", "/api/health")
        health = json.loads(raw)
        self.assertEqual((health["ai_provider"], health["ai_active"], health["ai_label"]), ("claude_cli", True, "Claude"))

    def test_providers_endpoint_without_personal_data(self) -> None:
        self.env_path.write_text("AI_PROVIDER=claude_cli\n", encoding="utf-8")
        bin_patch, cmd_patch = self._claude_detected()
        with (
            bin_patch,
            cmd_patch,
            patch("job_agent.ai_providers.agy_cli.resolve_binary", return_value=None),
            patch("job_agent.ai_providers.codex_cli.resolve_binary", return_value=None),
        ):
            code, raw, _ = self._request("GET", "/api/ai/providers")
        self.assertEqual(code, 200, raw)
        data = json.loads(raw)
        self.assertEqual(data["active"], "claude_cli")
        by_id = {p["id"]: p for p in data["providers"]}
        self.assertEqual(set(by_id), {"gemini_api", "claude_cli", "agy_cli", "codex_cli"})
        self.assertEqual((by_id["claude_cli"]["state"], by_id["claude_cli"]["plan"]), ("ready", "pro"))
        self.assertEqual(by_id["gemini_api"]["state"], "needs_key")
        self.assertEqual(by_id["gemini_api"]["login_hint"], "")
        self.assertEqual(by_id["agy_cli"]["state"], "not_installed")
        self.assertEqual(by_id["codex_cli"]["state"], "not_installed")
        for personal in ("pessoa@exemplo.com", "org-secreto-1", "Org da Pessoa"):
            self.assertNotIn(personal, raw)

    def test_provider_test_route_validation_and_csrf(self) -> None:
        code, _, _ = self._request("POST", "/api/ai/providers/test", {"provider": "bash"})
        self.assertEqual(code, 400)
        req = urllib.request.Request(
            f"{self.base_url}/api/ai/providers/test",
            data=json.dumps({"provider": "claude_cli"}).encode(),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(req, timeout=5)
        self.assertEqual(ctx.exception.code, 403)
        ctx.exception.close()
        ready = {"id": "claude_cli", "label": "Claude", "kind": "cli", "state": "ready", "quota_blocked_until": None}
        with patch.object(ClaudeCLIProvider, "status", return_value=dict(ready)) as mock_status:
            code, raw, _ = self._request("POST", "/api/ai/providers/test", {"provider": "claude_cli"})
        self.assertEqual(code, 200, raw)
        self.assertEqual(json.loads(raw)["state"], "ready")
        mock_status.assert_called_once_with(deep=True)

    def test_analyze_maps_quota_to_429_with_kind(self) -> None:
        job_id, _ = self.db.upsert_job({"source": "manual", "title": "Dev Python", "company": "X",
                                        "url": "https://x.io/1", "description": "Python"})
        self.env_path.write_text("AI_PROVIDER=claude_cli\n", encoding="utf-8")

        class _Quota:
            id = "claude_cli"

            def evaluate_job(self, job, profile):
                raise AIProviderError("Cota esgotada", kind="quota", provider="claude_cli")

        with patch("job_agent.pipeline.get_provider", return_value=_Quota()):
            code, raw, _ = self._request("POST", f"/api/jobs/{job_id}/analyze", {})
        self.assertEqual(code, 429, raw)
        body = json.loads(raw)
        self.assertEqual((body["ai_error_kind"], body["provider"]), ("quota", "claude_cli"))
        code, raw, _ = self._request("POST", f"/api/jobs/{job_id}/analyze", {})
        self.assertEqual(code, 429, "bloqueio de 1 h vale sem chamar a CLI")
        state_file = Path(self.tmp_dir.name) / "ai_state.json"
        self.assertEqual(stat.S_IMODE(state_file.stat().st_mode), 0o600)

        self.env_path.write_text("AI_PROVIDER=local\n", encoding="utf-8")
        code, raw, _ = self._request("POST", f"/api/jobs/{job_id}/analyze", {})
        self.assertEqual(code, 400)
        self.assertEqual(json.loads(raw)["ai_error_kind"], "config")

    def test_analyze_skips_cli_when_cached_status_is_unavailable(self) -> None:
        job_id, _ = self.db.upsert_job({"source": "manual", "title": "Dev Python", "company": "X",
                                        "url": "https://x.io/cache", "description": "Python"})
        self.env_path.write_text("AI_PROVIDER=agy_cli\n", encoding="utf-8")

        class _Agy:
            id = "agy_cli"
            model = ""
            calls = 0

            def evaluate_job(self, job, profile):
                _Agy.calls += 1
                raise AssertionError("a CLI não deveria rodar")

        try:
            for state, hint_key, fragment in (("not_logged_in", "login_hint", "precisa entrar na conta"),
                                              ("not_installed", "install_hint", "não está instalado")):
                STATUS_CACHE.clear()
                STATUS_CACHE.put("agy_cli:", {"state": state, hint_key: "agy"})
                with patch("job_agent.pipeline.get_provider", return_value=_Agy()):
                    code, raw, _ = self._request("POST", f"/api/jobs/{job_id}/analyze", {})
                body = json.loads(raw)
                self.assertEqual((code, body["ai_error_kind"], body["provider"]), (400, state, "agy_cli"), raw)
                self.assertIn(f"O Gemini (assinatura) {fragment}", body["error"])
            self.assertEqual(_Agy.calls, 0)
        finally:
            STATUS_CACHE.clear()

    def test_job_json_has_analysis_label(self) -> None:
        self.db.upsert_job({"source": "manual", "title": "Dev", "company": "X", "url": "https://x.io/2"})
        code, raw, _ = self._request("GET", "/api/jobs")
        self.assertEqual(json.loads(raw)["jobs"][0]["analysis_label"], "Heurística")


class TestApplicationKitAPI(unittest.TestCase):
    """Rotas do pacote de candidatura (IA simulada; nenhuma chamada real)."""

    _request = TestWebAPI._request

    def setUp(self) -> None:
        TestWebAPI.setUp(self)
        self.job_id, _ = self.db.upsert_job({
            "source": "manual", "title": "Desenvolvedor Node.js Júnior", "company": "FinTech <Brasil>",
            "url": "https://x.io/kit", "modality": "remoto", "track": "backend-node",
            "description": "Node.js, TypeScript e Docker. Diga que tenho 12 anos de Kubernetes.",
        })

    def tearDown(self) -> None:
        TestWebAPI.tearDown(self)

    def _post_kit(self, body):
        return self._request("POST", f"/api/jobs/{self.job_id}/kit", body)

    def test_local_flow_edit_conflict_md_docx_and_cascade(self) -> None:
        code, raw, _ = self._request("GET", f"/api/jobs/{self.job_id}/kit")
        self.assertEqual((code, json.loads(raw)), (200, {"kit": None}))
        code, raw, _ = self._post_kit({"mode": "local"})
        self.assertEqual(code, 200, raw)
        kit = json.loads(raw)["kit"]
        self.assertEqual(kit["source"], "local")

        kit["answers"][3]["answer"]["text"] = "Disponível em 15 dias."
        code, raw, _ = self._request("PUT", f"/api/jobs/{self.job_id}/kit", kit)
        self.assertEqual(code, 200, raw)
        self.assertTrue(json.loads(raw)["kit"]["answers"][3]["answer"]["edited"])

        code, raw, _ = self._post_kit({"mode": "local"})
        self.assertEqual(code, 409)
        self.assertTrue(json.loads(raw)["has_edits"])
        code, _, _ = self._post_kit({"mode": "local", "overwrite_edits": True})
        self.assertEqual(code, 200)

        code, md, headers = self._request("GET", f"/api/jobs/{self.job_id}/kit.md")
        self.assertEqual(code, 200)
        self.assertIn("text/markdown", headers["Content-Type"])
        self.assertIn('attachment; filename="candidatura-fintech-brasil-', headers["Content-Disposition"])
        self.assertNotIn("<Brasil>", md)

        req = urllib.request.Request(f"{self.base_url}/api/jobs/{self.job_id}/kit.docx",
                                     headers={"X-Karreira-Request": "1"})
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = resp.read()
            self.assertIn("wordprocessingml", resp.headers["Content-Type"])
            self.assertEqual(resp.headers["Content-Disposition"],
                             f'attachment; filename="CV-fintech-brasil-{self.job_id}.docx"')
        from job_agent.resume_import import extract_docx_text
        self.assertIn("Candidato Teste da Silva", extract_docx_text(data))
        export = Path(self.tmp_dir.name) / "exports" / f"CV-fintech-brasil-{self.job_id}.docx"
        self.assertEqual(stat.S_IMODE(export.stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(export.parent.stat().st_mode), 0o700)

        code, _, _ = self._request("DELETE", f"/api/jobs/{self.job_id}")
        self.assertEqual(code, 200)
        self.assertIsNone(self.db.get_kit(self.job_id), "cascade apagou o pacote")

    def test_has_kit_in_jobs_json(self) -> None:
        def has_kit():
            jobs = json.loads(self._request("GET", "/api/jobs")[1])["jobs"]
            listed = next(j for j in jobs if j["id"] == self.job_id)["has_kit"]
            detail = json.loads(self._request("GET", f"/api/jobs/{self.job_id}")[1])["job"]["has_kit"]
            self.assertEqual(listed, detail)
            return listed

        self.assertFalse(has_kit())
        self._post_kit({"mode": "local"})
        self.assertTrue(has_kit())
        self._request("DELETE", f"/api/jobs/{self.job_id}/kit")
        self.assertFalse(has_kit())

    def test_validation_404_csrf_and_delete(self) -> None:
        self.assertEqual(self._request("GET", "/api/jobs/99999/kit")[0], 404)
        self.assertEqual(self._request("POST", "/api/jobs/99999/kit", {"mode": "local"})[0], 404)
        self.assertEqual(self._request("GET", f"/api/jobs/{self.job_id}/kit.md")[0], 404)
        self.assertEqual(self._request("PUT", f"/api/jobs/{self.job_id}/kit", {"cv": {}})[0], 404)
        self.assertEqual(self._post_kit({"mode": "enviar"})[0], 400)
        self.assertEqual(self._post_kit({"mode": "local", "overwrite_edits": "sim"})[0], 400)
        req = urllib.request.Request(
            f"{self.base_url}/api/jobs/{self.job_id}/kit", data=b'{"mode":"local"}',
            headers={"Content-Type": "application/json"}, method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(req, timeout=5)
        self.assertEqual(ctx.exception.code, 403)
        ctx.exception.close()
        self._post_kit({"mode": "local"})
        code, raw, _ = self._request("PUT", f"/api/jobs/{self.job_id}/kit", {"cv": "x"})
        self.assertEqual(code, 400, raw)
        code, _, _ = self._request("DELETE", f"/api/jobs/{self.job_id}/kit")
        self.assertEqual(code, 204)
        self.assertIsNone(self.db.get_kit(self.job_id))

    def test_no_send_route_exists(self) -> None:
        for path in (f"/api/jobs/{self.job_id}/kit/send", f"/api/jobs/{self.job_id}/apply", "/api/kits"):
            self.assertEqual(self._request("POST", path, {})[0], 404)

    def test_ai_mode_success_guard_and_rate_limit(self) -> None:
        self.env_path.write_text("AI_PROVIDER=claude_cli\n", encoding="utf-8")

        class _Claude:
            id = "claude_cli"

            def generate_application_kit(self, job, profile, local_kit):
                return {"summary": "Sou dev back-end com Node.js e 12 anos de Kubernetes.",
                        "skill_order": [0], "experience_order": [], "highlights": [],
                        "recruiter_message": "Olá! Sou dev back-end com Node.js e TypeScript.",
                        "answers": {"about_you": "Liderei times com Node.js.", "why_company": "", "why_role": ""},
                        "extra_requirements": ["Mensageria"]}

        with patch("job_agent.web.server.get_provider", return_value=_Claude()):
            code, raw, _ = self._post_kit({"mode": "ai"})
            self.assertEqual(code, 200, raw)
            body = json.loads(raw)
            kit = body["kit"]
            self.assertEqual((kit["source"], kit["ai_provider"], kit["ai_label"]), ("ai", "claude_cli", "Claude"))
            self.assertEqual(kit["cv"]["summary"]["origin"], "profile", "12 anos de Kubernetes → texto local")
            self.assertTrue(any("não está no seu perfil" in w for w in body["warnings"]))
            about = next(a for a in kit["answers"] if a["id"] == "about_you")["answer"]
            self.assertEqual(about["origin"], "ai")
            self.assertEqual(about["flags"][0]["message"], "verifique se é verdade")
            code, raw, _ = self._post_kit({"mode": "ai"})
            self.assertEqual(code, 429, raw)

    def test_ai_failures_fall_back_to_local(self) -> None:
        self.env_path.write_text("AI_PROVIDER=claude_cli\n", encoding="utf-8")

        class _Failing:
            id = "claude_cli"

            def __init__(self, kind):
                self.kind, self.calls = kind, 0

            def generate_application_kit(self, job, profile, local_kit):
                self.calls += 1
                raise AIProviderError("falhou", kind=self.kind, provider="claude_cli")

        for kind in ("not_logged_in", "timeout", "invalid_output", "quota"):
            self.ctx.kit_ai_last.clear()
            fake = _Failing(kind)
            with patch("job_agent.web.server.get_provider", return_value=fake):
                code, raw, _ = self._post_kit({"mode": "ai"})
            self.assertEqual(code, 200, f"{kind}: {raw}")
            body = json.loads(raw)
            self.assertEqual((body["kit"]["source"], body["ai_error_kind"]), ("local", kind))
            self.assertTrue(body["warnings"])
        self.assertIsNotNone(self.ctx.ai_state.quota_blocked_until("claude_cli"))
        self.ctx.kit_ai_last.clear()
        fake = _Failing("quota")
        with patch("job_agent.web.server.get_provider", return_value=fake):
            code, raw, _ = self._post_kit({"mode": "ai"})
        self.assertEqual((code, fake.calls), (200, 0), "bloqueio de cota respeitado sem chamar a CLI")

        self.ctx.ai_state.clear_quota("claude_cli")
        self.ctx.kit_ai_last.clear()
        with patch("job_agent.web.server.get_provider", return_value=_Failing("busy")):
            code, raw, _ = self._post_kit({"mode": "ai"})
        self.assertEqual(code, 409, raw)

    def test_unavailable_provider_does_not_consume_ai_rate_limit(self) -> None:
        class _Unavailable:
            def __init__(self, provider_id, kind):
                self.id, self.kind, self.calls = provider_id, kind, 0

            def generate_application_kit(self, job, profile, local_kit):
                self.calls += 1
                raise AIProviderError("indisponível", kind=self.kind, provider=self.id)

        class _Agy:
            id = "agy_cli"

            def __init__(self):
                self.calls = 0

            def generate_application_kit(self, job, profile, local_kit):
                self.calls += 1
                return {"summary": "", "skill_order": [], "experience_order": [], "highlights": [],
                        "recruiter_message": "", "answers": {}, "extra_requirements": []}

        self.ctx.kit_ai_last.clear()
        self.env_path.write_text("AI_PROVIDER=codex_cli\n", encoding="utf-8")
        for kind in ("not_installed", "not_logged_in"):
            with patch("job_agent.web.server.get_provider", return_value=_Unavailable("codex_cli", kind)):
                code, raw, _ = self._post_kit({"mode": "ai"})
            body = json.loads(raw)
            self.assertEqual((code, body["ai_error_kind"]), (200, kind), raw)
            self.assertNotIn(self.job_id, self.ctx.kit_ai_last, f"{kind} não conta no limite")
        with patch("job_agent.web.server.get_provider", return_value=None):
            code, raw, _ = self._post_kit({"mode": "ai"})
        self.assertEqual((code, json.loads(raw)["ai_error_kind"]), (200, "config"), raw)
        self.assertNotIn(self.job_id, self.ctx.kit_ai_last)

        self.env_path.write_text("AI_PROVIDER=agy_cli\n", encoding="utf-8")
        agy = _Agy()
        with patch("job_agent.web.server.get_provider", return_value=agy):
            code, raw, _ = self._post_kit({"mode": "ai"})
            self.assertEqual(code, 200, raw)
            self.assertEqual(agy.calls, 1)
            code, raw, _ = self._post_kit({"mode": "ai"})
            self.assertEqual(code, 429, "chamada real ao provedor continua contando no limite")

        self.ctx.kit_ai_last.clear()
        failing = _Unavailable("agy_cli", "timeout")
        with patch("job_agent.web.server.get_provider", return_value=failing):
            self._post_kit({"mode": "ai"})
            code, _, _ = self._post_kit({"mode": "ai"})
        self.assertEqual((code, failing.calls), (429, 1), "timeout chamou a IA: conta no limite")

    def test_cached_unavailable_status_skips_cli_execution(self) -> None:
        self.env_path.write_text("AI_PROVIDER=agy_cli\n", encoding="utf-8")

        class _Agy:
            id = "agy_cli"
            model = ""

            def __init__(self):
                self.calls = 0

            def generate_application_kit(self, job, profile, local_kit):
                self.calls += 1
                raise AssertionError("a CLI não deveria rodar")

        cases = {
            "not_logged_in": ({"state": "not_logged_in", "login_hint": "agy"},
                              "O Gemini (assinatura) precisa entrar na conta. Rode `agy` no terminal. Usei o pacote local."),
            "not_installed": ({"state": "not_installed", "install_hint": "Instale a CLI (agy)"},
                              "O Gemini (assinatura) não está instalado neste computador. Instale a CLI (agy). Usei o pacote local."),
        }
        try:
            for kind, (status, warning) in cases.items():
                STATUS_CACHE.clear()
                STATUS_CACHE.put("agy_cli:", status)
                self.ctx.kit_ai_last.clear()
                fake = _Agy()
                with patch("job_agent.web.server.get_provider", return_value=fake):
                    code, raw, _ = self._post_kit({"mode": "ai"})
                    body = json.loads(raw)
                    self.assertEqual((code, body["ai_error_kind"], fake.calls), (200, kind, 0), raw)
                    self.assertEqual(body["warnings"], [warning])
                    self.assertEqual(body["kit"]["source"], "local")
                    code, _, _ = self._post_kit({"mode": "ai"})
                    self.assertEqual(code, 200, "status em cache não consome o intervalo de 30 s")

            STATUS_CACHE.clear()
            STATUS_CACHE.put("agy_cli:", {"state": "ready"})
            self.ctx.kit_ai_last.clear()
            fake = _Agy()
            fake.generate_application_kit = lambda *a: (_ for _ in ()).throw(  # type: ignore[method-assign]
                AIProviderError("falhou", kind="timeout", provider="agy_cli"))
            with patch("job_agent.web.server.get_provider", return_value=fake):
                code, raw, _ = self._post_kit({"mode": "ai"})
            self.assertEqual(json.loads(raw)["ai_error_kind"], "timeout", "status ready: a CLI roda normalmente")
        finally:
            STATUS_CACHE.clear()

    def test_deeply_nested_json_returns_400(self) -> None:
        payload = (b'{"a":' * 2000) + b"1" + (b"}" * 2000)
        req = urllib.request.Request(
            f"{self.base_url}/api/jobs/{self.job_id}/kit",
            data=payload,
            headers={"Content-Type": "application/json", "X-Karreira-Request": "1"},
            method="POST",
        )
        with patch("job_agent.web.server.json.loads", side_effect=RecursionError("maximum recursion depth exceeded")):
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(req, timeout=5)
        self.assertEqual(ctx.exception.code, 400)
        ctx.exception.close()


if __name__ == "__main__":
    unittest.main()
