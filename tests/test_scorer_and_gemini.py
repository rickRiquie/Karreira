"""Testes do avaliador heurístico e do cliente REST da Gemini API."""


import io
import json
import tempfile
import unittest
from pathlib import Path
import urllib.error
from unittest.mock import patch

from job_agent.config import AppSettings, load_profile
from job_agent.gemini_client import GeminiClient, _extract_response_text, build_rubric
from job_agent.scorer import heuristic_analyze, owned_tag_keys
from job_agent.tracks import get_tracks, load_track_file

# Perfil fictício: os testes não dependem do data/profile.json (dados pessoais, fora do Git)
PROFILE_PATH = Path(__file__).resolve().parent / "fixtures" / "profile.json"
from job_agent.sources.gemini_search import GeminiSearchJobSource


class _FakeHTTPResponse:
    def __init__(self, payload: dict) -> None:
        self._body = json.dumps(payload).encode("utf-8")

    def read(self) -> bytes:
        return self._body

    def __enter__(self) -> "_FakeHTTPResponse":
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        return None


class TestScorerAndGemini(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.profile = load_profile(PROFILE_PATH)

    def test_owned_tag_keys_follow_the_score_rule(self) -> None:
        owned = owned_tag_keys({"core_skills": ["MySQL", "Git", "AWS", "JavaScript", "Elixir"]})
        for tag in ("mysql / sql", "sql", "git / github", "nuvem (aws / azure / gcp)", "elixir"):
            self.assertIn(tag, owned)
        for tag in ("java", "mongodb / nosql", "redis / cache"):  # JavaScript não vira Java
            self.assertNotIn(tag, owned)
        self.assertEqual(owned_tag_keys({}), frozenset())

    def test_heuristic_scores_strong_match_above_80(self) -> None:
        strong_job = {
            "title": "Desenvolvedor Back-end Júnior (Node.js / TypeScript)",
            "company": "SecAPI Tech",
            "modality": "remoto",
            "seniority": "junior",
            "tags": ["Node.js", "TypeScript", "APIs REST", "Docker", "AWS"],
            "description": (
                "Desenvolvimento de microsserviços e APIs REST em Node.js e TypeScript. "
                "Experiência com MySQL, MongoDB, Docker, AWS e boas práticas de segurança OWASP Top 10."
            ),
        }
        analysis = heuristic_analyze(strong_job, self.profile)
        self.assertEqual(analysis.analysis_source, "heuristic")
        self.assertGreaterEqual(analysis.match_score, 80)
        self.assertIn("Node.js", analysis.strengths)
        self.assertIn("TypeScript", analysis.strengths)

    def test_heuristic_scores_weak_match_low(self) -> None:
        weak_job = {
            "title": "Desenvolvedor Sênior PHP / Laravel",
            "company": "Legado Ltda",
            "modality": "nao_informado",
            "seniority": "senior",
            "tags": [],
            "description": "Manutenção de sistema legado em PHP 7, Laravel e Java.",
        }
        analysis = heuristic_analyze(weak_job, self.profile)
        self.assertLess(analysis.match_score, 30)

    def test_heuristic_penalizes_pleno_and_unmastered_primary_stack(self) -> None:
        pleno_go_job = {
            "title": "Pessoa Desenvolvedora Fullstack Go/Node.js - Pleno",
            "company": "Mplan",
            "modality": "remoto",
            "seniority": "pleno",
            "tags": ["Node.js", "TypeScript", "APIs REST", "AWS"],
            "description": "Desenvolvimento com Go, Node.js, React, Kubernetes e 3+ anos de experiência.",
        }
        analysis = heuristic_analyze(pleno_go_job, self.profile)
        self.assertLess(analysis.match_score, 55)

    def test_strengths_come_from_profile(self) -> None:
        java_track = {
            "id": "backend-java",
            "name": "Back-end Java",
            "description": "Trilha temporária de teste.",
            "titles": ["\\bjava\\b", "\\bdesenvolvedor\\b"],
            "title_exclude": [],
            "skills": [
                {"label": "Java", "pattern": "\\bjava\\b", "weight": 20},
                {"label": "Spring", "pattern": "\\bspring\\b", "weight": 15},
                {"label": "Node.js", "pattern": "\\bnode(?:\\.js|js)?\\b", "weight": 10},
                {"label": "SQL", "pattern": "\\bsql\\b", "weight": 6},
                {"label": "Docker", "pattern": "\\bdocker\\b", "weight": 6},
                {"label": "AWS", "pattern": "\\baws\\b", "weight": 6},
                {"label": "Git", "pattern": "\\bgit\\b", "weight": 3},
                {"label": "Linux", "pattern": "\\blinux\\b", "weight": 3},
            ],
            "off_stack": [],
            "search_terms": ["Java"],
            "github_repos": [],
        }
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "backend-java.json"
            path.write_text(json.dumps(java_track), encoding="utf-8")
            track = load_track_file(path)
        profile = {
            "name": "Teste",
            "core_skills": ["Java"],
            "preferences": {"tracks": ["backend-java"], "target_levels": ["junior"]},
        }
        job = {
            "title": "Desenvolvedor Node.js Júnior",
            "company": "X",
            "seniority": "junior",
            "modality": "remoto",
            "description": "APIs com Node.js.",
        }
        with patch.dict(get_tracks(), {"backend-java": track}):
            analysis = heuristic_analyze(job, profile)
        self.assertNotIn("Node.js", analysis.strengths)
        self.assertIn("Node.js", analysis.gaps)
        self.assertEqual(analysis.track, "backend-java")

    def test_ai_verb_not_counted(self) -> None:
        job = {
            "title": "Desenvolvedor Node.js Júnior",
            "company": "X",
            "seniority": "junior",
            "description": "APIs REST com Node.js. A empresa ia contratar em breve.",
        }
        profile = {**self.profile, "core_skills": [*self.profile["core_skills"], "IA Aplicada / LLMs"]}
        analysis = heuristic_analyze(job, profile)
        self.assertFalse(any("IA" in s for s in analysis.strengths))

    def test_english_gap(self) -> None:
        job = {
            "title": "Junior Node.js Engineer",
            "company": "Global",
            "seniority": "junior",
            "modality": "remoto_internacional",
            "description": "You will build APIs with Node.js and TypeScript with our team. We value experience.",
        }
        basic = {**self.profile, "languages": {"ingles": "basico"}}
        fluent = {**self.profile, "languages": {"ingles": "fluente"}}
        self.assertIn("Inglês", heuristic_analyze(job, basic).gaps)
        self.assertNotIn("Inglês", heuristic_analyze(job, fluent).gaps)
        self.assertLess(heuristic_analyze(job, basic).match_score, heuristic_analyze(job, fluent).match_score + 1)

    def test_english_gap_accepts_qualified_variants_and_rejects_negations(self) -> None:
        job = {
            "title": "Junior Node.js Engineer",
            "company": "Global",
            "seniority": "junior",
            "modality": "remoto_internacional",
            "description": "You will build APIs with Node.js and TypeScript with our team. We value experience.",
        }
        for label in ("Avançado (C1)", "B2", "Upper-Intermediate", "Fluente em conversação", "Proficiente", "Bilíngue"):
            prof = {**self.profile, "languages": {"Inglês": label}}
            self.assertNotIn("Inglês", heuristic_analyze(job, prof).gaps, msg=label)
        for bad in ("Básico", "A2", "Não fluente", "Sem inglês"):
            prof = {**self.profile, "languages": {"Inglês": bad}}
            self.assertIn("Inglês", heuristic_analyze(job, prof).gaps, msg=bad)

    def test_winning_track_must_accept_the_job(self) -> None:
        profile = {
            **self.profile,
            "preferences": {
                **self.profile["preferences"],
                "tracks": ["backend-node", "frontend", "ia-aplicada"],
                "target_levels": ["junior", "pleno", "senior"],
            },
        }
        job = {
            "title": "AI Engineer (LLMs/RAG)",
            "company": "X",
            "seniority": "pleno",
            "modality": "remoto",
            "description": "Construir produtos com LLMs, RAG, embeddings, LangChain e Python (FastAPI).",
        }
        analysis = heuristic_analyze(job, profile)
        self.assertEqual(analysis.track, "ia-aplicada")
        self.assertIn("LLMs", analysis.gaps)

    def test_track_is_recorded(self) -> None:
        job = {
            "title": "Desenvolvedor Back-end Júnior (Node.js / TypeScript)",
            "company": "X",
            "seniority": "junior",
            "modality": "remoto",
            "description": "APIs REST em Node.js e TypeScript.",
        }
        self.assertEqual(heuristic_analyze(job, self.profile).track, "backend-node")

    def test_local_summary_and_pitch_voice_with_strengths(self) -> None:
        job = {
            "title": "Desenvolvedor Back-end Júnior (Node.js / TypeScript)",
            "company": "SecAPI Tech",
            "modality": "remoto",
            "seniority": "junior",
            "tags": ["Node.js", "TypeScript"],
            "description": "APIs REST em Node.js, TypeScript e Docker.",
        }
        analysis = heuristic_analyze(job, self.profile)
        self.assertEqual(analysis.analysis_source, "heuristic")
        self.assertTrue(analysis.strengths)
        self.assertNotIn("análise heurística", analysis.summary.lower())
        self.assertIn("(leitura local)", analysis.summary)
        self.assertIn("conversa com seus pontos fortes em", analysis.summary)
        self.assertNotIn("minha base técnica", analysis.summary)
        self.assertIn("minha experiência com", analysis.pitch)
        self.assertIn("Node.js", analysis.pitch)

    def test_local_summary_and_pitch_voice_without_strengths(self) -> None:
        job = {
            "title": "Desenvolvedor Sênior PHP / Laravel",
            "company": "Legado Ltda",
            "modality": "nao_informado",
            "seniority": "senior",
            "tags": [],
            "description": "Manutenção de sistema legado em PHP 7 e Laravel.",
        }
        analysis = heuristic_analyze(job, self.profile)
        self.assertEqual(analysis.analysis_source, "heuristic")
        self.assertEqual(analysis.strengths, [])
        self.assertNotIn("análise heurística", analysis.summary.lower())
        self.assertIn("(leitura local)", analysis.summary)
        self.assertNotIn("minha base técnica", analysis.summary)
        self.assertIn("aproximação parcial com o seu perfil", analysis.summary)
        self.assertIn("acredito que minha base técnica pode agregar bastante ao time.", analysis.pitch)
        self.assertNotIn("minha experiência com minha base técnica", analysis.pitch)

    def test_rubric_uses_levels_and_tracks(self) -> None:
        rubric = build_rubric(["pleno", "senior"], ["Front-end"], False)
        self.assertIn("Pleno", rubric)
        self.assertIn("Sênior", rubric)
        self.assertIn("Front-end", rubric)
        self.assertNotIn("Node.js", rubric)
        self.assertNotIn("inglês", rubric.lower())
        self.assertIn("inglês", build_rubric(["pleno"], ["Front-end"], True).lower())

    def _capturing_client(self, captured: dict, payload: dict) -> GeminiClient:
        client = GeminiClient("AIzaFakeKey123456")

        def fake(body: dict) -> dict:
            captured["body"] = body
            return payload

        client._generate_content_with_fallback = fake  # type: ignore[method-assign]
        return client

    def test_evaluate_job_prompt_has_no_fixed_stack(self) -> None:
        front = {
            "id": "frontend-teste",
            "name": "Front-end (teste)",
            "description": "Trilha temporária.",
            "titles": ["\\bfront[\\s-]*end\\b"],
            "title_exclude": [],
            "skills": [{"label": f"S{i}", "pattern": f"\\bs{i}x\\b", "weight": 5} for i in range(8)],
            "off_stack": [],
            "search_terms": ["React"],
            "github_repos": [],
        }
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "frontend-teste.json"
            path.write_text(json.dumps(front), encoding="utf-8")
            track = load_track_file(path)
        profile = {"name": "Teste", "preferences": {"tracks": ["frontend-teste"], "target_levels": ["pleno"]}}
        captured: dict = {}
        answer = {"match_score": 70, "summary": "", "strengths": [], "gaps": [], "cv_tips": [], "pitch": ""}
        client = self._capturing_client(
            captured, {"candidates": [{"content": {"parts": [{"text": json.dumps(answer)}]}}]}
        )
        with patch.dict(get_tracks(), {"frontend-teste": track}):
            client.evaluate_job({"title": "Dev Front-end", "description": "React"}, profile)
        system_text = captured["body"]["systemInstruction"]["parts"][0]["text"]
        self.assertIn("ANTI-PROMPT-INJECTION", system_text)
        self.assertIn("Front-end (teste)", system_text)
        self.assertIn("Pleno", system_text)
        self.assertNotIn("Node.js", system_text)
        self.assertNotIn("Júnior", system_text)

    def test_search_prompt_mentions_international_when_enabled(self) -> None:
        def prompt_for(enabled: bool) -> str:
            captured: dict = {}
            client = self._capturing_client(captured, {"candidates": [{"content": {"parts": [{"text": "[]"}]}}]})
            profile = {
                **self.profile,
                "preferences": {**self.profile["preferences"], "allow_remote_international": enabled},
            }
            client.search_jobs_with_grounding([], profile)
            return captured["body"]["contents"][0]["parts"][0]["text"]

        self.assertIn("exterior", prompt_for(True).lower())
        self.assertNotIn("exterior", prompt_for(False).lower())
        self.assertNotIn("Santos - SP OU", prompt_for(False))

    @patch("urllib.request.urlopen")
    def test_gemini_evaluate_job_uses_header_key_and_json_schema(self, mock_urlopen) -> None:
        captured = {}

        def fake_urlopen(req, timeout=45):
            captured["url"] = req.full_url
            captured["headers"] = {k.lower(): v for k, v in req.header_items()}
            captured["body"] = json.loads(req.data.decode("utf-8"))
            return _FakeHTTPResponse(
                {
                    "candidates": [
                        {
                            "content": {
                                "parts": [
                                    {
                                        "text": json.dumps(
                                            {
                                                "match_score": 88,
                                                "summary": "Excelente alinhamento com Node.js e AWS.",
                                                "strengths": ["Node.js e TypeScript", "OWASP Top 10"],
                                                "gaps": ["NestJS"],
                                                "cv_tips": ["Destacar experiência com Node.js"],
                                                "pitch": "Olá! Sou Candidato...",
                                            }
                                        )
                                    }
                                ]
                            }
                        }
                    ]
                }
            )

        mock_urlopen.side_effect = fake_urlopen
        client = GeminiClient(api_key="AIzaFakeKey123456", model="gemini-3.5-flash-lite")
        res = client.evaluate_job(
            {"title": "Dev Node.js Jr", "company": "Acme", "description": "Node + TS"},
            self.profile,
        )

        self.assertEqual(res.match_score, 88)
        self.assertEqual(res.analysis_source, "gemini")
        self.assertNotIn("AIzaFakeKey123456", captured["url"])
        self.assertEqual(captured["headers"].get("x-goog-api-key"), "AIzaFakeKey123456")
        self.assertNotIn("tools", captured["body"])
        self.assertEqual(
            captured["body"]["generationConfig"]["responseMimeType"],
            "application/json",
        )
        self.assertIn("responseSchema", captured["body"]["generationConfig"])

    @patch("urllib.request.urlopen")
    def test_gemini_search_grounding_never_sends_response_mime_type(self, mock_urlopen) -> None:
        captured = {}

        def fake_urlopen(req, timeout=45):
            captured["body"] = json.loads(req.data.decode("utf-8"))
            md_json = """Aqui estão as vagas encontradas:
```json
[
  {
    "title": "Desenvolvedor Node.js Júnior",
    "company": "NuvemBR",
    "url": "invalid-relative-url",
    "location": "Remoto - Brasil",
    "modality": "remoto",
    "salary": "R$ 4.500",
    "description": "Node.js, TypeScript e APIs REST.",
    "published_at": "2026-11-20"
  }
]
```"""
            return _FakeHTTPResponse(
                {
                    "candidates": [
                        {
                            "content": {"parts": [{"text": md_json}]},
                            "groundingMetadata": {
                                "groundingChunks": [
                                    {
                                        "web": {
                                            "uri": "https://nuvembr.gupy.io/jobs/777",
                                            "title": "Desenvolvedor Node.js Júnior",
                                        }
                                    }
                                ]
                            },
                        }
                    ]
                }
            )

        mock_urlopen.side_effect = fake_urlopen
        client = GeminiClient(api_key="AIzaFakeKey123456", model="gemini-3.5-flash-lite")
        jobs = client.search_jobs_with_grounding(["Node.js"], self.profile)

        self.assertIn("tools", captured["body"])
        self.assertEqual(captured["body"]["tools"], [{"google_search": {}}])
        self.assertNotIn("responseMimeType", captured["body"]["generationConfig"])
        self.assertNotIn("responseSchema", captured["body"]["generationConfig"])
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0].url, "https://nuvembr.gupy.io/jobs/777")
        prompt_sent = captured["body"]["contents"][0]["parts"][0]["text"]
        self.assertIn("Glassdoor", prompt_sent)
        self.assertIn("Indeed", prompt_sent)

    @patch("time.sleep")
    @patch("urllib.request.urlopen")
    def test_gemini_retries_on_429(self, mock_urlopen, mock_sleep) -> None:
        err_429 = urllib.error.HTTPError(
            url="https://generativelanguage.googleapis.com/v1beta/models",
            code=429,
            msg="Too Many Requests",
            hdrs=None,
            fp=io.BytesIO(b'{"error":{"message":"Quota exceeded"}}'),
        )
        ok_resp = _FakeHTTPResponse(
            {
                "models": [
                    {"name": "models/gemini-2.5-flash-preview-tts", "supportedGenerationMethods": ["generateContent"]},
                    {"name": "models/gemini-3-pro-image", "supportedGenerationMethods": ["generateContent"]},
                    {"name": "models/gemini-3.5-transcribe", "supportedGenerationMethods": ["generateContent"]},
                    {"name": "models/gemini-flash-latest", "supportedGenerationMethods": ["generateContent"]},
                    {"name": "models/gemini-3.8-flash", "supportedGenerationMethods": ["generateContent"]},
                    {"name": "models/gemini-3.5-flash-lite", "supportedGenerationMethods": ["generateContent"]},
                ]
            }
        )
        mock_urlopen.side_effect = [err_429, ok_resp]

        client = GeminiClient(api_key="AIzaFakeKey123456", max_retries=2)
        try:
            models = client.list_models()
        finally:
            err_429.close()
        self.assertEqual(
            [m["name"] for m in models],
            ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-flash-latest"],
        )
        self.assertEqual(mock_urlopen.call_count, 2)
        mock_sleep.assert_called_once()

    def test_extract_response_text_ignores_thought_parts(self) -> None:
        payload = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {"thought": True, "text": "raciocínio interno que não deve aparecer"},
                            {"text": '{"match_score": 85}'},
                        ]
                    }
                }
            ]
        }
        self.assertEqual(_extract_response_text(payload), '{"match_score": 85}')

    @patch("urllib.request.urlopen")
    def test_gemini_falls_back_on_503_to_lite_model(self, mock_urlopen) -> None:
        called_urls: list[str] = []
        err_503 = urllib.error.HTTPError(
            url="https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
            code=503,
            msg="Service Unavailable",
            hdrs=None,
            fp=io.BytesIO(b'{"error":{"message":"High demand"}}'),
        )
        ok_resp = _FakeHTTPResponse(
            {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": json.dumps(
                                        {
                                            "match_score": 82,
                                            "summary": "Boa aderência via fallback.",
                                            "strengths": ["Node.js"],
                                            "gaps": ["Go"],
                                            "cv_tips": ["Destacar APIs REST"],
                                            "pitch": "Olá!",
                                        }
                                    )
                                }
                            ]
                        }
                    }
                ]
            }
        )

        def fake_urlopen(req, timeout=25):
            called_urls.append(req.full_url)
            if len(called_urls) == 1:
                raise err_503
            return ok_resp

        mock_urlopen.side_effect = fake_urlopen
        client = GeminiClient(
            api_key="AIzaFakeKey123456", model="gemini-3.8-flash", max_retries=0
        )
        try:
            res = client.evaluate_job(
                {"title": "Dev Node.js", "company": "Mplan", "description": "Node"},
                self.profile,
            )
        finally:
            err_503.close()

        self.assertEqual(res.match_score, 82)
        self.assertEqual(len(called_urls), 2)
        self.assertIn("models/gemini-3.8-flash:generateContent", called_urls[0])
        self.assertIn("models/gemini-3.5-flash-lite:generateContent", called_urls[1])

    @patch("time.sleep")
    @patch("urllib.request.urlopen")
    def test_grounding_429_quota_fails_fast_without_cascade_retries(
        self, mock_urlopen, mock_sleep
    ) -> None:
        err_429 = urllib.error.HTTPError(
            url="https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
            code=429,
            msg="Too Many Requests",
            hdrs=None,
            fp=io.BytesIO(
                b'{"error":{"message":"You exceeded your current quota, please check your plan and billing details."}}'
            ),
        )
        mock_urlopen.side_effect = err_429
        try:
            res = GeminiSearchJobSource().fetch(
                ["Node.js"],
                self.profile,
                AppSettings(gemini_api_key="AIzaFakeKey123456", gemini_model="gemini-3.5-flash-lite"),
            )
        finally:
            err_429.close()

        self.assertEqual(mock_urlopen.call_count, 1)
        mock_sleep.assert_not_called()
        self.assertEqual(res.jobs, [])
        self.assertIn("Google Search Grounding", res.error)
        self.assertIn("429", res.error)


    def test_evaluate_job_optional_salary_estimate_schema_and_sanitization(self) -> None:
        captured: dict = {}
        valid_answer = {
            "match_score": 82,
            "summary": "Boa vaga.",
            "strengths": ["Python"],
            "gaps": [],
            "cv_tips": ["Destacar APIs"],
            "pitch": "Olá!",
            "salary_estimate": {
                "min": 7000,
                "max": 9500,
                "currency": "BRL",
                "regime": "clt",
                "rationale": "<script>x</script>Referência pleno BR.",
            },
        }
        client = self._capturing_client(
            captured, {"candidates": [{"content": {"parts": [{"text": json.dumps(valid_answer)}]}}]}
        )
        res = client.evaluate_job({"title": "Dev Python Pleno", "description": "Python"}, self.profile)
        schema = captured["body"]["generationConfig"]["responseSchema"]
        self.assertIn("salary_estimate", schema["properties"])
        self.assertNotIn("salary_estimate", schema["required"])
        assert res.salary_estimate is not None
        self.assertEqual(res.salary_estimate["min"], 7000)
        self.assertEqual(res.salary_estimate["max"], 9500)
        self.assertEqual(res.salary_estimate["currency"], "BRL")
        self.assertEqual(res.salary_estimate["regime"], "clt")
        self.assertNotIn("<script>", res.salary_estimate["rationale"])

        # Estimativa inválida (fora dos limites) é descartada sem quebrar evaluate_job
        bad_answer = {**valid_answer, "salary_estimate": {"min": 100, "max": 999999, "currency": "BRL", "regime": "clt"}}
        client_bad = self._capturing_client(
            {}, {"candidates": [{"content": {"parts": [{"text": json.dumps(bad_answer)}]}}]}
        )
        res_bad = client_bad.evaluate_job({"title": "Dev Python Pleno", "description": "Python"}, self.profile)
        self.assertIsNone(res_bad.salary_estimate)

    def test_evaluate_job_giant_integer_salary_does_not_raise(self) -> None:
        # Regressão: int de 400 dígitos (possível via prompt injection) estourava math.isnan.
        giant = "1" + "0" * 400
        raw_text = (
            '{"match_score": 70, "summary": "ok", "strengths": [], "gaps": [], "cv_tips": [], '
            f'"pitch": "", "salary_estimate": {{"min": {giant}, "max": {giant}0, "currency": "BRL"}}}}'
        )
        client = self._capturing_client(
            {}, {"candidates": [{"content": {"parts": [{"text": raw_text}]}}]}
        )
        res = client.evaluate_job({"title": "Dev Python Pleno", "description": "Python"}, self.profile)
        self.assertIsNone(res.salary_estimate)
        self.assertEqual(res.analysis_source, "gemini")


if __name__ == "__main__":
    unittest.main()
