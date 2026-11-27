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

from job_agent.config import load_profile, save_profile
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
        self.assertEqual(analyzed["salary_info"]["source"], "gemini")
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


if __name__ == "__main__":
    unittest.main()
