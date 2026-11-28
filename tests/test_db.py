"""Testes da camada SQLite: deduplicação, preservação de status e filtros."""

import sqlite3
import tempfile
import unittest
import unittest.mock
from pathlib import Path

from job_agent.db import JobDatabase, compute_fingerprint
from job_agent.exporter import export_markdown, modality_label
from job_agent.models import JobAnalysis


class TestJobDatabase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db = JobDatabase(Path(self.tmp_dir.name) / "test_jobs.db")
        self.db.init_db()

    def tearDown(self) -> None:
        self.tmp_dir.cleanup()

    def test_fingerprint_ignores_utm_and_trailing_slash(self) -> None:
        fp1 = compute_fingerprint(
            "https://empresa.gupy.io/jobs/123/?utm_source=linkedin&utm_medium=social",
            "gupy",
            "Empresa",
            "Dev Node",
        )
        fp2 = compute_fingerprint(
            "https://EMPRESA.gupy.io/jobs/123",
            "gupy",
            "Empresa",
            "Dev Node",
        )
        self.assertEqual(fp1, fp2)

    def test_upsert_preserves_user_status_notes_and_gemini_analysis(self) -> None:
        job_id, is_new = self.db.upsert_job(
            {
                "source": "gupy",
                "title": "Dev Back-end Node.js Júnior",
                "company": "Empresa Alpha",
                "url": "https://alpha.gupy.io/jobs/42?utm_source=feed",
                "location": "Remoto (Brasil)",
                "modality": "remoto",
                "seniority": "junior",
                "description": "Node.js + TypeScript",
                "tags": ["Node.js", "TypeScript"],
                "match_score": 70,
                "analysis_source": "heuristic",
                "ai_summary": "Resumo heurístico",
            }
        )
        self.assertTrue(is_new)

        self.db.update_job_user_fields(
            job_id, status="aplicada", notes="Enviei CV dia 21/11"
        )
        self.db.update_job_analysis(
            job_id,
            JobAnalysis(
                match_score=91,
                analysis_source="gemini",
                summary="Resumo oficial do Gemini",
                strengths=["Node.js", "OWASP"],
                gaps=["Redis"],
                cv_tips=["Destacar experiência com Node.js"],
                pitch="Olá recrutador!",
            ),
        )

        # Re-upsert com URL com trailing slash e apenas análise heurística
        job_id2, is_new2 = self.db.upsert_job(
            {
                "source": "gupy",
                "title": "Dev Back-end Node.js Júnior",
                "company": "Empresa Alpha",
                "url": "https://alpha.gupy.io/jobs/42/",
                "location": "Remoto (Brasil)",
                "modality": "remoto",
                "seniority": "junior",
                "description": "Node.js + TypeScript + Docker (descrição maior)",
                "tags": ["Node.js", "TypeScript", "Docker"],
                "match_score": 60,
                "analysis_source": "heuristic",
                "ai_summary": "Não deve sobrescrever Gemini",
            }
        )
        self.assertFalse(is_new2)
        self.assertEqual(job_id, job_id2)

        saved = self.db.get_job(job_id)
        assert saved is not None
        self.assertEqual(saved["status"], "aplicada")
        self.assertEqual(saved["notes"], "Enviei CV dia 21/11")
        self.assertEqual(saved["analysis_source"], "gemini")
        self.assertEqual(saved["match_score"], 91)
        self.assertEqual(saved["ai_summary"], "Resumo oficial do Gemini")
        self.assertIn("Docker", saved["description"])

    def test_combined_filters_and_stats(self) -> None:
        self.db.upsert_job(
            {
                "source": "gupy",
                "title": "Dev Node.js Santos",
                "company": "Porto Tech",
                "url": "https://porto.gupy.io/jobs/1",
                "modality": "hibrido",
                "seniority": "junior",
                "tags": ["Node.js", "AWS"],
                "match_score": 84,
                "analysis_source": "gemini",
            }
        )
        id_two, _ = self.db.upsert_job(
            {
                "source": "github",
                "title": "Backend TypeScript Remoto",
                "company": "CloudBR",
                "url": "https://github.com/backend-br/vagas/issues/99",
                "modality": "remoto",
                "seniority": "pleno",
                "tags": ["TypeScript", "Docker"],
                "match_score": 52,
                "analysis_source": "heuristic",
            }
        )
        self.db.update_job_user_fields(id_two, status="salva")

        filtered = self.db.list_jobs(
            modality="hibrido", min_score=80, query="Porto"
        )
        self.assertEqual(len(filtered), 1)
        self.assertEqual(filtered[0]["company"], "Porto Tech")

        stats = self.db.get_stats()
        self.assertEqual(stats["total"], 2)
        self.assertEqual(stats["high_match"], 1)
        self.assertEqual(stats["gemini_analyzed"], 1)
        self.assertEqual(stats["by_status"]["nova"], 1)
        self.assertEqual(stats["by_status"]["salva"], 1)


    def test_migration_is_idempotent(self) -> None:
        legacy_path = Path(self.tmp_dir.name) / "legacy.db"
        conn = sqlite3.connect(legacy_path)
        conn.executescript(
            """
            CREATE TABLE jobs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                fingerprint TEXT NOT NULL UNIQUE,
                source TEXT NOT NULL, title TEXT NOT NULL, company TEXT NOT NULL,
                url TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '',
                modality TEXT NOT NULL DEFAULT 'nao_informado',
                seniority TEXT NOT NULL DEFAULT 'nao_informado',
                salary TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
                tags_json TEXT NOT NULL DEFAULT '[]', match_score INTEGER NOT NULL DEFAULT 0,
                analysis_source TEXT NOT NULL DEFAULT 'heuristic', ai_summary TEXT NOT NULL DEFAULT '',
                ai_strengths_json TEXT NOT NULL DEFAULT '[]', ai_gaps_json TEXT NOT NULL DEFAULT '[]',
                ai_cv_tips_json TEXT NOT NULL DEFAULT '[]', ai_pitch TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'nova', notes TEXT NOT NULL DEFAULT '',
                published_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
            );
            INSERT INTO jobs (fingerprint, source, title, company, modality, status, notes, created_at, updated_at)
            VALUES ('fp1', 'gupy', 'Dev Node', 'A', 'hibrido_santos', 'aplicada', 'minha nota', 'x', 'x'),
                   ('fp2', 'gupy', 'Dev TS', 'B', 'presencial_santos', 'nova', '', 'x', 'x');
            """
        )
        conn.commit()
        conn.close()

        legacy = JobDatabase(legacy_path)
        legacy.init_db()
        legacy.init_db()

        jobs = {j["fingerprint"]: j for j in legacy.list_jobs(limit=10)}
        self.assertEqual(jobs["fp1"]["modality"], "hibrido")
        self.assertEqual(jobs["fp1"]["status"], "aplicada")
        self.assertEqual(jobs["fp1"]["notes"], "minha nota")
        self.assertEqual(jobs["fp1"]["track"], "")
        self.assertEqual(jobs["fp1"]["position"], 0)
        self.assertEqual(jobs["fp2"]["modality"], "presencial")
        self.assertEqual(jobs["fp2"]["position"], 0)
        conn = sqlite3.connect(legacy_path)
        columns = [row[1] for row in conn.execute("PRAGMA table_info(jobs)")]
        indexes = {row[1] for row in conn.execute("PRAGMA index_list(jobs)")}
        conn.close()
        self.assertEqual(columns.count("track"), 1)
        self.assertEqual(columns.count("position"), 1)
        self.assertEqual(columns.count("ai_salary_json"), 1)
        self.assertIn("idx_jobs_status_pos", indexes)

    def test_list_jobs_filters_by_track(self) -> None:
        self.db.upsert_job({"source": "gupy", "title": "A", "company": "X", "url": "https://a.io/1", "track": "backend-node"})
        self.db.upsert_job({"source": "gupy", "title": "B", "company": "Y", "url": "https://a.io/2", "track": "frontend"})
        self.assertEqual([j["title"] for j in self.db.list_jobs(track="frontend")], ["B"])
        self.assertEqual(len(self.db.list_jobs()), 2)

    def test_analysis_keeps_track_when_gemini_has_none(self) -> None:
        job_id, _ = self.db.upsert_job(
            {"source": "gupy", "title": "A", "company": "X", "url": "https://a.io/1", "track": "backend-node"}
        )
        self.db.update_job_analysis(job_id, JobAnalysis(match_score=80, analysis_source="gemini", summary="ok"))
        self.assertEqual(self.db.get_job(job_id)["track"], "backend-node")
        self.db.update_job_analysis(
            job_id, JobAnalysis(match_score=70, analysis_source="heuristic", summary="ok", track="frontend")
        )
        self.assertEqual(self.db.get_job(job_id)["track"], "frontend")

    def test_export_uses_generic_modality_label(self) -> None:
        self.assertEqual(modality_label("hibrido", "Santos - SP"), "Híbrido · Santos - SP")
        self.assertEqual(modality_label("presencial", "São Vicente - SP"), "Presencial · São Vicente - SP")
        self.assertEqual(modality_label("remoto", ""), "Remoto (Brasil)")
        self.assertEqual(modality_label("remoto_internacional", ""), "Remoto (Internacional)")
        self.assertEqual(modality_label("nao_informado", ""), "Não informado")
        md = export_markdown([{"title": "Dev", "company": "X", "modality": "hibrido", "location": "Recife - PE"}], {})
        self.assertIn("Híbrido · Recife - PE", md)
        self.assertNotIn("Santos", md)

    def _insert_sample_job(self, idx: int, score: int, status: str = "nova") -> int:
        job_id, _ = self.db.upsert_job(
            {
                "source": "gupy",
                "title": f"Vaga {idx}",
                "company": f"Empresa {idx}",
                "url": f"https://empresa{idx}.gupy.io/jobs/{idx}",
                "match_score": score,
            }
        )
        if status != "nova":
            self.db.update_job_user_fields(job_id, status=status)
        return job_id

    def test_manual_sort_and_intra_column_reorder(self) -> None:
        id_low = self._insert_sample_job(1, score=50)
        id_mid = self._insert_sample_job(2, score=75)
        id_high = self._insert_sample_job(3, score=95)

        # Sem posição manual, sort="manual" cai para match_score DESC
        initial = [j["id"] for j in self.db.list_jobs(status="nova", sort="manual")]
        self.assertEqual(initial, [id_high, id_mid, id_low])

        # Reordenação intra-coluna coloca id_low primeiro e id_high por último
        updated = self.db.reorder_jobs(id_low, "nova", [id_low, id_mid, id_high])
        assert updated is not None
        self.assertEqual(updated["position"], 1)
        self.assertEqual(updated["status"], "nova")

        reordered = self.db.list_jobs(status="nova", sort="manual")
        self.assertEqual([j["id"] for j in reordered], [id_low, id_mid, id_high])
        self.assertEqual([j["position"] for j in reordered], [1, 2, 3])

        # Nova vaga sem posição (position=0) aparece depois das posicionadas (>0)
        id_fresh = self._insert_sample_job(4, score=100)
        with_fresh = [j["id"] for j in self.db.list_jobs(status="nova", sort="manual")]
        self.assertEqual(with_fresh, [id_low, id_mid, id_high, id_fresh])

    def test_reorder_cross_column_exact_position_and_ignores_foreign_ids(self) -> None:
        s1 = self._insert_sample_job(1, score=90, status="salva")
        s2 = self._insert_sample_job(2, score=80, status="salva")
        moved = self._insert_sample_job(3, score=70, status="nova")
        other_nova = self._insert_sample_job(4, score=60, status="nova")

        # Envia other_nova (que pertence a "nova") na lista de "salva": não pode alterar status dele
        updated = self.db.reorder_jobs(moved, "salva", [s1, moved, other_nova, s2])
        assert updated is not None
        self.assertEqual(updated["status"], "salva")
        self.assertEqual(updated["position"], 2)

        salvas = self.db.list_jobs(status="salva", sort="manual")
        self.assertEqual([j["id"] for j in salvas], [s1, moved, s2])
        self.assertEqual([j["position"] for j in salvas], [1, 2, 3])

        untouched = self.db.get_job(other_nova)
        assert untouched is not None
        self.assertEqual(untouched["status"], "nova")
        self.assertEqual(untouched["position"], 0)

    def test_reorder_preserves_hidden_filtered_cards_relative_order(self) -> None:
        a = self._insert_sample_job(1, score=90, status="salva")
        b = self._insert_sample_job(2, score=80, status="salva")
        c = self._insert_sample_job(3, score=70, status="salva")
        d = self._insert_sample_job(4, score=60, status="salva")

        # Simula Kanban filtrado exibindo apenas [a, c] e usuário movendo c antes de a
        self.db.reorder_jobs(c, "salva", [c, a])
        salvas = self.db.list_jobs(status="salva", sort="manual")
        self.assertEqual([j["id"] for j in salvas], [c, a, b, d])
        self.assertEqual([j["position"] for j in salvas], [1, 2, 3, 4])

    def test_update_user_fields_resets_position_only_when_status_changes(self) -> None:
        a = self._insert_sample_job(1, score=80, status="nova")
        b = self._insert_sample_job(2, score=70, status="nova")
        self.db.reorder_jobs(b, "nova", [b, a])
        self.assertEqual(self.db.get_job(b)["position"], 1)

        # Alterar apenas notes ou reenviar o mesmo status preserva position
        same_status = self.db.update_job_user_fields(b, status="nova", notes="anotação")
        assert same_status is not None
        self.assertEqual(same_status["position"], 1)

        only_notes = self.db.update_job_user_fields(b, notes="outra anotação")
        assert only_notes is not None
        self.assertEqual(only_notes["position"], 1)

        # Trocar de status reseta position para 0
        moved = self.db.update_job_user_fields(b, status="salva")
        assert moved is not None
        self.assertEqual(moved["status"], "salva")
        self.assertEqual(moved["position"], 0)

    def test_reorder_jobs_validation_and_missing_id(self) -> None:
        j1 = self._insert_sample_job(1, score=80)
        self.assertIsNone(self.db.reorder_jobs(99999, "nova", [99999]))
        with self.assertRaises(ValueError):
            self.db.reorder_jobs(j1, "status_invalido", [j1])
        with self.assertRaises(ValueError):
            self.db.reorder_jobs(True, "nova", [1])  # type: ignore[arg-type]
        with self.assertRaises(ValueError):
            self.db.reorder_jobs(j1, "nova", [])
        with self.assertRaises(ValueError):
            self.db.reorder_jobs(j1, "nova", [j1, j1])
        with self.assertRaises(ValueError):
            self.db.reorder_jobs(j1, "nova", [j1, True])  # type: ignore[list-item]
        with self.assertRaises(ValueError):
            self.db.reorder_jobs(j1, "nova", [j1 + 1])
        with self.assertRaises(ValueError):
            self.db.reorder_jobs(j1, "nova", list(range(1, 1002)))

    def test_ai_salary_json_persisted_preserved_and_samples_listed(self) -> None:
        job_id, _ = self.db.upsert_job(
            {
                "source": "gupy",
                "title": "Dev Python Pleno",
                "company": "Alpha",
                "url": "https://alpha.gupy.io/jobs/77",
                "salary": "R$ 8.000 - R$ 10.000",
                "track": "backend-python",
                "seniority": "pleno",
                "modality": "remoto",
            }
        )
        est = {"min": 8500, "max": 11000, "currency": "BRL", "regime": "clt", "rationale": "Faixa de mercado."}
        self.db.update_job_analysis(
            job_id,
            JobAnalysis(
                match_score=88,
                analysis_source="gemini",
                summary="Bom alinhamento",
                salary_estimate=est,
            ),
        )
        saved = self.db.get_job(job_id)
        assert saved is not None
        self.assertIn("8500", saved["ai_salary_json"])

        # Re-upsert heurístico não pode apagar ai_salary_json do Gemini
        self.db.upsert_job(
            {
                "source": "gupy",
                "title": "Dev Python Pleno",
                "company": "Alpha",
                "url": "https://alpha.gupy.io/jobs/77/",
                "analysis_source": "heuristic",
                "ai_salary_json": "",
            }
        )
        after = self.db.get_job(job_id)
        assert after is not None
        self.assertIn("8500", after["ai_salary_json"])

        # list_salary_samples retorna apenas vagas com salary não vazio
        self.db.upsert_job({"source": "gupy", "title": "Sem Salário", "company": "Beta", "url": "https://b.io/1", "salary": ""})
        samples = self.db.list_salary_samples()
        self.assertEqual(len(samples), 1)
        self.assertEqual(samples[0]["salary"], "R$ 8.000 - R$ 10.000")


