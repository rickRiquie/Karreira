"""Linha de contato do CV: links curtos e clicáveis, telefone legível, duas linhas."""

from __future__ import annotations

import io
import json
import unittest
import zipfile
from pathlib import Path

from job_agent.docx_writer import (
    ContactItem,
    build_base_cv,
    build_cv_docx,
    contact_lines,
    format_contact_line,
    format_phone,
    pretty_contact_link,
)
from job_agent.pdf_writer import build_cv_pdf
from job_agent.resume_import import extract_docx_text, extract_pdf_text

PROFILE = json.loads((Path(__file__).parent / "fixtures" / "profile.json").read_text(encoding="utf-8"))

CONTACT = {
    "email": "dev@exemplo.com",
    "phone": "+5511999990000",
    "linkedin": "https://www.linkedin.com/in/dev-exemplo-123abc/",
    "github": "https://github.com/devexemplo",
}


class PrettyContactTest(unittest.TestCase):
    def test_link_drops_scheme_www_and_trailing_slash(self) -> None:
        item = pretty_contact_link("linkedin", "https://www.linkedin.com/in/dev-exemplo-123abc/")
        self.assertEqual(item, ContactItem("linkedin.com/in/dev-exemplo-123abc", "https://www.linkedin.com/in/dev-exemplo-123abc/"))

    def test_bare_handle_becomes_profile_link(self) -> None:
        self.assertEqual(pretty_contact_link("github", "devexemplo"), ContactItem("github.com/devexemplo", "https://github.com/devexemplo"))
        self.assertEqual(pretty_contact_link("linkedin", "@dev"), ContactItem("linkedin.com/in/dev", "https://linkedin.com/in/dev"))

    def test_domain_without_scheme_gets_https(self) -> None:
        self.assertEqual(pretty_contact_link("portfolio", "dev.exemplo.com"), ContactItem("dev.exemplo.com", "https://dev.exemplo.com/"))

    def test_non_http_or_odd_value_stays_plain_text(self) -> None:
        for value in ("javascript:alert(1)", "ftp://x.com/a", "meu site", "https://user:senha@x.com"):
            item = pretty_contact_link("portfolio", value)
            self.assertIsNotNone(item)
            self.assertEqual(item.url, "", value)

    def test_phone_formatting(self) -> None:
        self.assertEqual(format_phone("+5511999990000"), "+55 11 99999-0000")
        self.assertEqual(format_phone("551133334444"), "+55 11 3333-4444")
        self.assertEqual(format_phone("13999990000"), "(13) 99999-0000")
        # Já formatado ou estrangeiro: fica como veio
        self.assertEqual(format_phone("+55 (13) 99999-0000"), "+55 (13) 99999-0000")
        self.assertEqual(format_phone("+14155550100"), "+14155550100")

    def test_two_lines_personal_then_links(self) -> None:
        lines = contact_lines({**CONTACT, "behance": "behance.net/dev"}, "Santos - SP")
        self.assertEqual([i.text for i in lines[0]], ["Santos - SP", "dev@exemplo.com", "+55 11 99999-0000"])
        self.assertEqual(
            [i.text for i in lines[1]],
            ["linkedin.com/in/dev-exemplo-123abc", "github.com/devexemplo", "behance.net/dev"],
        )
        self.assertNotIn("https://", format_contact_line(CONTACT, "Santos - SP"))

    def test_only_links_gives_single_line(self) -> None:
        self.assertEqual(len(contact_lines({"github": "devexemplo"})), 1)
        self.assertEqual(contact_lines({}, ""), [])


class ContactInDocumentsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.cv = build_base_cv(dict(PROFILE))

    def test_docx_has_short_text_and_external_hyperlinks(self) -> None:
        data = build_cv_docx(self.cv, CONTACT, "Dev Exemplo", location="Santos - SP")
        text = extract_docx_text(data)
        self.assertIn("linkedin.com/in/dev-exemplo-123abc", text)
        self.assertNotIn("https://", text)
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            rels = zf.read("word/_rels/document.xml.rels").decode("utf-8")
            doc = zf.read("word/document.xml").decode("utf-8")
        self.assertIn('Target="https://www.linkedin.com/in/dev-exemplo-123abc/" TargetMode="External"', rels)
        self.assertIn('Target="https://github.com/devexemplo" TargetMode="External"', rels)
        self.assertIn('<w:hyperlink r:id="rIdL1">', doc)
        self.assertIn('<w:hyperlink r:id="rIdL2">', doc)

    def test_docx_without_links_keeps_plain_rels(self) -> None:
        data = build_cv_docx(self.cv, {"email": "dev@exemplo.com"}, "Dev Exemplo")
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            self.assertNotIn("hyperlink", zf.read("word/_rels/document.xml.rels").decode("utf-8"))

    def test_pdf_has_short_text_and_uri_annotations(self) -> None:
        pdf = build_cv_pdf(self.cv, CONTACT, "Dev Exemplo", location="Santos - SP")
        text = extract_pdf_text(pdf)
        self.assertIn("linkedin.com/in/dev-exemplo-123abc", text)
        self.assertNotIn("https://", text)
        self.assertIn(b"/Subtype /Link", pdf)
        self.assertIn(b"/URI (https://www.linkedin.com/in/dev-exemplo-123abc/)", pdf)
        self.assertIn(b"/URI (https://github.com/devexemplo)", pdf)
        self.assertEqual(pdf, build_cv_pdf(self.cv, CONTACT, "Dev Exemplo", location="Santos - SP"))

    def test_pdf_uri_is_escaped_ascii(self) -> None:
        pdf = build_cv_pdf(self.cv, {"portfolio": "https://exemplo.com/a(b)/ção"}, "Dev Exemplo")
        self.assertIn(b"/URI (https://exemplo.com/a\\(b\\)/%C3%A7%C3%A3o)", pdf)


if __name__ == "__main__":
    unittest.main()
