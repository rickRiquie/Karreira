"""A mesma vaga publicada em portais diferentes vira um único registro."""

from __future__ import annotations

import sqlite3
import tempfile
import unittest
from pathlib import Path

from job_agent.db import JobDatabase, job_identity_key


def _job(**overrides: object) -> dict[str, object]:
    base: dict[str, object] = {
        "source": "linkedin",
        "title": "Desenvolvedor Back-end Júnior",
        "company": "Acme Tech",
        "url": "https://www.linkedin.com/jobs/view/111",
        "location": "São Paulo - SP",
        "modality": "hibrido",
        "description": "Node.js e TypeScript.",
    }
    base.update(overrides)
    return base


class IdentityKeyTest(unittest.TestCase):
    def test_ignores_accents_hyphens_suffix_and_modality_words(self) -> None:
        self.assertEqual(
            job_identity_key("Acme Tech Ltda.", "Desenvolvedor Back-end Jr (Remoto)"),
            job_identity_key("ACME TECH", "Desenvolvedor Backend Júnior"),
        )

    def test_level_and_company_still_matter(self) -> None:
        self.assertNotEqual(job_identity_key("Acme", "Dev Java Júnior"), job_identity_key("Acme", "Dev Java Sênior"))
        self.assertNotEqual(job_identity_key("Acme", "Dev Java"), job_identity_key("Beta", "Dev Java"))

    def test_anonymous_company_has_no_key(self) -> None:
        for company in ("", "Não informada", "Empresa Confidencial", "Sigilosa"):
            self.assertEqual(job_identity_key(company, "Dev Java"), "", company)


class CrossSourceDedupTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db = JobDatabase(Path(self.tmp_dir.name) / "dedup.db")
        self.db.init_db()

    def tearDown(self) -> None:
        self.tmp_dir.cleanup()

    def _count(self) -> int:
        return len(self.db.list_jobs())

    def test_same_job_from_two_portals_is_one_record(self) -> None:
        first_id, is_new = self.db.upsert_job(_job())
        self.assertTrue(is_new)
        self.db.update_job_user_fields(first_id, status="salva", notes="gostei")

        twin_id, is_new = self.db.upsert_job(
            _job(
                source="gupy",
                title="Desenvolvedor Backend Jr",
                company="ACME TECH LTDA",
                url="https://acme.gupy.io/jobs/222",
                location="São Paulo, São Paulo, Brasil",
                description="Node.js e TypeScript. Descrição completa e bem mais longa do que a do outro portal.",
                salary="R$ 4.000",
            )
        )
        self.assertFalse(is_new)
        self.assertEqual(twin_id, first_id)
        self.assertEqual(self._count(), 1)
        saved = self.db.get_job(first_id)
        assert saved is not None
        # Registro original preservado, só completado
        self.assertEqual(saved["source"], "linkedin")
        self.assertEqual(saved["url"], "https://www.linkedin.com/jobs/view/111")
        self.assertEqual(saved["status"], "salva")
        self.assertEqual(saved["notes"], "gostei")
        self.assertIn("bem mais longa", saved["description"])
        self.assertEqual(saved["salary"], "R$ 4.000")

    def test_remote_job_matches_any_city(self) -> None:
        self.db.upsert_job(_job(location="Remoto", modality="remoto"))
        self.db.upsert_job(_job(source="programathor", url="https://programathor.com.br/jobs/9"))
        self.assertEqual(self._count(), 1)

    def test_different_cities_stay_separate(self) -> None:
        self.db.upsert_job(_job(location="Santos - SP"))
        self.db.upsert_job(_job(source="gupy", url="https://acme.gupy.io/jobs/2", location="Santo André - SP"))
        self.assertEqual(self._count(), 2)

    def test_different_level_or_anonymous_company_stay_separate(self) -> None:
        self.db.upsert_job(_job())
        self.db.upsert_job(_job(source="gupy", url="https://acme.gupy.io/jobs/3", title="Desenvolvedor Back-end Pleno"))
        self.db.upsert_job(_job(company="Confidencial", url="https://x.io/a"))
        self.db.upsert_job(_job(company="Confidencial", source="gupy", url="https://x.io/b"))
        self.assertEqual(self._count(), 4)

    def test_old_record_outside_window_is_not_merged(self) -> None:
        old_id, _ = self.db.upsert_job(_job())
        with sqlite3.connect(self.db.db_path) as conn:
            conn.execute("UPDATE jobs SET created_at = '2020-01-01T00:00:00+00:00' WHERE id = ?", (old_id,))
        new_id, is_new = self.db.upsert_job(_job(source="gupy", url="https://acme.gupy.io/jobs/4"))
        self.assertTrue(is_new)
        self.assertNotEqual(new_id, old_id)

    def test_same_url_still_updates_in_place(self) -> None:
        first_id, _ = self.db.upsert_job(_job())
        again_id, is_new = self.db.upsert_job(_job(description="Atualizada e mais longa que antes."))
        self.assertEqual((again_id, is_new), (first_id, False))

    def test_migration_backfills_identity_key(self) -> None:
        legacy = Path(self.tmp_dir.name) / "legacy.db"
        with sqlite3.connect(legacy) as conn:
            conn.execute(
                "CREATE TABLE jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, fingerprint TEXT NOT NULL UNIQUE, "
                "source TEXT NOT NULL, title TEXT NOT NULL, company TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', "
                "location TEXT NOT NULL DEFAULT '', modality TEXT NOT NULL DEFAULT 'nao_informado', "
                "seniority TEXT NOT NULL DEFAULT 'nao_informado', salary TEXT NOT NULL DEFAULT '', "
                "description TEXT NOT NULL DEFAULT '', tags_json TEXT NOT NULL DEFAULT '[]', "
                "match_score INTEGER NOT NULL DEFAULT 0, analysis_source TEXT NOT NULL DEFAULT 'heuristic', "
                "ai_summary TEXT NOT NULL DEFAULT '', ai_strengths_json TEXT NOT NULL DEFAULT '[]', "
                "ai_gaps_json TEXT NOT NULL DEFAULT '[]', ai_cv_tips_json TEXT NOT NULL DEFAULT '[]', "
                "ai_pitch TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'nova', "
                "notes TEXT NOT NULL DEFAULT '', published_at TEXT NOT NULL DEFAULT '', "
                "created_at TEXT NOT NULL, updated_at TEXT NOT NULL)"
            )
            conn.execute(
                "INSERT INTO jobs (fingerprint, source, title, company, created_at, updated_at) "
                "VALUES ('fp1', 'linkedin', 'Dev Back-end Jr', 'Acme Tech', datetime('now'), datetime('now'))"
            )
        db = JobDatabase(legacy)
        db.init_db()
        _, is_new = db.upsert_job(_job(title="Desenvolvedor Backend Júnior", location="", modality="remoto"))
        self.assertFalse(is_new)


if __name__ == "__main__":
    unittest.main()
