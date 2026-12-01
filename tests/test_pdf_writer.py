"""Testes do gerador PDF 1.4 puro stdlib: PT-BR, round-trip, segurança, metadados e paginação."""

from __future__ import annotations

import json
import re
import unicodedata
import unittest
from pathlib import Path

from job_agent.docx_writer import CvMetadata, build_base_cv
from job_agent.pdf_writer import (
    MAX_PDF_BYTES,
    MAX_PDF_PAGES,
    _build_blocks,
    _render_pages,
    build_cv_pdf,
    encode_pdf_literal,
    sanitize_pdf_text,
)
from job_agent.resume_import import extract_pdf_text

PROFILE = json.loads((Path(__file__).resolve().parent / "fixtures" / "profile.json").read_text(encoding="utf-8"))


def _decode_info_field(pdf_bytes: bytes, field: str) -> str:
    match = re.search(rf"/{field}\s+<([0-9A-Fa-f]+)>".encode("ascii"), pdf_bytes)
    if not match:
        return ""
    raw = bytes.fromhex(match.group(1).decode("ascii"))
    if raw.startswith(b"\xfe\xff"):
        return raw[2:].decode("utf-16-be")
    return raw.decode("latin-1")


class TestPdfWriter(unittest.TestCase):
    def setUp(self) -> None:
        prof = dict(PROFILE)
        prof["education"] = [
            {
                "course": "Análise e Desenvolvimento de Sistemas",
                "institution": "Fatec Santos",
                "period": "2022 - 2025",
                "status": "Concluído",
            }
        ]
        prof["certifications"] = [{"name": "AWS Cloud Practitioner", "issuer": "Amazon", "year": "2025"}]
        self.cv = build_base_cv(prof)
        self.contact = {
            "email": "candidato@exemplo.com",
            "phone": "+55 (13) 99999-0000",
            "linkedin": "https://linkedin.com/in/candidato",
            "github": "https://github.com/candidato",
        }
        self.pdf = build_cv_pdf(
            self.cv,
            self.contact,
            "João Ação Conceição",
            location="São Paulo - SP",
        )

    def test_valid_pdf14_structure_and_determinism(self) -> None:
        self.assertTrue(self.pdf.startswith(b"%PDF-1.4\n"))
        self.assertIn(b"/BaseFont /Helvetica", self.pdf)
        self.assertIn(b"/BaseFont /Helvetica-Bold", self.pdf)
        self.assertIn(b"/Encoding /WinAnsiEncoding", self.pdf)
        self.assertIn(b"/Filter /FlateDecode", self.pdf)
        self.assertIn(b"xref\n", self.pdf)
        self.assertTrue(self.pdf.endswith(b"%%EOF\n"))
        self.assertLessEqual(len(self.pdf), MAX_PDF_BYTES)

        again = build_cv_pdf(self.cv, self.contact, "João Ação Conceição", location="São Paulo - SP")
        self.assertEqual(self.pdf, again)

    def test_round_trip_ptbr_with_resume_import(self) -> None:
        text = extract_pdf_text(self.pdf)
        expected = [
            "João Ação Conceição",
            "São Paulo - SP",
            "candidato@exemplo.com",
            "+55 (13) 99999-0000",
            "https://linkedin.com/in/candidato",
            PROFILE["target_role"],
            "RESUMO",
            "COMPETÊNCIAS",
            "EXPERIÊNCIA",
            "FORMAÇÃO",
            "Análise e Desenvolvimento de Sistemas — Fatec Santos (2022 - 2025) · Concluído",
            "CERTIFICAÇÕES",
            "AWS Cloud Practitioner — Amazon (2025)",
            "IDIOMAS",
            "Português: Nativo",
            "Inglês: Intermediário",
        ]
        for piece in expected:
            self.assertIn(piece, text)
        # Ordem de leitura de 1 coluna preservada
        order = [
            text.index(p)
            for p in ("João Ação Conceição", "RESUMO", "COMPETÊNCIAS", "EXPERIÊNCIA", "FORMAÇÃO", "CERTIFICAÇÕES", "IDIOMAS")
        ]
        self.assertEqual(order, sorted(order))

    def test_ptbr_accents_and_non_cp1252_degradation(self) -> None:
        cv = dict(self.cv)
        cv["summary"] = {
            "text": "Acentuação: á à â ã é ê í ó ô õ ú ç Á À Â Ã É Ê Í Ó Ô Õ Ú Ç — foguete 🚀 日本語 fim.",
            "origin": "profile",
            "edited": False,
        }
        pdf = build_cv_pdf(cv, {}, "Usuário 🚀 Teste")
        text = extract_pdf_text(pdf)
        self.assertIn("á à â ã é ê í ó ô õ ú ç Á À Â Ã É Ê Í Ó Ô Õ Ú Ç", text)
        self.assertIn("foguete fim.", text)
        self.assertNotIn("🚀", text)
        self.assertNotIn("日本語", text)
        self.assertEqual(sanitize_pdf_text("café \x00\x07 🚀 ação"), "café ação")

    def test_pdf_literal_and_object_injection_escaping(self) -> None:
        evil = r"Dev (Sênior) \ ) Tj (INJETADO) ET endstream endobj"
        cv = dict(self.cv)
        cv["summary"] = {"text": evil, "origin": "profile", "edited": False}
        meta = CvMetadata(
            title="Título ) >> /JS (alert)",
            creator="Autor (Teste)",
            description="Descrição com acentuação é ç",
            keywords=("Python", "FastAPI"),
        )
        pdf = build_cv_pdf(cv, {}, "Nome (Teste) \\ 1", metadata=meta)
        # O conteúdo literal escapa parênteses e barras corretamente
        lit = encode_pdf_literal("a(b)c\\d")
        self.assertEqual(lit, b"(a\\(b\\)c\\\\d)")
        # Round-trip preserva o texto como dados, sem executar/quebrar o stream
        text = extract_pdf_text(pdf)
        self.assertIn("Nome (Teste) \\ 1", text)
        self.assertIn("Dev (Sênior)", text)
        # Metadados UTF-16BE imunes a injeção de delimitadores PDF
        self.assertEqual(_decode_info_field(pdf, "Title"), "Título ) >> /JS (alert)")
        self.assertEqual(_decode_info_field(pdf, "Author"), "Autor (Teste)")
        self.assertEqual(_decode_info_field(pdf, "Subject"), "Descrição com acentuação é ç")
        self.assertEqual(_decode_info_field(pdf, "Keywords"), "Python, FastAPI")
        self.assertEqual(_decode_info_field(pdf, "Creator"), "Karreira")
        self.assertEqual(_decode_info_field(pdf, "Producer"), "Karreira PDF 1.4")

    def test_multipage_and_page_limit(self) -> None:
        # 2+ páginas válidas
        cv_two = dict(self.cv)
        cv_two["experience"] = [
            {
                "role": f"Engenheiro de Software {i}",
                "company": f"Empresa {i}",
                "period": "2020 - 2025",
                "highlights": [
                    f"Entrega {j}: arquitetura de APIs REST em Python com observabilidade e testes automatizados."
                    for j in range(6)
                ],
            }
            for i in range(6)
        ]
        pdf_multi = build_cv_pdf(cv_two, self.contact, "Candidato Multipágina")
        count_match = re.search(rb"/Count\s+(\d+)", pdf_multi)
        self.assertIsNotNone(count_match)
        page_count = int(count_match.group(1))
        self.assertGreaterEqual(page_count, 2)
        self.assertLessEqual(page_count, MAX_PDF_PAGES)
        self.assertIn("Engenheiro de Software 5", extract_pdf_text(pdf_multi))

        # Acima de MAX_PDF_PAGES → ValueError (vira HTTP 413 na rota)
        cv_huge = dict(self.cv)
        cv_huge["experience"] = [
            {
                "role": f"Cargo {i}",
                "company": "Empresa Gigante",
                "period": "2020 - 2025",
                "highlights": ["Descrição longa de responsabilidade em sistemas distribuídos. " * 4] * 15,
            }
            for i in range(25)
        ]
        with self.assertRaises(ValueError):
            build_cv_pdf(cv_huge, {}, "Candidato Gigante")

    def test_nfd_unicode_preserves_ptbr_accents_in_pdf(self) -> None:
        nfd_name = unicodedata.normalize("NFD", "João Conceição")
        nfd_role = unicodedata.normalize("NFD", "Engenheiro de Automação Sênior")
        nfd_summary = unicodedata.normalize("NFD", "Experiência prática em produção e integração contínua.")
        cv = dict(self.cv)
        cv["headline"] = {"text": nfd_role, "origin": "profile", "edited": False}
        cv["summary"] = {"text": nfd_summary, "origin": "profile", "edited": False}
        pdf = build_cv_pdf(cv, {}, nfd_name)
        text = extract_pdf_text(pdf)
        self.assertIn("João Conceição", text)
        self.assertIn("Engenheiro de Automação Sênior", text)
        self.assertIn("Experiência prática em produção e integração contínua.", text)
        self.assertEqual(_decode_info_field(pdf, "Author"), "João Conceição")
        self.assertEqual(_decode_info_field(pdf, "Title"), "Engenheiro de Automação Sênior")

    def test_legacy_education_and_certifications_preserved_in_pdf(self) -> None:
        prof = dict(PROFILE)
        prof["education"] = [
            "S" * 400,
            {"degree": "Bacharelado em SI", "institution": "USP", "year": "2023"},
            {"course": "ADS", "institution": "FATEC", "period": "2022", "gpa": "9,5"},
        ]
        prof["certifications"] = [{"name": "CKA", "date": "2024"}]
        cv = build_base_cv(prof)
        text = extract_pdf_text(build_cv_pdf(cv, {}, prof["name"]))
        self.assertGreaterEqual(text.count("S" * 50), 1)
        self.assertIn("Bacharelado em SI — USP (2023)", text)
        self.assertIn("ADS — FATEC (2022) · 9,5", text)
        self.assertIn("CKA (2024)", text)

    def test_keep_with_next_chain_prevents_orphan_section_and_job_header(self) -> None:
        # Calibra o resumo para ocupar quase toda a página 1, deixando espaço para o título
        # EXPERIÊNCIA + cabeçalho do cargo, mas NÃO para o primeiro bullet.
        base = dict(self.cv)
        base["skills"] = []
        base["education"] = []
        base["certifications"] = []
        base["languages"] = {}
        base["experience"] = [
            {
                "role": "Desenvolvedor Back-end Sênior",
                "company": "Empresa Alvo",
                "period": "2023 - atual",
                "highlights": [
                    "Primeiro bullet que deve ficar junto ao título da seção e ao cabeçalho do cargo.",
                    "Segundo bullet complementar da experiência.",
                ],
            }
        ]
        # Encontra o tamanho de resumo que atravessa a fronteira entre página 1 e página 2.
        found_two_pages = False
        for repeat in range(45, 85):
            cv = dict(base)
            cv["summary"] = {
                "text": " ".join([f"Parágrafo técnico número {i} com arquitetura distribuída e SQL." for i in range(repeat)]),
                "origin": "profile",
                "edited": False,
            }
            page_streams = _render_pages(_build_blocks(cv, self.contact, "Candidato Teste"))
            if len(page_streams) == 2:
                found_two_pages = True
                p1 = page_streams[0].decode("latin-1")
                p2 = page_streams[1].decode("latin-1")
                # Nunca deixa EXPERIÊNCIA (nem o JobHeader) órfãos no fim da página 1 sem bullet
                if "EXPERI" in p1:
                    self.assertIn("Primeiro bullet", p1)
                else:
                    self.assertIn("EXPERI", p2)
                    self.assertIn("Desenvolvedor Back-end", p2)
                    self.assertIn("Primeiro bullet", p2)
        self.assertTrue(found_two_pages, "deveria exercitar a fronteira de quebra entre página 1 e 2")


if __name__ == "__main__":
    unittest.main()
