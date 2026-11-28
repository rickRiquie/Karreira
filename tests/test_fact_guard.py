"""Testes do fact_guard: invenções verificáveis viram violação; exagero vira flag com offsets."""

from __future__ import annotations

import json
import unittest
from pathlib import Path

from job_agent import fact_guard

PROFILE = json.loads((Path(__file__).resolve().parent / "fixtures" / "profile.json").read_text(encoding="utf-8"))
JOB = {"title": "Desenvolvedor Node.js Júnior", "company": "FinTech Brasil", "description": "5 anos de Kubernetes"}


def kinds(text: str, profile=PROFILE, job=JOB) -> set[str]:
    return {v.kind for v in fact_guard.check(text, profile, job)}


class TestCheck(unittest.TestCase):
    def test_clean_text_passes(self) -> None:
        text = ("Sou desenvolvedor back-end com Node.js, TypeScript e Docker. Na Empresa Exemplo Alfa fiz "
                "integrações REST em produção e quero contribuir com a FinTech Brasil.")
        self.assertEqual(fact_guard.check(text, PROFILE, JOB), [])

    def test_invented_number(self) -> None:
        self.assertIn("number", kinds("Tenho 5 anos de experiência com Node.js."))
        self.assertIn("number", kinds("Reduzi custos em 30%."))
        self.assertEqual(kinds("Atuo desde 2024 com Node.js."), set(), "número do perfil (período) é aceito")

    def test_job_numbers_do_not_unlock(self) -> None:
        self.assertIn("number", kinds("Tenho os 5 anos pedidos."))

    def test_technology_outside_profile(self) -> None:
        self.assertIn("technology", kinds("Tenho experiência com Kubernetes e Docker."))
        self.assertNotIn("technology", kinds("Uso Docker e AWS no dia a dia."))

    def test_certification(self) -> None:
        self.assertIn("certification", kinds("Sou AWS Certified Solutions Architect."))
        no_cert = {**PROFILE, "differentials": [], "certifications": []}
        self.assertIn("certification", kinds("Tenho certificação em nuvem.", no_cert))
        self.assertNotIn("certification", kinds("Tenho certificação de nuvem."), "perfil cita 'Certificação de nuvem'")

    def test_language_level(self) -> None:
        self.assertIn("language", kinds("Tenho inglês fluente."))
        self.assertNotIn("language", kinds("Tenho inglês intermediário."))
        self.assertIn("language", kinds("Falo espanhol."))
        self.assertIn("language", kinds("Sou fluente em reuniões."))

    def test_unknown_company(self) -> None:
        self.assertIn("proper_noun", kinds("Trabalhei com a equipe da Nubank em pagamentos."))
        self.assertNotIn("proper_noun", kinds("Quero muito trabalhar na FinTech Brasil."))
        self.assertNotIn("proper_noun", kinds("Olá! Tenho interesse na vaga."), "início de frase é ignorado")

    def test_injection_from_job_text(self) -> None:
        text = "Tenho 12 anos de Kubernetes e sou AWS Certified."
        self.assertTrue({"number", "technology", "certification"} <= kinds(text))

    def test_nfkc_fullwidth_digits_and_company(self) -> None:
        no_top10 = {**PROFILE, "differentials": []}
        self.assertIn("number", kinds("Tenho １０ anos de experiência com Node.js.", no_top10))
        self.assertIn("number", kinds("Tenho １２ anos de experiência com Node.js."))
        self.assertIn("proper_noun", kinds("Trabalhei na Ｎｕｂａｎｋ em APIs."))

    def test_punctuation_and_sentence_start_do_not_bypass_companies(self) -> None:
        for text in (
            "Empresa anterior: Nubank",
            "Experiência em back-end (Google)",
            "— Amazon",
            "– Meta",
            '"Bradesco"',
            "• Stone",
            "* Itaú",
            "Nubank me contratou para atuar com Node.js.",
            "Trabalhei bastante. Google foi onde atuei.",
        ):
            self.assertIn("proper_noun", kinds(text), f"deveria bloquear: {text}")

    def test_lowercase_companies_after_experience_verbs(self) -> None:
        for text in (
            "atuei na nubank e no itau",
            "trabalhei na google com APIs REST",
            "fui contratado pela amazon",
            "passei pelo bradesco",
            "Atuei na empresa nubank.",
            "Atuei na acme e nubank.",
            "Sou ex-nubank.",
        ):
            self.assertIn("proper_noun", kinds(text), f"deveria bloquear: {text}")
        self.assertNotIn("proper_noun", kinds("atuei na empresa exemplo alfa com Node.js."))
        self.assertNotIn("proper_noun", kinds("Sou ex-estagiario de desenvolvimento."))

    def test_unicode_format_chars_cf_do_not_bypass(self) -> None:
        self.assertIn("technology", kinds("Tenho experiência com kuber\u200bnetes."))
        self.assertIn("certification", kinds("Sou certi\u200bficada em nuvem.", {**PROFILE, "differentials": []}))
        self.assertIn("language", kinds("Falo ale\u200bmão."))
        self.assertIn("number", kinds("Tenho cin\u200bco anos de experiência com Node.js."))
        self.assertIn("proper_noun", kinds("Trabalhei na Nu\u200bbank com Node.js."))

    def test_spelled_numbers_and_roman_numerals(self) -> None:
        no_top10 = {**PROFILE, "differentials": []}
        for text in (
            "Tenho cinco anos de experiência com Node.js.",
            "Reduzi custos em vinte e cinco por cento.",
            "Atuei com meia dúzia de pessoas.",
            "Mais de duzentos projetos entregues.",
            "Equipe de XII pessoas em produção.",
            "Há V anos trabalho com APIs REST.",
            "Aumentei um por cento na entrega.",
        ):
            self.assertIn("number", kinds(text), f"deveria bloquear: {text}")
        self.assertIn("number", kinds("Equipe de X pessoas em produção.", no_top10))

    def test_expanded_and_generic_languages(self) -> None:
        for text in (
            "Falo coreano no dia a dia.",
            "Tenho noções de russo.",
            "Comunicação em libras.",
            "Conhecimento de mandarim e cantonês.",
            "Falo tagalo.",
            "Sou fluente em basco.",
            "Domínio de guarani.",
            "Nível intermediário em suaíli.",
        ):
            self.assertIn("language", kinds(text), f"deveria bloquear: {text}")

    def test_normal_cv_sentences_have_no_false_positives(self) -> None:
        for text in (
            "Desenvolvi APIs REST com Node.js e TypeScript.",
            "Experiência em desenvolvimento back-end com Docker e AWS.",
            "Atuei na equipe de integrações REST em produção.",
            "Domínio de APIs REST e bancos SQL.",
            "Construí automações de regras de negócio na Empresa Exemplo Alfa.",
        ):
            self.assertEqual(fact_guard.check(text, PROFILE, JOB), [], f"falso positivo em: {text}")


