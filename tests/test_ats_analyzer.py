"""Testes do motor ATS determinístico (Fase 2): 3 grupos, spam, structure_only, checklist e metadados."""

from __future__ import annotations

import json
import unittest
from pathlib import Path

from job_agent.ats_analyzer import (
    EXCESSIVE_KEYWORD_COUNT,
    analyze_ats,
    build_job_cv_metadata,
    validate_cv_draft,
)
from job_agent.docx_writer import build_base_cv

PROFILE = json.loads((Path(__file__).resolve().parent / "fixtures" / "profile.json").read_text(encoding="utf-8"))


class TestAtsAnalyzer(unittest.TestCase):
    def setUp(self) -> None:
        self.profile = json.loads(json.dumps(PROFILE))
        self.profile["contact"] = {
            "email": "candidato@exemplo.com",
            "linkedin": "https://linkedin.com/in/candidato",
        }
        self.job = {
            "id": 10,
            "title": "Desenvolvedor Back-end Node.js Júnior",
            "company": "FinTech Brasil",
            "track": "backend-node",
            "tags": ["Node.js", "TypeScript", "Docker", "Kubernetes", "GraphQL"],
            "description": (
                "Buscamos pessoa desenvolvedora back-end com experiência em Node.js, TypeScript, "
                "Docker, AWS, PostgreSQL, Kubernetes e GraphQL para APIs REST escaláveis."
            ),
        }

    def test_deterministic_and_three_groups(self) -> None:
        cv = build_base_cv(self.profile)
        # Remove Docker do CV atual (mas ele continua em self.profile["core_skills"]) → Grupo 2
        cv["skills"] = [s for s in cv["skills"] if s.lower() != "docker"]
        cv["summary"]["text"] = "Desenvolvedor back-end focado em Node.js, TypeScript e APIs REST."

        r1 = analyze_ats(self.job, cv, self.profile, cv_source="kit")
        r2 = analyze_ats(self.job, cv, self.profile, cv_source="kit")
        self.assertEqual(r1, r2)
        self.assertEqual(r1["schema_version"], 1)
        self.assertEqual(r1["cv_source"], "kit")
        self.assertEqual(r1["score_basis"], "full")
        self.assertGreaterEqual(r1["score"], 0)
        self.assertLessEqual(r1["score"], 100)

        present_labels = {k["label"].lower() for k in r1["keywords"]["present"]}
        missing_labels = {k["label"].lower() for k in r1["keywords"]["missing_from_cv_in_profile"]}
        gap_labels = {k["label"].lower() for k in r1["keywords"]["profile_gaps"]}

        self.assertIn("node.js", present_labels)
        self.assertIn("typescript", present_labels)
        self.assertIn("docker", missing_labels)
        self.assertIn("kubernetes", gap_labels)
        self.assertIn("graphql", gap_labels)

        docker_item = next(k for k in r1["keywords"]["missing_from_cv_in_profile"] if k["label"].lower() == "docker")
        self.assertIn("Docker", docker_item["profile_evidence"])
        self.assertEqual(docker_item["add_value"], "Docker")

        for gap in r1["keywords"]["profile_gaps"]:
            self.assertNotIn("add_value", gap)
            self.assertNotIn("profile_evidence", gap)

    def test_excessive_keyword_stuffing_detected(self) -> None:
        cv = build_base_cv(self.profile)
        cv["summary"]["text"] = " ".join(["Node.js"] * (EXCESSIVE_KEYWORD_COUNT + 2)) + " em produção."
        report = analyze_ats(self.job, cv, self.profile, cv_source="kit")
        node = next(k for k in report["keywords"]["present"] if k["label"].lower() == "node.js")
        self.assertEqual(node["density"], "excessive")
        self.assertGreaterEqual(node["cv_count"], EXCESSIVE_KEYWORD_COUNT)

        stuffing_check = next(c for c in report["checklist"] if c["id"] == "no_keyword_stuffing")
        self.assertEqual(stuffing_check["status"], "warn")
        self.assertIn("Node.js", stuffing_check["detail"])

    def test_structure_only_when_job_has_no_keywords(self) -> None:
        empty_job = {
            "id": 99,
            "title": "Vaga Geral",
            "company": "Empresa X",
            "track": "",
            "tags": ["Remoto", "CLT", "Brasil"],
            "description": "Atendimento ao cliente e organização de agendas internas.",
        }
        cv = build_base_cv(self.profile)
        report = analyze_ats(empty_job, cv, self.profile, cv_source="profile")
        self.assertEqual(report["score_basis"], "structure_only")
        self.assertIsNone(report["breakdown"]["keyword_points"])
        self.assertEqual(report["stats"]["total_keywords"], 0)
        self.assertGreater(report["score"], 0)

    def test_checklist_structural_checks_and_no_fail_on_empty_experience(self) -> None:
        prof = json.loads(json.dumps(self.profile))
        prof["contact"] = {}
        prof["experience"] = []
        cv = build_base_cv(prof)
        cv["headline"]["text"] = ""
        cv["summary"]["text"] = ""
        report = analyze_ats(self.job, cv, prof, cv_source="profile")
        by_id = {c["id"]: c for c in report["checklist"]}
        self.assertEqual(
            set(by_id),
            {
                "headline_aligned",
                "contact_complete",
                "summary_present",
                "experience_bullets",
                "length_budget",
                "no_keyword_stuffing",
            },
        )
        self.assertEqual(by_id["headline_aligned"]["status"], "fail")
        self.assertEqual(by_id["contact_complete"]["status"], "fail")
        self.assertEqual(by_id["summary_present"]["status"], "fail")
        self.assertEqual(by_id["experience_bullets"]["status"], "warn")
        self.assertEqual(by_id["length_budget"]["status"], "warn")

    def test_same_label_accepts_any_track_rule(self) -> None:
        self.profile["core_skills"] = ["MySQL"]
        self.profile["summary"] = "Modelagem de dados em MySQL."
        self.job["description"] = "Experiência com bancos SQL e Terraform."
        cv = build_base_cv(self.profile)

        keywords = analyze_ats(self.job, cv, self.profile)["keywords"]
        self.assertIn("SQL", [k["label"] for k in keywords["present"]])
        gaps = [k["label"] for k in keywords["profile_gaps"]]
        self.assertNotIn("SQL", gaps)
        self.assertIn("Terraform / IaC", gaps)

    def test_metadata_never_includes_profile_gaps_or_missing_cv_terms(self) -> None:
        cv = build_base_cv(self.profile)
        cv["skills"] = [s for s in cv["skills"] if s.lower() != "docker"]
        cv["summary"]["text"] = "Desenvolvedor Node.js e TypeScript focado em APIs REST."

        report = analyze_ats(self.job, cv, self.profile, cv_source="kit")
        meta = build_job_cv_metadata(self.job, cv, self.profile, ats_report=report)
        lower_kw = {k.lower() for k in meta.keywords}

        self.assertIn("node.js", lower_kw)
        self.assertIn("typescript", lower_kw)
        # Nunca vaza gaps nem termos removidos do CV
        self.assertNotIn("kubernetes", lower_kw)
        self.assertNotIn("graphql", lower_kw)
        self.assertNotIn("docker", lower_kw)
        self.assertEqual(meta.creator, self.profile["name"])
        self.assertEqual(meta.category, "Currículo")

    def test_validate_cv_draft(self) -> None:
        valid = validate_cv_draft(
            {
                "headline": {"text": "Dev Python", "origin": "user", "edited": True},
                "summary": "Resumo profissional em Python e SQL.",
                "skills": ["Python", "SQL"],
                "experience": [{"role": "Dev", "company": "X", "period": "2024", "highlights": ["APIs REST"]}],
                "languages": {"Português": "Nativo"},
            }
        )
        self.assertEqual(valid["headline"]["text"], "Dev Python")
        self.assertEqual(valid["skills"], ["Python", "SQL"])

        with self.assertRaises(ValueError):
            validate_cv_draft({"chave_desconhecida": 1})
        with self.assertRaises(ValueError):
            validate_cv_draft({"skills": "Python"})
        with self.assertRaises(ValueError):
            validate_cv_draft({"languages": {"Português": 123}})


if __name__ == "__main__":
    unittest.main()
