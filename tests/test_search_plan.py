"""Testes do plano de busca (termos, slugs, tetos de requisição) e das URLs das fontes."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from job_agent.config import AppSettings, load_profile
from job_agent.search_plan import MAX_REQUESTS, build_search_plan, slugify_term
from job_agent.sources.catho import CathoJobSource
from job_agent.sources.geekhunter import GeekHunterJobSource
from job_agent.sources.github_vagas import GitHubVagasSource
from job_agent.sources.gupy import GupyJobSource
from job_agent.sources.jobs99 import Jobs99JobSource
from job_agent.sources.linkedin import LinkedInJobSource
from job_agent.sources.programathor import ProgramaThorJobSource
from job_agent.sources.remotar import RemotarJobSource
from job_agent.sources.vagas_com import VagasComJobSource
from job_agent.tracks import get_tracks, load_track_file

PROFILE_PATH = Path(__file__).resolve().parent / "fixtures" / "profile.json"
SETTINGS = AppSettings(gemini_api_key="", gemini_model="gemini-3.5-flash-lite")


def _second_track():
    data = {
        "id": "frontend-teste",
        "name": "Front-end (teste)",
        "description": "Trilha temporária.",
        "titles": ["\\bfront[\\s-]*end\\b"],
        "title_exclude": [],
        "skills": [{"label": f"S{i}", "pattern": f"\\bs{i}x\\b", "weight": 5} for i in range(8)],
        "off_stack": [],
        "search_terms": ["React", "Front-end", "CSS"],
        "github_repos": ["frontendbr/vagas"],
    }
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "frontend-teste.json"
        path.write_text(json.dumps(data), encoding="utf-8")
        return load_track_file(path)


class TestSearchPlan(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.profile = load_profile(PROFILE_PATH)

    def test_slugify_symbols(self) -> None:
        self.assertEqual(slugify_term("C#"), "c-sharp")
        self.assertEqual(slugify_term(".NET"), "net")
        self.assertEqual(slugify_term("Node.js"), "node-js")
        self.assertEqual(slugify_term("UX/UI"), "ux-ui")
        self.assertEqual(slugify_term("São Vicente"), "sao-vicente")
        self.assertEqual(slugify_term("ASP.NET Core"), "asp-net-core")
        for term in ("C#", ".NET", "Node.js", "UX/UI", "../../etc", "a?b=c#d"):
            slug = slugify_term(term)
            for bad in ("/", ".", "#", "?", "="):
                self.assertNotIn(bad, slug)

    def test_terms_dedup_and_cap(self) -> None:
        profile = {
            "preferences": {
                "tracks": ["backend-node"],
                "search_queries": ["Node.js", "node.js", "NODE.JS", "Go", "Rust", "Elixir", "Kotlin", "Scala", "Java", "PHP"],
            }
        }
        terms = build_search_plan(profile).terms
        self.assertLessEqual(len(terms), 8)
        normalized = [t.lower() for t in terms]
        self.assertEqual(len(normalized), len(set(normalized)))

    def test_explicit_queries_override_profile_terms(self) -> None:
        self.assertEqual(build_search_plan(self.profile, ["Node.js", "TypeScript"]).terms, ("Node.js", "TypeScript"))

    def test_track_terms_round_robin_and_repos_union(self) -> None:
        extra = _second_track()
        profile = {"preferences": {"tracks": ["backend-node", "frontend-teste"]}}
        with patch.dict(get_tracks(), {"frontend-teste": extra}):
            plan = build_search_plan(profile)
        self.assertEqual(plan.terms[:2], ("Node.js", "React"))
        self.assertIn("frontendbr/vagas", plan.github_repos)
        self.assertIn("backend-br/vagas", plan.github_repos)

    def test_request_caps(self) -> None:
        extra = _second_track()
        profile = {
            **self.profile,
            "preferences": {
                **self.profile["preferences"],
                "tracks": ["backend-node", "frontend-teste"],
                "target_levels": ["junior", "pleno", "senior"],
                "allowed_local_cities": ["Santos", "São Vicente"],
                "allowed_local_states": ["SP"],
                "allow_remote_international": True,
            },
        }
        cases = [
            ("linkedin", "job_agent.sources.linkedin.http_get_text", LinkedInJobSource(delay_seconds=0), ""),
            ("vagas_com", "job_agent.sources.vagas_com.http_get_text", VagasComJobSource(), ""),
            ("programathor", "job_agent.sources.programathor.http_get_text", ProgramaThorJobSource(), ""),
            ("gupy", "job_agent.sources.gupy.http_get_text", GupyJobSource(), ""),
            ("github", "job_agent.sources.github_vagas.http_get_json", GitHubVagasSource(), []),
            ("catho", "job_agent.sources.catho.http_get_text", CathoJobSource(delay_seconds=0), ""),
            ("geekhunter", "job_agent.sources.geekhunter.http_get_text", GeekHunterJobSource(), ""),
            ("remotar", "job_agent.sources.remotar.http_get_json", RemotarJobSource(), {}),
            ("99jobs", "job_agent.sources.jobs99.http_get_text", Jobs99JobSource(), ""),
        ]
        with patch.dict(get_tracks(), {"frontend-teste": extra}):
            for name, target, source, empty in cases:
                with patch(target, return_value=empty) as mock_get:
                    source.fetch([], profile, SETTINGS)
                self.assertGreater(mock_get.call_count, 0, name)
                self.assertLessEqual(mock_get.call_count, MAX_REQUESTS[name], name)

    def test_linkedin_levels_to_f_e(self) -> None:
        profile = {**self.profile, "preferences": {**self.profile["preferences"], "target_levels": ["junior", "pleno"]}}
        with patch("job_agent.sources.linkedin.http_get_text", return_value="") as mock_get:
            LinkedInJobSource(delay_seconds=0).fetch([], profile, SETTINGS)
        urls = [c.args[0] for c in mock_get.call_args_list]
        self.assertTrue(urls)
        self.assertTrue(all("f_E=2%2C3" in u for u in urls), urls)

    def test_linkedin_international_search_only_when_enabled(self) -> None:
        def worldwide_calls(enabled: bool) -> int:
            profile = {
                **self.profile,
                "preferences": {**self.profile["preferences"], "allow_remote_international": enabled},
            }
            with patch("job_agent.sources.linkedin.http_get_text", return_value="") as mock_get:
                LinkedInJobSource(delay_seconds=0).fetch([], profile, SETTINGS)
            return sum("Worldwide" in c.args[0] for c in mock_get.call_args_list)

        self.assertEqual(worldwide_calls(False), 0)
        self.assertGreater(worldwide_calls(True), 0)

    def test_source_urls_follow_profile(self) -> None:
        profile = {
            **self.profile,
            "preferences": {
                **self.profile["preferences"],
                "target_levels": ["pleno"],
                "allowed_local_cities": ["Recife"],
                "allowed_local_states": ["PE"],
            },
        }
        with patch("job_agent.sources.vagas_com.http_get_text", return_value="") as mock_vagas:
            VagasComJobSource().fetch(["C#"], profile, SETTINGS)
        vagas_urls = [c.args[0] for c in mock_vagas.call_args_list]
        self.assertIn("https://www.vagas.com.br/vagas-de-c-sharp", vagas_urls)
        self.assertIn("https://www.vagas.com.br/vagas-de-c-sharp-em-recife", vagas_urls)

        with patch("job_agent.sources.programathor.http_get_text", return_value="") as mock_pt:
            ProgramaThorJobSource().fetch([], profile, SETTINGS)
        pt_urls = [c.args[0] for c in mock_pt.call_args_list]
        self.assertTrue(pt_urls)
        self.assertTrue(all("expertise=Pleno" in u for u in pt_urls), pt_urls)

        with patch("job_agent.sources.catho.http_get_text", return_value="") as mock_catho:
            CathoJobSource(delay_seconds=0).fetch(["Node.js"], profile, SETTINGS)
        catho_called = [c.args[0] for c in mock_catho.call_args_list]
        self.assertIn("https://www.catho.com.br/vagas/node-js/?work_model=home_office", catho_called)
        self.assertIn("https://www.catho.com.br/vagas/node-js/", catho_called)

        with patch("job_agent.sources.geekhunter.http_get_text", return_value="") as mock_gh:
            GeekHunterJobSource().fetch(["Node.js"], profile, SETTINGS)
        gh_called = [c.args[0] for c in mock_gh.call_args_list]
        self.assertEqual(
            gh_called,
            ["https://www.geekhunter.com/pt/vagas?searchTerm=Node.js&experienceLevel=mid"],
        )

        with patch("job_agent.sources.remotar.http_get_json", return_value={}) as mock_rem:
            RemotarJobSource().fetch(["Node.js"], profile, SETTINGS)
        rem_called = [c.args[0] for c in mock_rem.call_args_list]
        self.assertEqual(rem_called, ["https://api.remotar.com.br/jobs?search=Node.js&per_page=25"])

        with patch("job_agent.sources.jobs99.http_get_text", return_value="") as mock_99:
            Jobs99JobSource().fetch(["Node.js"], profile, SETTINGS)
        j99_called = [c.args[0] for c in mock_99.call_args_list]
        self.assertEqual(
            j99_called,
            ["https://99jobs.com/opportunities/filtered_search?search%5Bterm%5D=Node.js"],
        )


if __name__ == "__main__":
    unittest.main()
