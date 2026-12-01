"""Testes do CV em .docx: ZIP válido, XML seguro, layout ATS e releitura pelo resume_import."""

from __future__ import annotations

import io
import json
import unittest
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from job_agent.application_kit import build_local_kit
from job_agent.docx_writer import (
    CvMetadata,
    base_cv_filename,
    build_base_cv,
    build_cv_docx,
    clean_xml_text,
    cv_filename,
    safe_slug,
)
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
            self.assertEqual(
                names,
                [
                    "[Content_Types].xml",
                    "_rels/.rels",
                    "docProps/core.xml",
                    "word/document.xml",
                    "word/_rels/document.xml.rels",
                    "word/styles.xml",
                ],
            )
            self.assertIsNone(zf.testzip())
            document = zf.read("word/document.xml").decode("utf-8")
            content_types = zf.read("[Content_Types].xml").decode("utf-8")
            root_rels = zf.read("_rels/.rels").decode("utf-8")
            styles = zf.read("word/styles.xml").decode("utf-8")
            for name in names:
                ET.fromstring(zf.read(name))
        self.assertIn("/docProps/core.xml", content_types)
        self.assertIn("docProps/core.xml", root_rels)
        self.assertIn('w:styleId="ContactLine"', styles)
        self.assertIn('w:styleId="Subtitle"', styles)
        self.assertIn('w:styleId="JobHeader"', styles)
        self.assertIn("<w:pBdr>", styles)
        self.assertIn("<w:caps/>", styles)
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

    def test_core_xml_metadata_and_sanitization(self) -> None:
        evil_meta = CvMetadata(
            title='Dev <script>&"x"\x00\x07',
            creator="Maria <Silva>",
            description="Resumo com & e \x1f controle",
            keywords=("Python", "FastAPI & SQL", "Docker<1>"),
        )
        data = build_cv_docx(self.cv, {"email": "a@b.com"}, "Maria", location="Santos - SP", metadata=evil_meta)
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            core_raw = zf.read("docProps/core.xml").decode("utf-8")
        root = ET.fromstring(core_raw)
        ns = {
            "dc": "http://purl.org/dc/elements/1.1/",
            "cp": "http://schemas.openxmlformats.org/package/2006/metadata/core-properties",
        }
        self.assertEqual(root.findtext("dc:title", namespaces=ns), 'Dev <script>&"x"')
        self.assertEqual(root.findtext("dc:creator", namespaces=ns), "Maria <Silva>")
        self.assertEqual(root.findtext("cp:keywords", namespaces=ns), "Python, FastAPI & SQL, Docker<1>")
        self.assertEqual(root.findtext("cp:category", namespaces=ns), "Currículo")
        self.assertNotIn("\x00", core_raw)
        self.assertNotIn("<script>", core_raw)
        self.assertIn("Santos - SP", extract_docx_text(data))

    def test_build_base_cv_and_canonical_formatting(self) -> None:
        prof = dict(PROFILE)
        prof["education"] = [
            {"course": "Sistemas de Informação", "institution": "USP", "period": "2021 - 2025", "status": "Concluído"},
            "Técnico em Informática — ETEC",
        ]
        prof["certifications"] = [
            {"name": "AWS Cloud Practitioner", "issuer": "Amazon", "year": "2025"},
            "Scrum Foundation",
        ]
        cv = build_base_cv(prof)
        data = build_cv_docx(
            cv,
            {"linkedin": "https://linkedin.com/in/teste", "email": "dev@exemplo.com", "phone": "+55 11 99999-0000"},
            prof["name"],
            location=prof["location"],
        )
        text = extract_docx_text(data)
        self.assertIn("Sistemas de Informação — USP (2021 - 2025) · Concluído", text)
        self.assertIn("Técnico em Informática — ETEC", text)
        self.assertIn("AWS Cloud Practitioner — Amazon (2025)", text)
        self.assertIn("Scrum Foundation", text)
        # Ordem canônica de contato: location antes de email, email antes de phone, phone antes de linkedin
        self.assertLess(text.index("Santos - SP"), text.index("dev@exemplo.com"))
        self.assertLess(text.index("dev@exemplo.com"), text.index("+55 11 99999-0000"))
        self.assertLess(text.index("+55 11 99999-0000"), text.index("https://linkedin.com/in/teste"))

    def test_base_cv_filename_and_pdf_extension(self) -> None:
        self.assertEqual(base_cv_filename("João da Silva", "docx"), "CV-joao-da-silva.docx")
        self.assertEqual(base_cv_filename("João da Silva", "pdf"), "CV-joao-da-silva.pdf")
        self.assertEqual(base_cv_filename("", "pdf"), "CV-curriculo.pdf")
        self.assertEqual(cv_filename("FinTech Brasil", 7, "pdf"), "CV-fintech-brasil-7.pdf")

    def test_legacy_education_and_certifications_preserved_without_loss(self) -> None:
        prof = dict(PROFILE)
        long_edu = "S" * 400
        prof["education"] = [
            long_edu,
            {"degree": "Bacharelado em SI", "institution": "USP", "year": "2023"},
            {"course": "ADS", "institution": "FATEC", "period": "2022", "gpa": "9,5"},
        ]
        prof["certifications"] = [{"name": "CKA", "date": "2024"}]
        cv = build_base_cv(prof)
        text = extract_docx_text(build_cv_docx(cv, {}, prof["name"]))
        self.assertIn(long_edu, text)
        self.assertIn("Bacharelado em SI — USP (2023)", text)
        self.assertIn("ADS — FATEC (2022) · 9,5", text)
        self.assertIn("CKA (2024)", text)


if __name__ == "__main__":
    unittest.main()
