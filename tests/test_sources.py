"""Testes dos conectores Gupy, GitHub Vagas BR e pipeline multi-fonte."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from job_agent.config import AppSettings, load_profile
from job_agent.db import JobDatabase
from job_agent.gemini_client import GeminiAPIError
from job_agent.models import RawJob, SourceResult
from job_agent.pipeline import JobSearchPipeline
from job_agent.sources.base import JobSource
from job_agent.sources.catho import CathoJobSource
from job_agent.sources.geekhunter import GeekHunterJobSource
from job_agent.sources.github_vagas import GitHubVagasSource
from job_agent.sources.gupy import GupyJobSource
from job_agent.sources.jobs99 import Jobs99JobSource
from job_agent.sources.linkedin import LinkedInJobSource
from job_agent.sources.programathor import ProgramaThorJobSource
from job_agent.sources.remotar import RemotarJobSource
from job_agent.sources.vagas_com import VagasComJobSource

# Perfil fictício: os testes não dependem do data/profile.json (dados pessoais, fora do Git)
PROFILE_PATH = Path(__file__).resolve().parent / "fixtures" / "profile.json"


class _FakeSuccessSource(JobSource):
    name = "gupy"

    def fetch(self, queries, profile, settings):
        return SourceResult(
            source="gupy",
            jobs=[
                RawJob(
                    source="gupy",
                    title="Desenvolvedor Node.js Júnior",
                    company="API Tech",
                    url="https://apitech.gupy.io/jobs/100",
                    is_remote_hint=True,
                    description="Node.js, TypeScript, APIs REST, Docker e AWS.",
                ),
                RawJob(
                    source="gupy",
                    title="Desenvolvedor Node.js Júnior",
                    company="SP Presencial SA",
                    url="https://sp.gupy.io/jobs/101",
                    city="São Paulo",
                    state="SP",
                    is_remote_hint=False,
                    modality_hint="hibrido",
                    description="Híbrido em São Paulo capital.",
                ),
            ],
        )


class _FakeFailingSource(JobSource):
    name = "github"

    def fetch(self, queries, profile, settings):
        raise RuntimeError("Timeout simulado no GitHub")


def _first_then_empty(first_html: str):
    """Mock de http_get_text: devolve o HTML do teste na primeira chamada e vazio nas seguintes."""
    calls = {"n": 0}

    def fake(url: str, *args, **kwargs) -> str:
        calls["n"] += 1
        return first_html if calls["n"] == 1 else ""

    return fake


class TestSourcesAndPipeline(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.profile = load_profile(PROFILE_PATH)
        cls.settings = AppSettings(gemini_api_key="", gemini_model="gemini-3.5-flash-lite")

    @patch("job_agent.sources.gupy.http_get_text")
    def test_gupy_parses_next_data_payload_and_filters_talent_pool(self, mock_get) -> None:
        def wrap_next_html(job_list: dict) -> str:
            payload = {"props": {"pageProps": {"initialJobList": job_list}}}
            return (
                "<html><head>"
                f'<script id="__NEXT_DATA__" type="application/json">{json.dumps(payload)}</script>'
                "</head><body></body></html>"
            )

        mock_get.side_effect = [
            wrap_next_html(
                {
                    "data": [
                        {
                            "id": 10,
                            "name": "Dev Back-end Node.js Júnior",
                            "careerPageName": "Empresa Data",
                            "jobUrl": "https://data.gupy.io/jobs/10",
                            "description": "<p>Stack: <strong>Node.js</strong> e TypeScript.</p>",
                            "type": "vacancy_type_effective",
                            "isRemoteWork": True,
                            "workplaceType": "remote",
                            "publishedDate": "2026-11-20T10:00:00Z",
                        },
                        {
                            "id": 11,
                            "name": "Banco de Talentos Node.js",
                            "careerPageName": "Empresa Talent",
                            "jobUrl": "https://talent.gupy.io/jobs/11",
                            "description": "Banco de talentos",
                            "type": "vacancy_type_talent_pool",
                            "workplaceType": "remote",
                        },
                    ]
                }
            ),
            wrap_next_html(
                {
                    "results": [
                        {
                            "id": 20,
                            "jobName": "Dev TypeScript Santos",
                            "companyName": "Porto Dev",
                            "url": "https://porto.gupy.io/jobs/20",
                            "description": "<div>Híbrido em Santos - SP</div>",
                            "type": "vacancy_type_internship",
                            "isRemoteWork": False,
                            "workplaceType": "hybrid",
                            "addressCity": "Santos",
                            "addressState": "SP",
                        }
                    ]
                }
            ),
        ]
        source = GupyJobSource(limit_per_query=10)
        res = source.fetch(["Node.js", "TypeScript"], self.profile, self.settings)
        self.assertEqual(res.error, "")
        self.assertEqual(len(res.jobs), 2)
        self.assertEqual(res.jobs[0].description, "Stack: Node.js e TypeScript.")
        self.assertTrue(res.jobs[0].is_remote_hint)
        self.assertEqual(res.jobs[1].city, "Santos")
        self.assertEqual(res.jobs[1].modality_hint, "hibrido")
        self.assertEqual(res.jobs[1].seniority_hint, "estagio")

        called_urls = [call.args[0] for call in mock_get.call_args_list]
        self.assertEqual(
            called_urls,
            [
                "https://portal.gupy.io/job-search/term=Node.js",
                "https://portal.gupy.io/job-search/term=TypeScript",
            ],
        )

    @patch("job_agent.sources.github_vagas.http_get_json")
    def test_github_ignores_pull_requests_and_extracts_metadata(self, mock_get) -> None:
        mock_get.return_value = [
            {
                "id": 1,
                "title": "[Remoto] Desenvolvedor Node.js Júnior @ StartupX",
                "html_url": "https://github.com/backend-br/vagas/issues/1",
                "body": "Buscamos dev Node.js, TypeScript e Docker.",
                "labels": [{"name": "Remoto"}, {"name": "Júnior"}],
                "created_at": "2026-11-21T08:00:00Z",
            },
            {
                "id": 3,
                "title": "[Remoto] Back-end Developer JR - PORT LOUIS",
                "html_url": "https://github.com/backend-br/vagas/issues/3",
                "body": "API REST em Node.js.",
                "labels": [{"name": "Remoto"}],
                "created_at": "2026-11-21T09:00:00Z",
            },
            {
                "id": 2,
                "title": "PR que deve ser ignorado",
                "html_url": "https://github.com/backend-br/vagas/pull/2",
                "pull_request": {"url": "https://api.github.com/..."},
                "body": "",
                "labels": [],
            },
        ]
        source = GitHubVagasSource(repos=("backend-br/vagas",))
        res = source.fetch(["Node.js"], self.profile, self.settings)
        self.assertEqual(len(res.jobs), 2)
        self.assertEqual(res.jobs[0].company, "StartupX")
        self.assertEqual(res.jobs[1].company, "PORT LOUIS")
        self.assertTrue(res.jobs[0].is_remote_hint)
        self.assertIn("Júnior", res.jobs[0].labels)

    def test_prune_keeps_international_remote_jobs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = JobDatabase(Path(tmp) / "jobs.db")
            db.init_db()
            profile = {
                **self.profile,
                "preferences": {**self.profile["preferences"], "allow_remote_international": True},
            }
            db.upsert_job(
                {
                    "source": "linkedin",
                    "title": "Junior Node.js Engineer",
                    "company": "Global",
                    "url": "https://example.com/jobs/1",
                    "modality": "remoto_internacional",
                    "location": "Worldwide",
                    "seniority": "junior",
                    "description": (
                        "We hire worldwide. You will build APIs with Node.js and TypeScript "
                        "with our team. Paid in USD."
                    ),
                }
            )
            pipeline = JobSearchPipeline(db=db, settings=self.settings, profile=profile)
            result = pipeline.prune_outdated_new_jobs()
            self.assertEqual(result["removed"], 0)
            self.assertEqual(len(db.list_jobs()), 1)

    @patch("job_agent.sources.linkedin.http_get_text")
    def test_linkedin_details_follow_profile_levels_and_tracks(self, mock_get) -> None:
        def card(job_id: str, title: str) -> str:
            return f"""
          <li>
            <div class="base-search-card" data-entity-urn="urn:li:jobPosting:{job_id}">
              <a class="base-card__full-link" href="https://www.linkedin.com/jobs/view/vaga-{job_id}">Link</a>
              <h3 class="base-search-card__title">{title}</h3>
              <h4 class="base-search-card__subtitle">Empresa {job_id}</h4>
              <span class="job-search-card__location">Brasil</span>
            </div>
          </li>"""

        search_html = "<ul>" + card("111", "Desenvolvedor Java Sênior") + card("222", "Desenvolvedor Java Júnior") + card("333", "Desenvolvedor Front-end React Sênior") + card("444", "Desenvolvedor Sênior") + "</ul>"
        search_once = _first_then_empty(search_html)
        detail_calls: list[str] = []

        def fake(url: str, *args, **kwargs) -> str:
            if "jobPosting/" in url:
                detail_calls.append(url.rsplit("/", 1)[-1])
                return ""
            return search_once(url)

        mock_get.side_effect = fake
        profile = {
            **self.profile,
            "preferences": {**self.profile["preferences"], "tracks": ["backend-java"], "target_levels": ["senior"]},
        }
        LinkedInJobSource(delay_seconds=0, max_details=5).fetch(["Java"], profile, self.settings)
        # 222: nível fora do perfil; 333: título de outra trilha; 444: título genérico (busca o detalhe)
        self.assertEqual(detail_calls, ["111", "444"])

    @patch("job_agent.sources.linkedin.http_get_text")
    def test_linkedin_parses_search_cards_and_detail_description(self, mock_get) -> None:
        search_html = """
        <ul>
          <li>
            <div class="base-search-card" data-entity-urn="urn:li:jobPosting:4485169058">
              <a class="base-card__full-link" href="https://www.linkedin.com/jobs/view/junior-back-end-engineer-at-chekhub-4485169058?position=1&amp;trk=abc">Link</a>
              <h3 class="base-search-card__title">Junior Back End Engineer (Node.js)</h3>
              <h4 class="base-search-card__subtitle">Chekhub</h4>
              <span class="job-search-card__location">Brasil</span>
              <time datetime="2026-11-20">2026-11-20</time>
            </div>
          </li>
        </ul>
        """
        detail_html = """
        <div class="show-more-less-html__markup">
          <p>Buscamos dev júnior com Node.js, TypeScript e APIs REST.</p>
        </div>
        """
        search_once = _first_then_empty(search_html)
        mock_get.side_effect = lambda url, *a, **k: detail_html if "jobPosting/" in url else search_once(url)
        source = LinkedInJobSource(delay_seconds=0, max_details=2)
        res = source.fetch(["Node.js"], self.profile, self.settings)
        self.assertEqual(res.error, "")
        self.assertEqual(len(res.jobs), 1)
        self.assertEqual(res.jobs[0].company, "Chekhub")
        self.assertEqual(
            res.jobs[0].url,
            "https://www.linkedin.com/jobs/view/junior-back-end-engineer-at-chekhub-4485169058",
        )
        self.assertIn("APIs REST", res.jobs[0].description)

    @patch("job_agent.sources.programathor.http_get_text")
    def test_programathor_parses_junior_cards(self, mock_get) -> None:
        pt_html = """
        <a href="/jobs/33925-desenvolvedor-a-node-junior">
          <div class="cell-list-content">
            <h3 class="text-24">Desenvolvedor(a) Node.js Júnior<span class="new-label">NOVA</span></h3>
            <div class="cell-list-content-icon">
              <span><i class="fa fa-briefcase"></i>Velvet</span>
              <span><i class="fas fa-map-marker-alt"></i>Remoto</span>
              <span><i class="far fa-chart-bar"></i>Júnior</span>
              <span><i class="far fa-money-bill-alt"></i>R$ 4.000</span>
            </div>
            <div><span class="tag-list">Node.js</span><span class="tag-list">TypeScript</span></div>
          </div>
        </a>
        """
        mock_get.side_effect = _first_then_empty(pt_html)
        res = ProgramaThorJobSource().fetch(["Node.js"], self.profile, self.settings)
        self.assertEqual(res.error, "")
        self.assertEqual(len(res.jobs), 1)
        self.assertEqual(res.jobs[0].title, "Desenvolvedor(a) Node.js Júnior")
        self.assertEqual(res.jobs[0].company, "Velvet")
        self.assertTrue(res.jobs[0].is_remote_hint)
        self.assertEqual(res.jobs[0].salary, "R$ 4.000")
        self.assertIn("TypeScript", res.jobs[0].labels)

    @patch("job_agent.sources.vagas_com.http_get_text")
    def test_vagas_com_parses_listing_cards(self, mock_get) -> None:
        vagas_html = """
        <li class="vaga odd">
          <a class="link-detalhes-vaga" data-id-vaga="2841827" title="Desenvolvedor Node.js Jr" href="/vagas/v2841827/desenvolvedor-node-js-jr">Desenvolvedor Node.js Jr</a>
          <span class="emprVaga">HStern</span>
          <span class="nivelVaga">Júnior</span>
          <div class="detalhes"><p>Descrição: APIs REST em Node.js e TypeScript.</p></div>
          <span class="vaga-local">Home Office - Brasil</span>
          <span class="data-publicacao">20/11/2026</span>
        </li>
        """
        mock_get.side_effect = _first_then_empty(vagas_html)
        res = VagasComJobSource().fetch(["Node.js"], self.profile, self.settings)
        self.assertEqual(res.error, "")
        self.assertEqual(len(res.jobs), 1)
        self.assertEqual(res.jobs[0].company, "HStern")
        self.assertEqual(
            res.jobs[0].url,
            "https://www.vagas.com.br/vagas/v2841827/desenvolvedor-node-js-jr",
        )
        self.assertTrue(res.jobs[0].is_remote_hint)

    @patch("job_agent.sources.catho.http_get_text")
    def test_catho_parses_articles_and_detail_ld_json(self, mock_get) -> None:
        list_html = """
        <article>
          <span class="tag pub_ontem mb-2">Publicada em 20/11</span>
          <h2 class="title_offer">
            <a href="/vagas/desenvolvedor-node-js-junior/39229495">Desenvolvedor Node.js Júnior</a>
          </h2>
          <p class="mb-2"><span class="text-12">Nuvem Corp</span></p>
          <p><span class="icon i_job_location"></span> <strong>1 vaga</strong> - Home Office</p>
          <p><span class="icon i_salary"></span> <strong>A partir de R$ 4.000,00</strong></p>
        </article>
        """
        detail_html = """
        <html><head>
        <script type="application/ld+json">
        {
          "@context": "https://schema.org/",
          "@type": "JobPosting",
          "title": "Desenvolvedor Node.js Júnior",
          "description": "Desenvolvimento de APIs REST com Node.js, TypeScript e Docker.",
          "datePosted": "2026-11-20",
          "jobLocationType": "TELECOMMUTE",
          "hiringOrganization": {"name": "Nuvem Corp"}
        }
        </script>
        </head><body></body></html>
        """
        search_once = _first_then_empty(list_html)
        mock_get.side_effect = (
            lambda url, *a, **k: detail_html if "/39229495" in url else search_once(url)
        )
        res = CathoJobSource(delay_seconds=0, max_details=2).fetch(["Node.js"], self.profile, self.settings)
        self.assertEqual(res.error, "")
        self.assertEqual(len(res.jobs), 1)
        self.assertEqual(res.jobs[0].company, "Nuvem Corp")
        self.assertEqual(res.jobs[0].url, "https://www.catho.com.br/vagas/desenvolvedor-node-js-junior/39229495")
        self.assertEqual(res.jobs[0].salary, "A partir de R$ 4.000,00")
        self.assertTrue(res.jobs[0].is_remote_hint)
        self.assertEqual(res.jobs[0].published_at, "2026-11-20")
        self.assertIn("TypeScript e Docker", res.jobs[0].description)

    @patch("job_agent.sources.geekhunter.http_get_text")
    def test_geekhunter_parses_cards_and_ld_json_fallback(self, mock_get) -> None:
        card_html = """
        <ul>
          <li id="job-dev-node-junior-1">
            <article>
              <p>Publicada há 2 dias</p>
              <h3><a href="/pt/acme-tech-1/jobs/dev-node-junior-1">Desenvolvedor Node.js Júnior</a></h3>
              <p>Júnior</p>
              <p>Remoto</p>
              <p>São Paulo, SP, Brasil</p>
              <p>Tarefas e Responsabilidades</p>
              <p>Construir serviços back-end escaláveis em Node.js.</p>
              <p>Requisitos</p>
              <p>Node.js</p>
              <p>TypeScript</p>
              <p>+2</p>
            </article>
          </li>
        </ul>
        """
        mock_get.side_effect = _first_then_empty(card_html)
        res = GeekHunterJobSource().fetch(["Node.js"], self.profile, self.settings)
        self.assertEqual(res.error, "")
        self.assertEqual(len(res.jobs), 1)
        self.assertEqual(res.jobs[0].company, "Acme Tech")
        self.assertEqual(res.jobs[0].url, "https://www.geekhunter.com/pt/acme-tech-1/jobs/dev-node-junior-1")
        self.assertTrue(res.jobs[0].is_remote_hint)
        self.assertEqual(res.jobs[0].seniority_hint, "Júnior")
        self.assertEqual(res.jobs[0].labels, ["Node.js", "TypeScript"])
        self.assertIn("Tecnologias: Node.js, TypeScript", res.jobs[0].description)

        ld_html = """
        <script type="application/ld+json">
        {
          "@context": "https://schema.org",
          "@type": "ItemList",
          "itemListElement": [
            {
              "@type": "ListItem",
              "position": 1,
              "url": "https://www.geekhunter.com/pt/beta-labs/jobs/backend-node-2",
              "name": "Backend Node.js"
            }
          ]
        }
        </script>
        """
        mock_get.side_effect = _first_then_empty(ld_html)
        res_ld = GeekHunterJobSource().fetch(["Node.js"], self.profile, self.settings)
        self.assertEqual(len(res_ld.jobs), 1)
        self.assertEqual(res_ld.jobs[0].company, "Beta Labs")

    @patch("job_agent.sources.remotar.http_get_json")
    def test_remotar_parses_json_salary_and_skips_inactive(self, mock_get) -> None:
        payload = {
            "data": [
                {
                    "id": 172540,
                    "title": "Desenvolvedor Node.js Júnior",
                    "subtitle": "Atuação 100% remota em APIs REST.",
                    "description": "<p>Stack: <strong>Node.js</strong> e TypeScript.</p>",
                    "externalLink": "https://empresa.com/vaga/172540",
                    "expired": False,
                    "active": True,
                    "createdAt": "2026-11-20T05:15:27-03:00",
                    "company": {"name": "Remotar Tech"},
                    "jobSalary": {"from": 600000, "to": 600000, "currency": "BRL", "type": "monthly"},
                    "jobTags": [{"tag": {"name": "👶🏽 Júnior"}}, {"tag": {"name": "🌍 100% Remoto"}}],
                    "jobCategories": [{"category": {"name": "Programação"}}],
                },
                {
                    "id": 172541,
                    "title": "Vaga Expirada",
                    "expired": True,
                    "active": True,
                },
                {
                    "id": 172542,
                    "title": "Software Engineer International",
                    "description": "Worldwide remote.",
                    "expired": False,
                    "active": True,
                    "companyDisplayName": "Global Inc",
                    "jobSalary": {"from": 400000, "to": 500000, "currency": "USD", "type": "monthly"},
                    "jobTags": [{"tag": {"name": "✈️ Vaga internacional"}}],
                },
            ]
        }
        mock_get.side_effect = [payload, {"data": []}, {"data": []}, {"data": []}]
        res = RemotarJobSource().fetch(["Node.js"], self.profile, self.settings)
        self.assertEqual(res.error, "")
        self.assertEqual(len(res.jobs), 2)
        self.assertEqual(res.jobs[0].company, "Remotar Tech")
        self.assertEqual(res.jobs[0].salary, "R$ 6.000")
        self.assertEqual(res.jobs[0].modality_hint, "remoto")
        self.assertEqual(res.jobs[0].seniority_hint, "Júnior")
        self.assertIn("100% Remoto", res.jobs[0].labels)
        self.assertEqual(res.jobs[1].salary, "USD 4.000 - USD 5.000")
        self.assertEqual(res.jobs[1].modality_hint, "remoto_internacional")
        self.assertEqual(res.jobs[1].url, "https://remotar.com.br/job/172542")

    @patch("job_agent.sources.jobs99.http_get_text")
    def test_99jobs_parses_cards_and_strips_utm(self, mock_get) -> None:
        html_99 = """
        <a class="opportunity-card" href="https://99jobs.com/acme/jobs/506622-dev-node?utm_source=tagportal&amp;utm_medium=ses">
          <div class="opportunity-card-content">
            <h1>Desenvolvedor Node.js</h1>
            <div class="opportunity-labels">
              <span class="opportunity-label opportunity-label-level"> Júnior </span>
              <span class="opportunity-label opportunity-label-acting-mode">Remoto</span>
            </div>
            <div class="opportunity-address"><p> Santos, SP </p></div>
            <div class="opportunity-company-infos"><h2> Acme Brasil </h2></div>
          </div>
        </a>
        """
        mock_get.side_effect = _first_then_empty(html_99)
        res = Jobs99JobSource().fetch(["Node.js"], self.profile, self.settings)
        self.assertEqual(res.error, "")
        self.assertEqual(len(res.jobs), 1)
        self.assertEqual(res.jobs[0].url, "https://99jobs.com/acme/jobs/506622-dev-node")
        self.assertEqual(res.jobs[0].company, "Acme Brasil")
        self.assertEqual(res.jobs[0].city, "Santos")
        self.assertEqual(res.jobs[0].state, "SP")
        self.assertTrue(res.jobs[0].is_remote_hint)
        self.assertEqual(res.jobs[0].seniority_hint, "Júnior")

    def test_pipeline_auto_enables_gemini_search_when_key_configured(self) -> None:
        class _DummyGeminiSearch(JobSource):
            name = "gemini_search"

            def __init__(self) -> None:
                self.called = False

            def fetch(self, queries, profile, settings):
                self.called = True
                return SourceResult(source=self.name, jobs=[])

        dummy_gs = _DummyGeminiSearch()
        with tempfile.TemporaryDirectory() as tmp:
            db = JobDatabase(Path(tmp) / "gs_auto.db")
            db.init_db()
            pipeline = JobSearchPipeline(
                db=db,
                settings=AppSettings(gemini_api_key="AIzaFakeKey123", gemini_model="gemini-3.5-flash-lite"),
                profile=self.profile,
                sources={"gupy": _FakeSuccessSource(), "gemini_search": dummy_gs},
                ai_delay_seconds=0,
            )
            with patch("job_agent.gemini_client.GeminiClient.evaluate_job") as mock_eval:
                from job_agent.models import JobAnalysis

                mock_eval.return_value = JobAnalysis(
                    match_score=85,
                    analysis_source="gemini",
                    summary="Compatível",
                )
                summary = pipeline.run(selected_sources=None, use_ai=True)
            self.assertTrue(dummy_gs.called)
            self.assertIn("gemini_search", summary["sources"])

    def test_pipeline_isolates_source_errors_and_records_run(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = JobDatabase(Path(tmp) / "pipe.db")
            db.init_db()
            pipeline = JobSearchPipeline(
                db=db,
                settings=self.settings,
                profile=self.profile,
                sources={
                    "gupy": _FakeSuccessSource(),
                    "github": _FakeFailingSource(),
                },
                ai_delay_seconds=0,
            )
            summary = pipeline.run(selected_sources=["gupy", "github"], use_ai=False)

            self.assertEqual(summary["status"], "completed_with_warnings")
            self.assertEqual(summary["total_fetched"], 2)
            self.assertEqual(summary["filtered_out"], 1)
            self.assertEqual(summary["new_jobs"], 1)
            self.assertEqual(len(summary["errors"]), 1)

            runs = db.list_search_runs()
            self.assertEqual(len(runs), 1)
            self.assertEqual(runs[0]["new_jobs"], 1)

    @patch("job_agent.gemini_client.GeminiClient.evaluate_job")
    def test_pipeline_breaks_ai_loop_on_429_quota_error(self, mock_eval) -> None:
        class _MultiJobSource(JobSource):
            name = "gupy"

            def fetch(self, queries, profile, settings):
                return SourceResult(
                    source="gupy",
                    jobs=[
                        RawJob(
                            source="gupy",
                            title=f"Desenvolvedor Node.js Júnior #{i}",
                            company=f"Empresa {i}",
                            url=f"https://empresa{i}.gupy.io/jobs/{i}",
                            is_remote_hint=True,
                            description="APIs REST em Node.js, TypeScript e Docker.",
                        )
                        for i in (1, 2, 3)
                    ],
                )

        mock_eval.side_effect = GeminiAPIError("HTTP 429 quota exceeded", status_code=429)

        with tempfile.TemporaryDirectory() as tmp:
            db = JobDatabase(Path(tmp) / "quota.db")
            db.init_db()
            pipeline = JobSearchPipeline(
                db=db,
                settings=AppSettings(gemini_api_key="AIzaFakeKey123", gemini_model="gemini-3.5-flash-lite"),
                profile=self.profile,
                sources={"gupy": _MultiJobSource()},
                ai_delay_seconds=0,
            )
            summary = pipeline.run(selected_sources=["gupy"], use_ai=True)

            self.assertEqual(summary["new_jobs"], 3)
            self.assertEqual(summary["ai_analyzed"], 0)
            self.assertEqual(mock_eval.call_count, 1)
            self.assertEqual(len(summary["errors"]), 1)


if __name__ == "__main__":
    unittest.main()
