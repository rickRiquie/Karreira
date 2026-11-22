"""Testes da camada SQLite: deduplicação, preservação de status e filtros."""

import sqlite3
import tempfile
import unittest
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
        self.assertEqual(jobs["fp2"]["modality"], "presencial")
        conn = sqlite3.connect(legacy_path)
        columns = [row[1] for row in conn.execute("PRAGMA table_info(jobs)")]
        conn.close()
        self.assertEqual(columns.count("track"), 1)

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


if __name__ == "__main__":
    unittest.main()
