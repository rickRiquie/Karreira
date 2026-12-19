"""Testes de regressão das correções da auditoria de segurança (modo remoto, .env, Gemini, SSRF, export)."""

from __future__ import annotations

import http.client
import http.server
import io
import json
import os
import stat
import tempfile
import threading
import unittest
import urllib.request
from pathlib import Path
from unittest.mock import patch

from job_agent.config import (
    load_profile,
    load_settings,
    parse_env_file,
    sanitize_profile,
    save_env_updates,
    save_profile,
)
from job_agent.db import JobDatabase
from job_agent.exporter import export_csv, export_markdown
from job_agent.gemini_client import GeminiAPIError, GeminiClient
from job_agent.http_security import SafeRedirectHandler, UnsafeDestinationError, ensure_public_peer
from job_agent.models import RawJob, SourceResult
from job_agent.pipeline import JobSearchPipeline
from job_agent.sources.base import JobSource, SourceFetchError, http_get_text
from job_agent.web.server import WebAppContext, create_server

# Perfil fictício: os testes não dependem do data/profile.json (dados pessoais, fora do Git)
PROFILE_PATH = Path(__file__).resolve().parent / "fixtures" / "profile.json"

TOKEN = "t" * 40


def _gemini_payload(obj: object) -> dict:
    return {"candidates": [{"content": {"parts": [{"text": json.dumps(obj)}]}}]}


