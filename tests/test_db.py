"""Testes da camada SQLite: deduplicação, preservação de status e filtros."""

import tempfile
import unittest
from pathlib import Path

from job_agent.db import JobDatabase, compute_fingerprint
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
                "modality": "hibrido_santos",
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
            modality="hibrido_santos", min_score=80, query="Porto"
        )
        self.assertEqual(len(filtered), 1)
        self.assertEqual(filtered[0]["company"], "Porto Tech")

        stats = self.db.get_stats()
        self.assertEqual(stats["total"], 2)
        self.assertEqual(stats["high_match"], 1)
        self.assertEqual(stats["gemini_analyzed"], 1)
        self.assertEqual(stats["by_status"]["nova"], 1)
        self.assertEqual(stats["by_status"]["salva"], 1)


if __name__ == "__main__":
    unittest.main()
