"""Testes do CV em .docx: ZIP válido, XML seguro, layout ATS e releitura pelo resume_import."""

from __future__ import annotations

import io
import json
import unittest
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from job_agent.application_kit import build_local_kit
from job_agent.docx_writer import build_cv_docx, clean_xml_text, cv_filename, safe_slug
from job_agent.resume_import import extract_docx_text

PROFILE = json.loads((Path(__file__).resolve().parent / "fixtures" / "profile.json").read_text(encoding="utf-8"))
JOB = {"id": 7, "title": "Dev Node.js", "company": "FinTech Brasil", "description": "Node.js e Docker", "modality": "remoto"}
NOW = "2026-11-27T12:00:00+00:00"


def cv_with(**overrides):
    cv = build_local_kit(JOB, PROFILE, now=NOW)["cv"]
    cv.update(overrides)
    return cv


class TestDocxWriter(unittest.TestCase):
    def setUp(self) -> None:
        self.cv = cv_with(
            education=[{"curso": "Análise e Desenvolvimento de Sistemas", "instituicao": "Fatec"}],
            certifications=["AWS Cloud Practitioner"],
        )
        self.data = build_cv_docx(self.cv, {"email": "candidato@exemplo.com", "linkedin": "linkedin.com/in/teste"},
                                  "Candidato Teste da Silva")

    def test_zip_parts_and_xml_parse(self) -> None:
        with zipfile.ZipFile(io.BytesIO(self.data)) as zf:
            names = zf.namelist()
            self.assertEqual(names, ["[Content_Types].xml", "_rels/.rels", "word/document.xml",
                                     "word/_rels/document.xml.rels", "word/styles.xml"])
            self.assertIsNone(zf.testzip())
            document = zf.read("word/document.xml").decode("utf-8")
            for name in names:
                ET.fromstring(zf.read(name))
        for forbidden in ("<w:tbl", "<w:drawing", "<w:pict", "<w:txbxContent", "<w:hdr", "<w:ftr", "<w:numPr"):
            self.assertNotIn(forbidden, document)

    def test_deterministic_bytes(self) -> None:
        again = build_cv_docx(self.cv, {"email": "candidato@exemplo.com", "linkedin": "linkedin.com/in/teste"},
                              "Candidato Teste da Silva")
        self.assertEqual(self.data, again)

    def test_reads_back_with_resume_import(self) -> None:
        text = extract_docx_text(self.data)
        expected = [
            "Candidato Teste da Silva", "candidato@exemplo.com", PROFILE["target_role"], "Resumo",
            PROFILE["summary"], "Competências", "Experiência", "Formação", "Fatec",
            "Certificações", "AWS Cloud Practitioner", "Idiomas",
        ]
        expected += PROFILE["core_skills"]
        for exp in PROFILE["experience"]:
            expected += [exp["role"], exp["company"], exp["period"], *exp["highlights"]]
        for piece in expected:
            self.assertIn(piece, text)
        order = [text.index(p) for p in ("Candidato Teste da Silva", "Resumo", "Competências", "Experiência",
                                         "Formação", "Certificações", "Idiomas")]
        self.assertEqual(order, sorted(order))

    def test_escape_and_control_chars(self) -> None:
        evil = 'Ana <b>&</b> "x" \x00\x07\x1f￾ fim'
        cv = cv_with(summary={"text": evil, "origin": "user", "edited": True, "flags": [], "original": None})
        data = build_cv_docx(cv, {}, evil)
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            document = zf.read("word/document.xml").decode("utf-8")
        ET.fromstring(document)
        self.assertIn("&lt;b&gt;&amp;&lt;/b&gt; &quot;x&quot;", document)
        for bad in ("\x00", "\x07", "\x1f", "￾", "<b>"):
            self.assertNotIn(bad, document)
        self.assertIn('Ana <b>&</b> "x"', extract_docx_text(data))
        self.assertEqual(clean_xml_text("a<b"), "a&lt;b")

    def test_size_limit(self) -> None:
        cv = cv_with(skills=["x" * 1000] * 300)
        with self.assertRaises(ValueError):
            build_cv_docx(cv, {}, "Nome")

    def test_safe_filename(self) -> None:
        self.assertEqual(cv_filename("Ação & Cia. <Ltda> ../../etc", 12), "CV-acao-cia-ltda-etc-12.docx")
        self.assertEqual(cv_filename("", 3), "CV-vaga-3.docx")
        self.assertLessEqual(len(safe_slug("a" * 200)), 40)
        self.assertRegex(cv_filename("Ñandú 日本 \"x\"\n", 9), r"^CV-[a-z0-9-]+-9\.docx$")

    def test_sans_serif_font_and_language_formatting(self) -> None:
        cv = cv_with(languages={"portugues": "nativo", "ingles": "intermediario", "espanhol": "avancado", "frances": "basico"})
        data = build_cv_docx(cv, {}, "Candidato Teste")
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            styles = zf.read("word/styles.xml").decode("utf-8")
        self.assertIn('w:ascii="Liberation Sans"', styles)
        self.assertIn('w:hAnsi="Liberation Sans"', styles)
        self.assertNotIn("Calibri", styles)
        text = extract_docx_text(data)
        self.assertIn("Português: Nativo", text)
        self.assertIn("Inglês: Intermediário", text)
        self.assertIn("Espanhol: Avançado", text)
        self.assertIn("Francês: Básico", text)


if __name__ == "__main__":
    unittest.main()