class _ServerMixin:
    def _start(self, host: str, **ctx_kwargs) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        tmp = Path(self.tmp_dir.name)
        self.db = JobDatabase(tmp / "data" / "jobs.db")
        self.db.init_db()
        self.profile_path = tmp / "data" / "profile.json"
        save_profile(self.profile_path, load_profile(PROFILE_PATH))
        self.env_path = tmp / ".env"
        self.ctx = WebAppContext(
            db=self.db, profile_path=self.profile_path, env_path=self.env_path, **ctx_kwargs
        )
        self.server = create_server(host, 0, self.ctx)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def _stop(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)
        self.tmp_dir.cleanup()

    def _http(self, method: str, path: str, headers: dict[str, str], body: bytes | None = None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            conn.putrequest(method, path, skip_host=True)
            for k, v in headers.items():
                conn.putheader(k, v)
            if body is not None:
                conn.putheader("Content-Length", str(len(body)))
            conn.endheaders()
            if body is not None:
                conn.send(body)
            resp = conn.getresponse()
            return resp.status, {k.lower(): v for k, v in resp.getheaders()}, resp.read().decode()
        finally:
            conn.close()


class TestRemoteModeAuth(_ServerMixin, unittest.TestCase):
    """Achado 1: modo remoto sem autenticação e com anti-DNS-rebinding desligado."""

    def setUp(self) -> None:
        self._start("0.0.0.0", access_token=TOKEN, allowed_hosts=["meu-pc.lan"])

    def tearDown(self) -> None:
        self._stop()

    def _h(self, host: str, **extra: str) -> dict[str, str]:
        return {"Host": f"{host}:{self.port}", **extra}

    def test_wildcard_bind_without_token_is_refused(self) -> None:
        with self.assertRaises(ValueError):
            create_server("0.0.0.0", 0, WebAppContext(db=self.db))

    def test_short_token_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            WebAppContext(db=self.db, access_token="curto")

    def test_dns_rebinding_hostname_blocked_even_in_remote_mode(self) -> None:
        headers = self._h(
            "evil.example",
            **{"Origin": f"http://evil.example:{self.port}", "X-Karreira-Token": TOKEN},
        )
        code, _, _ = self._http("GET", "/api/profile", headers)
        self.assertEqual(code, 403)

    def test_requests_without_token_get_401(self) -> None:
        for host in ("127.0.0.1", "192.168.0.10", "meu-pc.lan"):
            code, _, _ = self._http("GET", "/api/profile", self._h(host))
            self.assertEqual(code, 401, host)
        code, headers, raw = self._http("GET", "/", self._h("192.168.0.10"))
        self.assertEqual(code, 401)
        self.assertIn("text/html", headers["content-type"])
        self.assertNotIn("<script", raw)

        body = json.dumps({"github_token": "ghp_abcdefghijkl"}).encode()
        code, _, _ = self._http(
            "PUT",
            "/api/settings",
            self._h("127.0.0.1", **{"Content-Type": "application/json", "X-Karreira-Request": "1"}),
            body,
        )
        self.assertEqual(code, 401)
        self.assertFalse(self.env_path.exists())

    def test_wrong_token_rejected(self) -> None:
        code, _, _ = self._http(
            "GET", "/api/profile", self._h("127.0.0.1", **{"X-Karreira-Token": "x" * 40})
        )
        self.assertEqual(code, 401)
        code, headers, _ = self._http("GET", "/?token=" + "x" * 40, self._h("127.0.0.1"))
        self.assertEqual(code, 401)
        self.assertNotIn("set-cookie", headers)

    def test_token_login_sets_hardened_cookie_and_cookie_authenticates(self) -> None:
        code, headers, _ = self._http("GET", f"/?token={TOKEN}", self._h("192.168.0.10"))
        self.assertEqual(code, 303)
        self.assertEqual(headers["location"], "/")
        cookie = headers["set-cookie"]
        self.assertIn("HttpOnly", cookie)
        self.assertIn("SameSite=Strict", cookie)
        cookie_pair = cookie.split(";", 1)[0]

        code, _, raw = self._http(
            "GET", "/api/profile", self._h("192.168.0.10", Cookie=cookie_pair)
        )
        self.assertEqual(code, 200)
        self.assertIn("profile", json.loads(raw))

        body = json.dumps({"github_token": "ghp_abcdefghijkl"}).encode()
        code, _, _ = self._http(
            "PUT",
            "/api/settings",
            self._h(
                "meu-pc.lan",
                Cookie=cookie_pair,
                **{"Content-Type": "application/json", "X-Karreira-Request": "1"},
            ),
            body,
        )
        self.assertEqual(code, 200)

    def test_redirect_after_login_is_never_open_redirect(self) -> None:
        code, headers, _ = self._http("GET", f"//evil.example/?token={TOKEN}", self._h("127.0.0.1"))
        self.assertIn(code, (303, 401, 404))
        self.assertNotIn("evil", headers.get("location", ""))


class TestLocalServerRobustness(_ServerMixin, unittest.TestCase):
    def setUp(self) -> None:
        self._start("127.0.0.1")

    def tearDown(self) -> None:
        self._stop()

    def test_local_mode_still_works_without_token(self) -> None:
        code, _, _ = self._http("GET", "/api/health", {"Host": f"127.0.0.1:{self.port}"})
        self.assertEqual(code, 200)

    def test_unexpected_exception_returns_generic_500(self) -> None:
        with patch.object(self.db, "get_stats", side_effect=RuntimeError("segredo interno /home/x")), \
                patch("sys.stderr", new_callable=io.StringIO):
            code, _, raw = self._http("GET", "/api/jobs", {"Host": f"127.0.0.1:{self.port}"})
        self.assertEqual(code, 500)
        self.assertNotIn("segredo interno", raw)

    def test_profile_not_found_does_not_leak_path(self) -> None:
        self.profile_path.unlink()
        code, _, raw = self._http("GET", "/api/profile", {"Host": f"127.0.0.1:{self.port}"})
        self.assertEqual(code, 404)
        self.assertNotIn(str(self.profile_path.parent), raw)

    def test_rejects_secrets_with_spaces_or_unicode(self) -> None:
        for bad in ("abc def ghijk", "AIzaValid JOB_AGENT_HOST=0.0.0.0", "AIzaValid\x85X=1", "curto"):
            for field in ("gemini_api_key", "github_token"):
                code, _, _ = self._http(
                    "PUT",
                    "/api/settings",
                    {
                        "Host": f"127.0.0.1:{self.port}",
                        "Content-Type": "application/json",
                        "X-Karreira-Request": "1",
                    },
                    json.dumps({field: bad}).encode(),
                )
                self.assertEqual(code, 400, f"{field}={bad!r}")
        self.assertFalse(self.env_path.exists())


class TestEnvInjection(unittest.TestCase):
    """Achado 2: injeção de chaves via separadores Unicode aceitos por str.splitlines()."""

    def setUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.env_path = Path(self.tmp_dir.name) / ".env"

    def tearDown(self) -> None:
        self.tmp_dir.cleanup()

    def test_unicode_line_separators_rejected_on_write(self) -> None:
        for sep in (" ", " ", "\x85", "\x0b", "\x0c", "\x1c", "\x1e", "​"):
            with self.assertRaises(ValueError, msg=repr(sep)):
                save_env_updates(self.env_path, {"GITHUB_TOKEN": f"abc{sep}JOB_AGENT_HOST=0.0.0.0"})

    def test_reader_splits_only_on_newline(self) -> None:
        self.env_path.write_text("GITHUB_TOKEN=abc GEMINI_MODEL=evil\nX=1\r\n", encoding="utf-8")
        values = parse_env_file(self.env_path)
        self.assertNotIn("GEMINI_MODEL", values)
        self.assertEqual(values["X"], "1")

    def test_invalid_model_in_env_falls_back_to_default(self) -> None:
        self.env_path.write_text("GEMINI_MODEL=../../evil?x=1\n", encoding="utf-8")
        self.assertEqual(load_settings(self.env_path).gemini_model, "gemini-3.5-flash-lite")

    def test_quoted_values_round_trip_and_atomic_private_write(self) -> None:
        save_env_updates(self.env_path, {"GITHUB_TOKEN": 'ab"c#d\\e'})
        self.assertEqual(parse_env_file(self.env_path)["GITHUB_TOKEN"], 'ab"c#d\\e')
        self.assertEqual(stat.S_IMODE(os.stat(self.env_path).st_mode), 0o600)
        leftovers = [p for p in self.env_path.parent.iterdir() if p.name.endswith(".tmp")]
        self.assertEqual(leftovers, [])

    def test_write_replaces_symlink_instead_of_following_it(self) -> None:
        target = Path(self.tmp_dir.name) / "alvo.txt"
        target.write_text("original", encoding="utf-8")
        self.env_path.symlink_to(target)
        save_env_updates(self.env_path, {"GEMINI_MODEL": "gemini-3.5-flash"})
        self.assertFalse(self.env_path.is_symlink())
        self.assertEqual(target.read_text(encoding="utf-8"), "original")


class TestGeminiResponseHardening(unittest.TestCase):
    """Achado 3: resposta malformada do modelo derrubava a busca."""

    def _client_returning(self, obj: object) -> GeminiClient:
        client = GeminiClient("AIzaFakeKey123456")
        client._generate_content_with_fallback = lambda body: _gemini_payload(obj)  # type: ignore[method-assign]
        return client

    def test_non_numeric_score_raises_gemini_error(self) -> None:
        client = self._client_returning(
            {"match_score": "alto", "summary": "", "strengths": [], "gaps": [], "cv_tips": [], "pitch": ""}
        )
        with self.assertRaises(GeminiAPIError):
            client.evaluate_job({"description": "x"}, {})

    def test_non_json_text_raises_gemini_error(self) -> None:
        client = GeminiClient("AIzaFakeKey123456")
        client._generate_content_with_fallback = lambda body: {  # type: ignore[method-assign]
            "candidates": [{"content": {"parts": [{"text": "não sou JSON"}]}}]
        }
        with self.assertRaises(GeminiAPIError):
            client.evaluate_job({"description": "x"}, {})

    def test_score_coercion_and_output_limits(self) -> None:
        client = self._client_returning(
            {
                "match_score": "85%",
                "summary": "a\x00b" + "x" * 5000,
                "strengths": ["s"] * 50,
                "gaps": "não é lista",
                "cv_tips": [{"obj": 1}, "dica"],
                "pitch": None,
            }
        )
        analysis = client.evaluate_job({"description": "x"}, {})
        self.assertEqual(analysis.match_score, 85)
        self.assertLessEqual(len(analysis.summary), 1500)
        self.assertNotIn("\x00", analysis.summary)
        self.assertEqual(len(analysis.strengths), 6)
        self.assertEqual(analysis.gaps, [])
        self.assertEqual(analysis.cv_tips, ["dica"])
        self.assertEqual(analysis.pitch, "")

    def test_system_prompt_has_no_hardcoded_personal_history(self) -> None:
        captured: dict = {}

        def fake(body: dict) -> dict:
            captured["body"] = body
            return _gemini_payload(
                {"match_score": 50, "summary": "", "strengths": [], "gaps": [], "cv_tips": [], "pitch": ""}
            )

        client = GeminiClient("AIzaFakeKey123456")
        client._generate_content_with_fallback = fake  # type: ignore[method-assign]
        profile = load_profile(PROFILE_PATH)
        client.evaluate_job({"description": "x"}, profile)
        sys_text = captured["body"]["systemInstruction"]["parts"][0]["text"]
        user_text = captured["body"]["contents"][0]["parts"][0]["text"]
        # O histórico deve chegar ao modelo só pelo perfil (mensagem), nunca fixo no system prompt
        for exp in profile["experience"]:
            self.assertNotIn(exp["company"], sys_text)
            self.assertIn(exp["company"], user_text)
        self.assertNotIn("passagem", sys_text.lower())

    def test_api_key_is_unredirected_header(self) -> None:
        captured: dict = {}

        class _Resp(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return None

        def fake_urlopen(req, timeout=25):
            captured["req"] = req
            return _Resp(b'{"models": []}')

        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            GeminiClient("AIzaFakeKey123456").list_models()
        req = captured["req"]
        self.assertIn("X-goog-api-key", req.unredirected_hdrs)
        self.assertNotIn("X-goog-api-key", req.headers)


class _CrashSource(JobSource):
    name = "crash"

    def fetch(self, queries, profile, settings) -> SourceResult:
        return SourceResult(source="crash", jobs=[RawJob(source="crash", title="Dev Node", company="X")])


class TestPipelineFailureIsRecorded(unittest.TestCase):
    def test_unexpected_error_marks_run_failed_instead_of_running(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = JobDatabase(Path(tmp) / "jobs.db")
            db.init_db()
            pipeline = JobSearchPipeline(
                db=db,
                settings=load_settings(Path(tmp) / ".env"),
                profile=load_profile(PROFILE_PATH),
                sources={"crash": _CrashSource()},
            )
            with patch("job_agent.pipeline.evaluate_filters", side_effect=RuntimeError("boom")):
                with self.assertRaises(RuntimeError):
                    pipeline.run(selected_sources=["crash"], use_ai=False)
            last = db.list_search_runs(limit=1)[0]
            self.assertEqual(last["status"], "failed")
            self.assertTrue(any("boom" in e for e in last["errors"]))


class TestOutboundHttpHardening(unittest.TestCase):
    """Achados 4 e 6: credenciais em redirect e SSRF via DNS."""

    def test_redirect_to_other_host_strips_credentials(self) -> None:
        handler = SafeRedirectHandler()
        req = urllib.request.Request(
            "https://api.github.com/repos/x/y/issues",
            headers={"Authorization": "Bearer ghp_secret", "Cookie": "a=b", "Accept": "json"},
        )
        new_req = handler.redirect_request(
            req, io.BytesIO(b""), 302, "Found", {}, "https://outro-host.example/issues"
        )
        lowered = {k.lower() for k in new_req.headers}
        self.assertNotIn("authorization", lowered)
        self.assertNotIn("cookie", lowered)
        self.assertIn("accept", lowered)

    def test_redirect_same_host_keeps_headers(self) -> None:
        handler = SafeRedirectHandler()
        req = urllib.request.Request(
            "https://api.github.com/a", headers={"Authorization": "Bearer ghp_secret"}
        )
        new_req = handler.redirect_request(
            req, io.BytesIO(b""), 301, "Moved", {}, "https://api.github.com/b"
        )
        self.assertIn("Authorization", new_req.headers)

    def test_url_with_embedded_credentials_and_ipv4_mapped_blocked(self) -> None:
        from job_agent.sources.base import validate_external_http_url

        for bad in (
            "https://user:pass@example.com/",
            "http://[::ffff:127.0.0.1]/",
            "http://100.64.0.1/",
            "http://servico.internal/",
        ):
            with self.assertRaises(ValueError, msg=bad):
                validate_external_http_url(bad)

    def test_peer_ip_check(self) -> None:
        class _Sock:
            def __init__(self, ip: str) -> None:
                self.ip = ip

            def getpeername(self):
                return (self.ip, 443)

        for private in ("127.0.0.1", "10.1.2.3", "169.254.169.254", "::1", "::ffff:192.168.0.1"):
            with self.assertRaises(UnsafeDestinationError, msg=private):
                ensure_public_peer(_Sock(private))
        ensure_public_peer(_Sock("8.8.8.8"))

    def test_hostname_resolving_to_loopback_is_blocked_at_connect(self) -> None:
        hits: list[str] = []

        class _Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):  # noqa: N802
                hits.append(self.path)
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b"segredo-interno")

            def log_message(self, *args):
                return

        srv = http.server.HTTPServer(("127.0.0.1", 0), _Handler)
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            # "2130706433" é 127.0.0.1 em notação decimal: não é IP literal para o ipaddress,
            # mas o resolvedor do sistema o converte para loopback.
            with patch("urllib.request.getproxies", return_value={}):
                with self.assertRaises(SourceFetchError):
                    http_get_text(f"http://2130706433:{port}/admin")
            self.assertEqual(hits, [])
        finally:
            srv.shutdown()
            srv.server_close()


class TestPrivacyAndExport(unittest.TestCase):
    def test_source_code_has_no_personal_data_from_local_profile(self) -> None:
        """Se existir um data/profile.json real, nenhum nome/empresa dele pode estar no código versionado."""
        from job_agent.config import PROFILE_PATH as REAL_PROFILE_PATH

        if not REAL_PROFILE_PATH.exists():
            self.skipTest("Sem data/profile.json local para comparar.")
        real = load_profile(REAL_PROFILE_PATH)
        needles = {str(real.get("name") or "").strip().lower()}
        needles |= {part.lower() for part in str(real.get("name") or "").split() if len(part) >= 5}
        needles |= {
            str(exp.get("company") or "").strip().lower()
            for exp in real.get("experience") or []
            if isinstance(exp, dict)
        }
        # Valores do perfil fictício (modelo copiado no início rápido) não são dados pessoais
        fixture = load_profile(PROFILE_PATH)
        fixture_values = {str(fixture.get("name") or "").strip().lower()}
        fixture_values |= {part.lower() for part in str(fixture.get("name") or "").split()}
        fixture_values |= {str(e.get("company") or "").strip().lower() for e in fixture["experience"]}
        needles = {n for n in needles if len(n) >= 4 and n not in fixture_values}
        if not needles:
            self.skipTest("data/profile.json ainda é o modelo fictício.")
        root = Path(__file__).resolve().parent.parent
        files = [*root.glob("job_agent/**/*.py"), *root.glob("tests/**/*.py"), *root.glob("tests/**/*.json")]
        files += [*root.glob("frontend/src/**/*.ts*"), root / "README.md"]

        def _text(path: Path) -> str:
            text = path.read_text(encoding="utf-8", errors="ignore").lower()
            if path.name == "README.md":
                # Crédito de autoria no rodapé é intencional (como no LICENSE); o resto continua vigiado.
                text = "\n".join(line for line in text.splitlines() if "feito por" not in line)
            return text

        leaks = [
            f"{path.relative_to(root)}: {needle}"
            for path in files
            if path.is_file()
            for needle in needles
            if needle in _text(path)
        ]
        self.assertEqual(leaks, [], "Dados pessoais do perfil encontrados no código")

    def test_load_profile_tightens_permissions(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "profile.json"
            path.write_text(json.dumps({"name": "A", "target_role": "B"}), encoding="utf-8")
            os.chmod(path, 0o644)
            load_profile(path)
            self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o600)

    def test_free_form_profile_fields_are_bounded(self) -> None:
        deep: object = "x"
        for _ in range(10):
            deep = {"k": [deep]}
        cleaned = sanitize_profile(
            {
                "name": "A",
                "target_role": "B",
                "education": [{"curso": "y" * 5000, "nivel": deep}] * 50,
                "contact": {"email\x00": "a@b.c\x00", "vazio": ""},
            }
        )
        self.assertLessEqual(len(cleaned["education"]), 20)
        self.assertLessEqual(len(cleaned["education"][0]["curso"]), 500)
        self.assertLess(len(json.dumps(cleaned)), 200_000)
        self.assertEqual(cleaned["contact"], {"email": "a@b.c"})

    def test_markdown_export_escapes_untrusted_content(self) -> None:
        md = export_markdown(
            [
                {
                    "match_score": 90,
                    "title": "<img src=x onerror=alert(1)>",
                    "company": "[Clique](javascript:alert(1))",
                    "url": "javascript:alert(1)",
                    "notes": "linha\n## Cabeçalho injetado",
                    "tags": ["Node.js"],
                }
            ],
            {"total": 1},
        )
        # Só pode aparecer na forma escapada (\<img, \]\(), que o Markdown exibe como texto literal
        self.assertNotRegex(md, r"(?<!\\)<img")
        self.assertNotRegex(md, r"(?<!\\)\]\(javascript")
        self.assertIn("\\<img", md)
        self.assertNotIn("**Link:**", md)
        self.assertNotIn("\n## Cabeçalho", md)

    def test_csv_formula_after_leading_newline_neutralized(self) -> None:
        csv_text = export_csv([{"id": 1, "title": "\n=HYPERLINK(\"https://evil\")"}])
        self.assertIn("'\n=HYPERLINK", csv_text)


class TestAuditHardeningRemediation(_ServerMixin, unittest.TestCase):
    """Testes de regressão para M-01..M-03, B-01..B-05 e defesas extras."""

    def setUp(self) -> None:
        self._start("127.0.0.1")

    def tearDown(self) -> None:
        self._stop()

    def test_catho_detail_fetch_allows_only_catho_domain_and_blocks_protocol_relative(self) -> None:
        from job_agent.sources.catho import CathoJobSource, parse_catho_html

        html = """
        <article>
          <h2 class="title_offer"><a href="https://evil.example/steal/111">Vaga Externa</a></h2>
          <p class="mb-2"><span>Evil Corp</span></p>
        </article>
        <article>
          <h2 class="title_offer"><a href="//evil.example/proto">Protocol Relative</a></h2>
          <p class="mb-2"><span>Proto Corp</span></p>
        </article>
        <article>
          <h2 class="title_offer"><a href="/vagas/dev-node/222">Dev Node</a></h2>
          <p class="mb-2"><span>Catho Corp</span></p>
        </article>
        """
        parsed = parse_catho_html(html)
        self.assertEqual([j.title for j in parsed], ["Vaga Externa", "Dev Node"])

        called: list[str] = []

        def fake_get(url: str, *a, **k) -> str:
            called.append(url)
            if "work_model=" in url:
                return html
            return ""

        with patch("job_agent.sources.catho.http_get_text", side_effect=fake_get):
            CathoJobSource(delay_seconds=0, max_details=5).fetch(
                ["Node.js"], load_profile(PROFILE_PATH), load_settings(self.env_path)
            )
        self.assertFalse(any("evil.example" in u for u in called), called)
        self.assertIn("https://www.catho.com.br/vagas/dev-node/222", called)

    def test_db_and_manual_job_block_local_and_private_urls_and_escape_like(self) -> None:
        for bad_url in (
            "http://127.0.0.1:8765/api/settings",
            "http://localhost/admin",
            "https://user:pass@example.com/vaga",
            "http://169.254.169.254/latest",
        ):
            job_id, _ = self.db.upsert_job(
                {"source": "manual", "title": "Vaga", "company": "X", "url": bad_url}
            )
            self.assertEqual(self.db.get_job(job_id)["url"], "", bad_url)

            code, _, _ = self._http(
                "POST",
                "/api/manual-job",
                {
                    "Host": f"127.0.0.1:{self.port}",
                    "Content-Type": "application/json",
                    "X-Karreira-Request": "1",
                },
                json.dumps(
                    {
                        "title": "Dev",
                        "company": "Empresa",
                        "url": bad_url,
                        "description": "Node.js",
                        "run_ai": False,
                    }
                ).encode(),
            )
            self.assertEqual(code, 400, bad_url)

        self.db.upsert_job(
            {"source": "gupy", "title": "Vaga 100% Remoto", "company": "A", "url": "https://a.gupy.io/1"}
        )
        self.db.upsert_job(
            {"source": "gupy", "title": "Vaga 1000 dias", "company": "B", "url": "https://a.gupy.io/2"}
        )
        hits = self.db.list_jobs(query="100%")
        self.assertEqual([h["title"] for h in hits], ["Vaga 100% Remoto"])

    def test_grounding_requires_chunks_and_blocks_ungrounded_phishing_urls(self) -> None:
        def make_payload(items: list[dict], chunks: list[dict]) -> dict:
            md_json = f"```json\n{json.dumps(items)}\n```"
            return {
                "candidates": [
                    {
                        "content": {"parts": [{"text": md_json}]},
                        "groundingMetadata": {"groundingChunks": chunks},
                    }
                ]
            }

        client = GeminiClient("AIzaFakeKey123456")
        # Sem groundingChunks, nenhuma vaga é aceita
        client._generate_content_with_fallback = lambda body: make_payload(  # type: ignore[method-assign]
            [{"title": "Dev", "company": "X", "url": "https://evil.example/phish"}],
            [],
        )
        self.assertEqual(client.search_jobs_with_grounding(["Node.js"], load_profile(PROFILE_PATH)), [])

        # Com chunk de glassdoor.com.br, URL de outro domínio (phishing) é descartada/substituída
        client._generate_content_with_fallback = lambda body: make_payload(  # type: ignore[method-assign]
            [
                {"title": "Dev 1", "company": "X", "url": "https://evil.example/phish"},
                {"title": "Dev 2", "company": "Y", "url": "https://evil.example/phish2"},
            ],
            [{"web": {"uri": "https://www.glassdoor.com.br/Vaga/dev-123.htm", "title": "Glassdoor"}}],
        )
        jobs = client.search_jobs_with_grounding(["Node.js"], load_profile(PROFILE_PATH))
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0].url, "https://www.glassdoor.com.br/Vaga/dev-123.htm")

    def test_index_html_has_no_inline_script_and_serves_theme_init(self) -> None:
        import re

        code, _, html = self._http("GET", "/", {"Host": f"127.0.0.1:{self.port}"})
        self.assertEqual(code, 200)
        for attrs, body in re.findall(r"<script\b([^>]*)>([\s\S]*?)</script>", html, re.IGNORECASE):
            if body.strip():
                self.fail(f"Script inline encontrado em index.html (viola script-src 'self'): {attrs}")
        self.assertIn("/static/theme-init.js", html)

        js_code, js_headers, js_body = self._http(
            "GET", "/static/theme-init.js", {"Host": f"127.0.0.1:{self.port}"}
        )
        self.assertEqual(js_code, 200)
        self.assertIn("javascript", js_headers.get("content-type", ""))
        self.assertIn("karreira_theme", js_body)

    def test_panel_loads_fonts_locally_without_external_hosts(self) -> None:
        import re
        import urllib.request

        host = {"Host": f"127.0.0.1:{self.port}"}
        code, headers, html = self._http("GET", "/", host)
        self.assertEqual(code, 200)
        self.assertNotIn("http", headers.get("content-security-policy", "http"))
        self.assertNotRegex(html, r"""(?:src|href)=["'](?:https?:)?//""")

        css_path = re.search(r'href="(/static/assets/[^"]+\.css)"', html).group(1)
        _, _, css = self._http("GET", css_path, host)
        fonts = re.findall(r"url\([\"']?([^)\"']+\.woff2)", css)
        self.assertEqual(len(fonts), 4)
        for path in fonts:
            self.assertTrue(path.startswith("/static/fonts/"), path)
            with urllib.request.urlopen(f"http://127.0.0.1:{self.port}{path}", timeout=5) as res:
                self.assertEqual(res.headers.get("Content-Type"), "font/woff2")
                self.assertEqual(res.read(4), b"wOF2")

    def test_search_deduplicates_and_rejects_unknown_sources(self) -> None:
        calls = {"n": 0}

        class _CountingSource(JobSource):
            name = "gupy"

            def fetch(self, queries, profile, settings):
                calls["n"] += 1
                return SourceResult(source="gupy", jobs=[])

        pipeline = JobSearchPipeline(
            db=self.db,
            settings=load_settings(self.env_path),
            profile=load_profile(PROFILE_PATH),
            sources={"gupy": _CountingSource()},
        )
        summary = pipeline.run(selected_sources=["gupy", "gupy", "gupy"], use_ai=False)
        self.assertEqual(calls["n"], 1)
        self.assertEqual(summary["sources"], ["gupy"])
        with self.assertRaises(ValueError):
            pipeline.run(selected_sources=["desconhecida"], use_ai=False)

        code_bad, _, _ = self._http(
            "POST",
            "/api/search",
            {
                "Host": f"127.0.0.1:{self.port}",
                "Content-Type": "application/json",
                "X-Karreira-Request": "1",
            },
            json.dumps({"sources": ["fonte_inexistente"]}).encode(),
        )
        self.assertEqual(code_bad, 400)

        code_src, _, _ = self._http(
            "GET", "/api/jobs?source=fonte_inexistente", {"Host": f"127.0.0.1:{self.port}"}
        )
        self.assertEqual(code_src, 400)

    def test_origin_port_mismatch_and_get_cross_site_blocked(self) -> None:
        code_bad_port, _, _ = self._http(
            "POST",
            "/api/jobs/prune",
            {
                "Host": f"127.0.0.1:{self.port}",
                "Origin": "http://127.0.0.1:3000",
                "Content-Type": "application/json",
                "X-Karreira-Request": "1",
            },
            b"{}",
        )
        self.assertEqual(code_bad_port, 403)

        code_ok_port, _, _ = self._http(
            "POST",
            "/api/jobs/prune",
            {
                "Host": f"127.0.0.1:{self.port}",
                "Origin": f"http://127.0.0.1:{self.port}",
                "Content-Type": "application/json",
                "X-Karreira-Request": "1",
            },
            b"{}",
        )
        self.assertEqual(code_ok_port, 200)

        for path in ("/api/profile", "/api/export?format=csv"):
            code_xs, _, _ = self._http(
                "GET",
                path,
                {"Host": f"127.0.0.1:{self.port}", "Sec-Fetch-Site": "cross-site"},
            )
            self.assertEqual(code_xs, 403, path)

    def test_gemini_client_uses_safe_opener_in_production_and_redacts_secrets(self) -> None:
        from job_agent.config import redact_secrets
        from job_agent.gemini_client import _open_gemini_request

        req = urllib.request.Request("https://generativelanguage.googleapis.com/v1beta/models")
        with patch("job_agent.gemini_client.build_safe_opener") as mock_opener:
            _open_gemini_request(req, timeout=5)
            mock_opener.return_value.open.assert_called_once()

        self.assertEqual(
            redact_secrets("Erro com AIzaSecretKey123456 no log", "AIzaSecretKey123456"),
            "Erro com [REDACTED] no log",
        )

    def test_html_parsers_resist_redos_on_unclosed_tags(self) -> None:
        import time as _time
        from job_agent.sources.catho import parse_catho_html
        from job_agent.sources.geekhunter import parse_geekhunter_html
        from job_agent.sources.jobs99 import parse_99jobs_html

        for parser, tag in (
            (parse_catho_html, "<article><h2 class='title_offer'>"),
            (parse_geekhunter_html, "<li id='job-x'><h3>"),
            (parse_99jobs_html, "<a class='opportunity-card' href='/x'><h1>"),
        ):
            evil_html = tag * 4000
            t0 = _time.monotonic()
            self.assertEqual(parser(evil_html), [])
            self.assertLess(_time.monotonic() - t0, 0.5)

    def test_cli_export_writes_atomically_with_0600_replacing_symlink(self) -> None:
        from job_agent import cli

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            db_path = tmp_path / "jobs.db"
            db = JobDatabase(db_path)
            db.init_db()
            db.upsert_job({"source": "manual", "title": "Dev", "company": "X", "url": "https://a.io/1"})

            victim = tmp_path / "victim.txt"
            victim.write_text("original", encoding="utf-8")
            out_link = tmp_path / "report.md"
            out_link.symlink_to(victim)

            with patch.object(cli, "DB_PATH", db_path):
                rc = cli.main(["export", "-o", str(out_link)])
            self.assertEqual(rc, 0)
            self.assertFalse(out_link.is_symlink())
            self.assertEqual(victim.read_text(encoding="utf-8"), "original")
            self.assertEqual(stat.S_IMODE(os.stat(out_link).st_mode), 0o600)