class TestApplicationKitStorage(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db = JobDatabase(Path(self.tmp_dir.name) / "kits.db")
        self.db.init_db()
        self.job_id, _ = self.db.upsert_job({"source": "manual", "title": "Dev", "company": "X", "url": "https://x.io/1"})

    def tearDown(self) -> None:
        self.tmp_dir.cleanup()

    def test_save_get_replace_delete(self) -> None:
        self.assertIsNone(self.db.get_kit(self.job_id))
        self.db.save_kit(self.job_id, {"v": 1}, "local")
        self.db.save_kit(self.job_id, {"v": 2}, "ai", "claude_cli")
        self.assertEqual(self.db.get_kit(self.job_id), {"v": 2})
        self.assertTrue(self.db.delete_kit(self.job_id))
        self.assertIsNone(self.db.get_kit(self.job_id))

    def test_cascade_when_job_is_deleted(self) -> None:
        self.db.save_kit(self.job_id, {"v": 1}, "local")
        self.db.delete_job(self.job_id)
        with sqlite3.connect(self.db.db_path) as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM application_kits").fetchone()[0], 0)

    def test_has_kit_in_job_json_without_n_plus_one(self) -> None:
        other, _ = self.db.upsert_job({"source": "manual", "title": "Dev 2", "company": "Y", "url": "https://x.io/2"})
        self.db.save_kit(self.job_id, {"v": 1}, "local")
        self.assertTrue(self.db.get_job(self.job_id)["has_kit"])
        self.assertFalse(self.db.get_job(other)["has_kit"])

        statements: list[str] = []
        real_connect = sqlite3.connect

        def tracing_connect(*args, **kwargs):
            conn = real_connect(*args, **kwargs)
            conn.set_trace_callback(statements.append)
            return conn

        with unittest.mock.patch("job_agent.db.sqlite3.connect", side_effect=tracing_connect):
            jobs = self.db.list_jobs(limit=50)
        self.assertEqual({j["id"]: j["has_kit"] for j in jobs}, {self.job_id: True, other: False})
        selects = [q for q in statements if q.lstrip().upper().startswith("SELECT")]
        self.assertEqual(len(selects), 1, selects)

        self.db.delete_kit(self.job_id)
        self.assertFalse(self.db.get_job(self.job_id)["has_kit"])

    def test_limits_and_idempotent_migration(self) -> None:
        with self.assertRaises(ValueError):
            self.db.save_kit(self.job_id, {"x": "a" * (257 * 1024)}, "local")
        with self.assertRaises(ValueError):
            self.db.save_kit(self.job_id, {"v": 1}, "gpt")
        self.db.save_kit(self.job_id, {"v": 1}, "local")
        self.db.init_db()
        self.db.init_db()
        self.assertEqual(self.db.get_kit(self.job_id), {"v": 1})


if __name__ == "__main__":
    unittest.main()
