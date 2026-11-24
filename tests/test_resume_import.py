"""Testes do import de currículo (validação do arquivo, leitura do Word, proposta e Gemini).

Todos os dados são fictícios.
"""

from __future__ import annotations

import io
import unittest
import zipfile

from job_agent.resume_import import (
    MAX_FILE_BYTES,
    MAX_TEXT_CHARS,
    PROPOSAL_KEYS,
    ResumeImportError,
    clean_proposal,
    detect_kind,
    extract_docx_text,
    local_proposal,
)

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def make_docx(body_xml: str, *, raw_document: bytes | None = None, extra: dict[str, bytes] | None = None) -> bytes:
    """Monta um .docx mínimo em memória com o corpo informado."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", "<Types/>")
        if raw_document is not None:
            zf.writestr("word/document.xml", raw_document)
        elif body_xml is not None:
            zf.writestr(
                "word/document.xml",
                f'<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="{W_NS}"><w:body>{body_xml}</w:body></w:document>',
            )
        for name, content in (extra or {}).items():
            zf.writestr(name, content)
    return buf.getvalue()


def para(*runs: str) -> str:
    return "<w:p>" + "".join(runs) + "</w:p>"


def t(text: str) -> str:
    return f'<w:r><w:t xml:space="preserve">{text}</w:t></w:r>'


class TestDocxAndValidation(unittest.TestCase):
    def test_docx_paragraphs_and_accents(self) -> None:
        text = extract_docx_text(make_docx(para(t("Maria Fictícia")) + para(t("Desenvolvedora Python"))))
        self.assertIn("Maria Fictícia\nDesenvolvedora Python", text)

    def test_docx_tabs_breaks_and_tables(self) -> None:
        body = (
            para(t("Nome"), "<w:r><w:tab/></w:r>", t("Ana"), "<w:r><w:br/></w:r>", t("Linha 2"))
            + "<w:tbl><w:tr><w:tc>"
            + para(t("Python"))
            + "</w:tc><w:tc>"
            + para(t("Django"))
            + "</w:tc></w:tr></w:tbl>"
        )
        text = extract_docx_text(make_docx(body))
        self.assertIn("Nome\tAna\nLinha 2", text)
        self.assertIn("Python", text)
        self.assertIn("Django", text)

    def test_docx_rejects_doctype(self) -> None:
        raw = (
            f'<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]>'
            f'<w:document xmlns:w="{W_NS}"><w:body>{para(t("&a;"))}</w:body></w:document>'
        ).encode()
        with self.assertRaises(ResumeImportError) as ctx:
            extract_docx_text(make_docx("", raw_document=raw))
        self.assertEqual(ctx.exception.status, 415)

    def test_docx_rejects_zip_bomb(self) -> None:
        raw = b'<w:document xmlns:w="' + W_NS.encode() + b'">' + b" " * (6 * 1024 * 1024) + b"</w:document>"
        with self.assertRaises(ResumeImportError) as ctx:
            extract_docx_text(make_docx("", raw_document=raw))
        self.assertEqual(ctx.exception.status, 415)

    def test_docx_without_document_xml(self) -> None:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("foo.txt", "oi")
        with self.assertRaises(ResumeImportError) as ctx:
            extract_docx_text(buf.getvalue())
        self.assertEqual(ctx.exception.status, 415)

    def test_detect_kind(self) -> None:
        docx = make_docx(para(t("Oi")))
        self.assertEqual(detect_kind("cv.pdf", b"%PDF-1.7 conteudo"), "pdf")
        self.assertEqual(detect_kind("CV.DOCX", docx), "docx")
        cases = [
            ("cv.docx", b"%PDF-1.7", 415),
            ("cv.pdf", docx, 415),
            ("cv.doc", docx, 415),
            ("../cv.pdf", b"%PDF-1.7", 400),
            ("pasta\\cv.pdf", b"%PDF-1.7", 400),
            ("a" * 201 + ".pdf", b"%PDF-1.7", 400),
            ("cv.pdf", b"%PDF-" + b"0" * MAX_FILE_BYTES, 413),
        ]
        for name, data, status in cases:
            with self.subTest(name=name[:20], status=status):
                with self.assertRaises(ResumeImportError) as ctx:
                    detect_kind(name, data)
                self.assertEqual(ctx.exception.status, status)

    def test_text_is_capped(self) -> None:
        text = extract_docx_text(make_docx(para(t("x" * 40_000))))
        self.assertEqual(len(text), MAX_TEXT_CHARS)

    def test_errors_do_not_echo_content(self) -> None:
        raw = (
            f'<?xml version="1.0"?><!DOCTYPE x>'
            f'<w:document xmlns:w="{W_NS}"><w:body>{para(t("SEGREDO123"))}</w:body></w:document>'
        ).encode()
        with self.assertRaises(ResumeImportError) as ctx:
            extract_docx_text(make_docx("", raw_document=raw))
        self.assertNotIn("SEGREDO123", str(ctx.exception))
        self.assertNotIn("SEGREDO123", ctx.exception.message)



class TestProposal(unittest.TestCase):
    def test_local_detects_skills_and_tracks(self) -> None:
        p = local_proposal("Trabalhei com Python, Django, FastAPI e PostgreSQL. Também React.")
        for label in ("Python", "Django", "FastAPI", "React"):
            self.assertIn(label, p["core_skills"])
        self.assertEqual(len(p["core_skills"]), len(set(p["core_skills"])))
        self.assertEqual(p["tracks"][0], "backend-python")
        self.assertLessEqual(len(p["tracks"]), 3)
        self.assertNotIn("frontend", p["tracks"])  # só 1 tecnologia (React): abaixo do mínimo de 2
        self.assertEqual(p["name"], "")
        self.assertEqual(set(p), set(PROPOSAL_KEYS))

    def test_local_empty_text(self) -> None:
        p = local_proposal("")
        self.assertEqual(set(p), set(PROPOSAL_KEYS))
        self.assertEqual(p["core_skills"], [])
        self.assertEqual(p["tracks"], [])
        self.assertEqual(p["experience"], [])

    def test_clean_drops_unknown_tracks_levels_and_keys(self) -> None:
        p = clean_proposal(
            {
                "tracks": ["backend-python", "hackers"],
                "target_levels": ["pleno", "chefe"],
                "contact": {"email": "x@y"},
            }
        )
        self.assertEqual(p["tracks"], ["backend-python"])
        self.assertEqual(p["target_levels"], ["pleno"])
        self.assertNotIn("contact", p)
        self.assertEqual(set(p), set(PROPOSAL_KEYS))

    def test_clean_caps_sizes(self) -> None:
        from job_agent.tracks import get_tracks

        p = clean_proposal(
            {
                "summary": "a" * 5000,
                "tracks": list(get_tracks()),
                "core_skills": [f"Skill {i}" for i in range(100)],
                "experience": ["texto solto"] + [{"role": f"Cargo {i}", "company": "Empresa"} for i in range(20)],
                "languages": {"Inglês": "intermediário", "": "vazio"},
            }
        )
        self.assertLessEqual(len(p["summary"]), 600)
        self.assertLessEqual(len(p["tracks"]), 3)
        self.assertLessEqual(len(p["core_skills"]), 40)
        self.assertLessEqual(len(p["experience"]), 15)
        self.assertEqual(p["experience"][0]["role"], "Cargo 0")
        self.assertEqual(p["languages"], {"Inglês": "intermediário"})

    def test_clean_accepts_empty_name(self) -> None:
        p = clean_proposal({})
        self.assertEqual(p["name"], "")
        self.assertEqual(p["languages"], {})


if __name__ == "__main__":
    unittest.main()