class TestRemoteAuthRateLimit(_ServerMixin, unittest.TestCase):
    def setUp(self) -> None:
        self._start("0.0.0.0", access_token=TOKEN)

    def tearDown(self) -> None:
        self._stop()

    def test_rate_limits_consecutive_invalid_tokens(self) -> None:
        for _ in range(15):
            code, _, _ = self._http(
                "GET",
                "/api/profile",
                {"Host": f"127.0.0.1:{self.port}", "X-Karreira-Token": "wrong_" + "x" * 34},
            )
            self.assertEqual(code, 401)
        code_limited, headers, _ = self._http(
            "GET",
            "/api/profile",
            {"Host": f"127.0.0.1:{self.port}", "X-Karreira-Token": TOKEN},
        )
        self.assertEqual(code_limited, 429)
        self.assertIn("retry-after", headers)



class TestParserAndNetworkHardeningWave2(_ServerMixin, unittest.TestCase):
    """Testes de regressão da auditoria de endpoints e parsers (ReDoS, CMap/DOCX/PDF, SSRF pré-connect, HTTP)."""

    def setUp(self) -> None:
        self._start("127.0.0.1")

    def tearDown(self) -> None:
        self._stop()

    def test_gupy_parser_resists_redos_on_repeated_unclosed_script_tags(self) -> None:
        import time as _time
        from job_agent.sources.gupy import extract_gupy_next_data_jobs

        evil_html = "<script " * 15000
        t0 = _time.monotonic()
        with self.assertRaises(SourceFetchError):
            extract_gupy_next_data_jobs(evil_html)
        self.assertLess(_time.monotonic() - t0, 0.3)

    def test_resume_parsers_resist_cmap_amplification_docx_recursion_and_huge_pdf_ints(self) -> None:
        import zipfile
        from job_agent.resume_import import (
            MAX_CMAP_ENTRIES,
            MAX_OBJSTM_TOTAL_BYTES,
            ResumeImportError,
            _parse_cmap,
            _read_objstm_blobs,
            extract_docx_text,
            extract_pdf_text,
        )

        # CMap: hex gigante em d_hex ignorado (sem amplificação de memória)
        huge_d = b"beginbfrange\n<0000> <0fff> <" + b"0041" * 2500 + b">\nendbfrange"
        self.assertEqual(_parse_cmap(huge_d), {})

        # CMap: muitas faixas respeitam o teto global MAX_CMAP_ENTRIES
        many_ranges = b"beginbfrange\n" + b"".join(
            f"<{i * 4096:04x}> <{(i + 1) * 4096 - 1:04x}> <0041>\n".encode("ascii")
            for i in range(10)
        ) + b"endbfrange"
        parsed_cmap = _parse_cmap(many_ranges)
        self.assertLessEqual(len(parsed_cmap), MAX_CMAP_ENTRIES)

        # DOCX com 1500 tags aninhadas retorna ResumeImportError(415) em vez de RecursionError
        buf = io.BytesIO()
        deep_xml = b'<?xml version="1.0"?>' + (b"<a>" * 1500) + b"oi" + (b"</a>" * 1500)
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("word/document.xml", deep_xml)
        with self.assertRaises(ResumeImportError) as ctx_err:
            extract_docx_text(buf.getvalue())
        self.assertEqual(ctx_err.exception.status, 415)

        # PDF com número de objeto > 4300 dígitos não dispara ValueError
        pdf_huge_int = (
            b"%PDF-1.4\n"
            + b"9" * 5000
            + b" 0 obj\n<< >>\nendobj\n1 0 obj\n<< >>\nstream\nBT (Hi) Tj ET\nendstream\nendobj\n"
        )
        self.assertEqual(extract_pdf_text(pdf_huge_int).strip(), "Hi")

        # ObjStm com offsets não monotônicos não multiplica o stream em memória
        header_nums = " ".join(f"{i} {0 if i % 2 == 0 else 100000}" for i in range(200)).encode("ascii") + b" "
        body = b"A" * 100001
        blobs = _read_objstm_blobs(
            f"<< /N 200 /First {len(header_nums)} >>".encode("ascii"),
            header_nums + body,
        )
        self.assertLessEqual(sum(len(b) for b in blobs), MAX_OBJSTM_TOTAL_BYTES + 4096)

    def test_non_canonical_ipv4_literals_blocked_across_url_db_api_and_markdown(self) -> None:
        from job_agent.http_security import validate_external_http_url

        for bad_url in (
            "http://127.1/",
            "http://2130706433/",
            "http://0x7f000001/",
            "http://0177.0.0.1/",
            "http://0/",
            "http://10.1/",
            "http://169.254.43518/",
        ):
            with self.assertRaises(UnsafeDestinationError, msg=bad_url):
                validate_external_http_url(bad_url)

            job_id, _ = self.db.upsert_job(
                {"source": "manual", "title": "Vaga", "company": "X", "url": bad_url}
            )
            self.assertEqual(self.db.get_job(job_id)["url"], "", bad_url)

            code, _, _ = self._http(
                "POST",
                "/api/manual-job",
                {
                    "Host": f"127.0.0.1:{self.port}",
                    "Content-Type": "application/json",
                    "X-Karreira-Request": "1",
                },
                json.dumps(
                    {
                        "title": "Dev",
                        "company": "Empresa",
                        "url": bad_url,
                        "description": "Python",
                        "run_ai": False,
                    }
                ).encode(),
            )
            self.assertEqual(code, 400, bad_url)

            md = export_markdown([{"match_score": 80, "title": "Dev", "company": "X", "url": bad_url}], {"total": 1})
            self.assertNotIn("**Link:**", md, bad_url)

    def test_ssrf_dns_blocked_before_tcp_connect_and_unrelated_proxy_does_not_bypass(self) -> None:
        import socket as _socket
        from job_agent.http_security import GuardedHTTPConnection, GuardedHTTPSConnection

        fake_infos = [(_socket.AF_INET, _socket.SOCK_STREAM, 6, "", ("127.0.0.1", 80))]
        with (
            patch("urllib.request.getproxies", return_value={}),
            patch("socket.getaddrinfo", return_value=fake_infos),
            patch("socket.create_connection") as mock_create,
        ):
            conn = GuardedHTTPConnection("dns-rebind.example", 80, timeout=2)
            with self.assertRaises(UnsafeDestinationError):
                conn.connect()
            mock_create.assert_not_called()

        # Um http_proxy configurado NÃO pode desativar a checagem de uma conexão HTTPS direta
        fake_https_infos = [(_socket.AF_INET, _socket.SOCK_STREAM, 6, "", ("169.254.169.254", 443))]
        with (
            patch("urllib.request.getproxies", return_value={"http": "http://10.0.0.2:3128"}),
            patch("socket.getaddrinfo", return_value=fake_https_infos),
            patch("socket.create_connection") as mock_create_https,
        ):
            conn_https = GuardedHTTPSConnection("metadata-rebind.example", 443, timeout=2)
            with self.assertRaises(UnsafeDestinationError):
                conn_https.connect()
            mock_create_https.assert_not_called()

    def test_server_export_invalid_status_400_oversized_put_patch_413_and_redacted_stderr(self) -> None:
        code_exp, _, _ = self._http(
            "GET",
            "/api/export?status=invalido",
            {"Host": f"127.0.0.1:{self.port}"},
        )
        self.assertEqual(code_exp, 400)

        # PUT/PATCH acima de MAX_BODY_BYTES retornam 413 (não 400)
        oversized_headers = {
            "Host": f"127.0.0.1:{self.port}",
            "Content-Type": "application/json",
            "X-Karreira-Request": "1",
            "Content-Length": str(2 * 1024 * 1024),
        }
        for method, path in (("PUT", "/api/settings"), ("PATCH", "/api/jobs/1")):
            conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
            try:
                conn.putrequest(method, path, skip_host=True)
                for k, v in oversized_headers.items():
                    conn.putheader(k, v)
                conn.endheaders()
                conn.send(b"{" + b" " * (2 * 1024 * 1024 - 2) + b"}")
                resp = conn.getresponse()
                resp.read()
                self.assertEqual(resp.status, 413, f"{method} {path}")
            finally:
                conn.close()

        # Traceback no stderr nunca vaza GEMINI_API_KEY salva no .env
        secret_key = "AIzaSuperSecretKey99887766"
        save_env_updates(self.env_path, {"GEMINI_API_KEY": secret_key})
        err_buf = io.StringIO()
        with (
            patch.object(self.db, "get_stats", side_effect=RuntimeError(f"falha com {secret_key}")),
            patch("sys.stderr", err_buf),
        ):
            code_err, _, _ = self._http("GET", "/api/jobs", {"Host": f"127.0.0.1:{self.port}"})
        self.assertEqual(code_err, 500)
        self.assertNotIn(secret_key, err_buf.getvalue())
        self.assertIn("[REDACTED]", err_buf.getvalue())


class TestRemoteTokenLoginCrossSiteLockout(_ServerMixin, unittest.TestCase):
    def setUp(self) -> None:
        self._start("0.0.0.0", access_token=TOKEN)

    def tearDown(self) -> None:
        self._stop()

    def test_cross_site_subresource_does_not_lock_out_remote_login(self) -> None:
        for _ in range(20):
            code, _, _ = self._http(
                "GET",
                "/?token=invalido_" + "x" * 30,
                {
                    "Host": f"127.0.0.1:{self.port}",
                    "Sec-Fetch-Site": "cross-site",
                    "Sec-Fetch-Mode": "no-cors",
                    "Sec-Fetch-Dest": "image",
                },
            )
            self.assertEqual(code, 403)

        # Login legítimo continua funcionando (não sofreu lockout 429)
        code_ok, headers, _ = self._http(
            "GET",
            f"/?token={TOKEN}",
            {
                "Host": f"127.0.0.1:{self.port}",
                "Sec-Fetch-Site": "none",
                "Sec-Fetch-Mode": "navigate",
                "Sec-Fetch-Dest": "document",
            },
        )
        self.assertEqual(code_ok, 303)
        self.assertIn("set-cookie", headers)

if __name__ == "__main__":
    unittest.main()
