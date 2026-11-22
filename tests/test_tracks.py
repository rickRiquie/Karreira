"""Testes do carregador e do conteúdo das trilhas por área."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from job_agent.filters import normalize_text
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

        cases = [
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


if __name__ == "__main__":
    unittest.main()