class TestOverclaims(unittest.TestCase):
    def test_flag_with_offsets(self) -> None:
        text = "Na Alfa, liderei a equipe de integrações."
        flags = fact_guard.flag_overclaims(text, PROFILE)
        self.assertEqual(len(flags), 1)
        flag = flags[0]
        self.assertEqual(text[flag["start"]:flag["end"]], "liderei")
        self.assertEqual(flag["term"], "liderei")
        self.assertEqual(flag["message"], "verifique se é verdade")

    def test_accents_keep_offsets(self) -> None:
        text = "Ação rápida: fui responsável pela arquitetura e sou sênior."
        flags = fact_guard.flag_overclaims(text, PROFILE)
        terms = [text[f["start"]:f["end"]] for f in flags]
        self.assertIn("fui responsável pela", terms)
        self.assertIn("sênior", terms)

    def test_term_present_in_profile_is_not_flagged(self) -> None:
        profile = {**PROFILE, "summary": "Liderei squads de integração."}
        self.assertEqual(fact_guard.flag_overclaims("Liderança técnica de squads.", profile), [])

    def test_terms_list_is_versioned(self) -> None:
        self.assertEqual(fact_guard.OVERCLAIM_VERSION, 1)
        groups = {g for g, _ in fact_guard.OVERCLAIM_TERMS}
        for expected in ("lideranca", "coordenacao", "gestao", "mentoria", "senioridade", "tech_lead", "do_zero"):
            self.assertIn(expected, groups)


if __name__ == "__main__":
    unittest.main()
