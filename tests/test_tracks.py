"""Testes do carregador e do conteúdo das trilhas por área."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from job_agent.filters import match_tracks, normalize_text
from job_agent.tracks import (
    TrackValidationError,
    get_tracks,
    load_track_file,
    load_tracks,
    resolve_tracks,
)


def _valid_track(track_id: str = "exemplo") -> dict:
    return {
        "id": track_id,
        "name": "Exemplo",
        "description": "Trilha de exemplo para testes.",
        "titles": ["desenvolvedor"],
        "title_exclude": [],
        "skills": [{"label": f"Skill {i}", "pattern": f"\\bskill{i}\\b", "weight": 5} for i in range(8)],
        "off_stack": [],
        "search_terms": ["Exemplo"],
        "github_repos": ["owner/repo"],
    }


class TestTrackLoader(unittest.TestCase):
    def test_loads_backend_node_track(self) -> None:
        track = get_tracks()["backend-node"]
        self.assertTrue(track.name)
        self.assertGreaterEqual(len(track.skills), 8)
        node = [s for s in track.skills if s.label == "Node.js"]
        self.assertEqual(len(node), 1)
        self.assertEqual(node[0].weight, 20)

    def test_every_shipped_track_is_valid(self) -> None:
        tracks = load_tracks()
        self.assertIn("backend-node", tracks)
        for key, track in tracks.items():
            self.assertEqual(key, track.id)

    def test_rejects_malformed_track_files(self) -> None:
        def mutate_unknown_key(d: dict) -> None:
            d["extra"] = 1

        def mutate_id(d: dict) -> None:
            d["id"] = "outro-id"

        def mutate_regex(d: dict) -> None:
            d["titles"] = ["("]

        def mutate_weight_zero(d: dict) -> None:
            d["skills"][0]["weight"] = 0

        def mutate_weight_high(d: dict) -> None:
            d["skills"][0]["weight"] = 31

        def mutate_repo(d: dict) -> None:
            d["github_repos"] = ["../etc"]

        def mutate_few_skills(d: dict) -> None:
            d["skills"] = d["skills"][:7]

        def mutate_empty_relevance(d: dict) -> None:
            d["relevance"] = []

        def mutate_bad_relevance(d: dict) -> None:
            d["relevance"] = ["(unclosed"]

        cases = [
            mutate_empty_relevance,
            mutate_bad_relevance,
            mutate_unknown_key,
            mutate_id,
            mutate_regex,
            mutate_weight_zero,
            mutate_weight_high,
            mutate_repo,
            mutate_few_skills,
        ]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "exemplo.json"
            path.write_text(json.dumps(_valid_track()), encoding="utf-8")
            self.assertEqual(load_track_file(path).id, "exemplo")
            for mutate in cases:
                data = _valid_track()
                mutate(data)
                path.write_text(json.dumps(data), encoding="utf-8")
                with self.assertRaises(TrackValidationError, msg=mutate.__name__) as ctx:
                    load_track_file(path)
                self.assertIn("exemplo.json", str(ctx.exception))

    def test_relevance_defaults_to_skills_and_can_be_overridden(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "exemplo.json"
            path.write_text(json.dumps(_valid_track()), encoding="utf-8")
            default = load_track_file(path)
            self.assertEqual([p.pattern for p in default.relevance], [s.pattern.pattern for s in default.skills])
            data = _valid_track()
            data["relevance"] = ["\\bforte\\b"]
            path.write_text(json.dumps(data), encoding="utf-8")
            self.assertEqual([p.pattern for p in load_track_file(path).relevance], ["\\bforte\\b"])

    def test_resolve_tracks_ignores_unknown_and_falls_back(self) -> None:
        self.assertEqual(
            [t.id for t in resolve_tracks(["backend-node", "cobol-mainframe"])], ["backend-node"]
        )
        self.assertEqual(resolve_tracks(["x"])[0].id, "backend-node")
        self.assertEqual(resolve_tracks([])[0].id, "backend-node")

    def test_ai_pattern_ignores_portuguese_verb(self) -> None:
        track = get_tracks()["backend-node"]
        ai = [s for s in track.skills if "IA" in s.label]
        self.assertEqual(len(ai), 1)
        self.assertIsNone(ai[0].pattern.search(normalize_text("a empresa ia contratar")))
        self.assertIsNotNone(ai[0].pattern.search("experiencia com ia generativa e llms"))



TRACK_EXAMPLES = {
    "backend-java": (("Desenvolvedor Java Júnior", "Spring Boot, APIs REST"), ("Designer de Produto", "Figma")),
    "backend-python": (("Desenvolvedor Python", "Django, FastAPI"), ("Analista de Marketing", "Campanhas")),
    "backend-dotnet": (("Desenvolvedor .NET", "C#, ASP.NET Core"), ("Desenvolvedor PHP", "Laravel")),
    "frontend": (("Desenvolvedor Front-end React", "React, TypeScript, CSS"), ("Desenvolvedor Java", "Spring")),
    "mobile": (("Desenvolvedor Android", "Kotlin, Jetpack Compose"), ("Analista de BI", "Power BI")),
    "dados": (("Engenheiro de Dados", "Spark, Airflow, SQL"), ("Desenvolvedor Front-end", "CSS, HTML")),
    "ia-aplicada": (("AI Engineer", "LLMs, RAG, LangChain, embeddings"), ("Analista de BI", "Power BI, Excel")),
    "qa": (("Analista de QA", "Cypress, testes automatizados"), ("Vendedor Comercial", "Metas de vendas")),
    "devops-cloud": (("Engenheiro DevOps", "Kubernetes, Terraform, AWS"), ("Designer UX", "Figma")),
    "seguranca": (
        ("Analista de Segurança da Informação", "SIEM, pentest, OWASP"),
        ("Desenvolvedor Front-end", "React"),
    ),
    "ux-ui": (("Product Designer", "Figma, pesquisa com usuários"), ("Engenheiro de Dados", "Spark")),
}


class TestTrackExamples(unittest.TestCase):
    def test_all_twelve_tracks_ship(self) -> None:
        self.assertEqual(set(get_tracks()), {"backend-node", *TRACK_EXAMPLES})

    def test_track_examples(self) -> None:
        tracks = get_tracks()
        for track_id, (accept, reject) in TRACK_EXAMPLES.items():
            with self.subTest(track=track_id):
                track = tracks[track_id]
                self.assertGreaterEqual(len(track.skills), 12)
                self.assertTrue(3 <= len(track.search_terms) <= 6)
                self.assertEqual([t.id for t in match_tracks(*accept, [track])], [track_id], accept)
                self.assertEqual(match_tracks(*reject, [track]), [], reject)

    def test_ai_track_ignores_verb(self) -> None:
        track = get_tracks()["ia-aplicada"]
        self.assertEqual(match_tracks("Assistente Administrativo", "a empresa ia contratar", [track]), [])
        for skill in track.skills:
            self.assertIsNone(skill.pattern.search("a empresa ia contratar"), skill.label)
            self.assertIsNone(skill.pattern.search("ele ai ficou"), skill.label)

    def test_ml_engineer_targets_ai_track_only(self) -> None:
        tracks = get_tracks()
        title, desc = "Machine Learning Engineer", "LLMs, RAG e Python."
        self.assertEqual(match_tracks(title, desc, [tracks["backend-node"]]), [])
        self.assertEqual([t.id for t in match_tracks(title, desc, [tracks["ia-aplicada"]])], ["ia-aplicada"])


if __name__ == "__main__":
    unittest.main()
