"""Testes dos filtros geográficos, modalidade, senioridade e relevância técnica."""


import unittest
from pathlib import Path

from job_agent.config import load_profile
from job_agent.filters import evaluate_filters

# Perfil fictício: os testes não dependem do data/profile.json (dados pessoais, fora do Git)
PROFILE_PATH = Path(__file__).resolve().parent / "fixtures" / "profile.json"
from job_agent.models import RawJob


class TestJobFilters(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.profile = load_profile(PROFILE_PATH)
        cls.prefs = cls.profile["preferences"]

    def test_accepts_remote_brazil_variants(self) -> None:
        cases = [
            RawJob(
                source="gupy",
                title="Desenvolvedor Back-end Node.js Júnior",
                company="Empresa A",
                is_remote_hint=True,
                description="API REST em Node.js e TypeScript.",
            ),
            RawJob(
                source="github",
                title="[100% Remoto] Pessoa Desenvolvedora TypeScript",
                company="Empresa B",
                description="Trabalho 100% Remoto. Stack Node.js, MySQL e Docker.",
            ),
            RawJob(
                source="github",
                title="Dev Backend Node.js",
                company="Empresa C",
                location="Home Office",
                description="Atuação em Home Office no Brasil com APIs REST.",
            ),
            RawJob(
                source="gupy",
                title="Desenvolvedor Node.js Júnior",
                company="Empresa D",
                location="Remoto ou híbrido em SP",
                description="Aceitamos atuação remota para todo Brasil com TypeScript.",
            ),
        ]
        for job in cases:
            accepted, reason, meta = evaluate_filters(job, self.prefs)
            self.assertTrue(accepted, f"Deveria aceitar '{job.title}', motivo: {reason}")
            self.assertEqual(meta["modality"], "remoto")

    def test_accepts_santos_sp_hybrid_and_onsite(self) -> None:
        hybrid = RawJob(
            source="gupy",
            title="Desenvolvedor Backend Node.js Júnior",
            company="Porto Tech",
            location="Santos - SP",
            city="Santos",
            state="SP",
            is_remote_hint=False,
            modality_hint="hibrido",
            description="Modelo Híbrido - Santos/SP. Node.js, TypeScript e AWS.",
        )
        ok_h, reason_h, meta_h = evaluate_filters(hybrid, self.prefs)
        self.assertTrue(ok_h, reason_h)
        self.assertEqual(meta_h["modality"], "hibrido_santos")

        onsite = RawJob(
            source="gemini_search",
            title="Programador Node.js APIs REST",
            company="Logística Litoral",
            location="Santos, SP",
            is_remote_hint=False,
            description="Atuação presencial em Santos, SP com Node.js e MySQL.",
        )
        ok_o, reason_o, meta_o = evaluate_filters(onsite, self.prefs)
        self.assertTrue(ok_o, reason_o)
        self.assertEqual(meta_o["modality"], "presencial_santos")

    def test_rejects_other_brazilian_cities_when_not_remote(self) -> None:
        for city, state, loc in [
            ("São Paulo", "SP", "Híbrido em São Paulo - SP"),
            ("Campinas", "SP", "Presencial em Campinas - SP"),
            ("Rio de Janeiro", "RJ", "Híbrido no Rio de Janeiro - RJ"),
            ("Curitiba", "PR", "Presencial em Curitiba - PR"),
        ]:
            job = RawJob(
                source="gupy",
                title="Desenvolvedor Node.js Júnior",
                company="Tech XYZ",
                location=loc,
                city=city,
                state=state,
                is_remote_hint=False,
                modality_hint="hibrido",
                description=f"Vaga {loc} trabalhando com Node.js e TypeScript.",
            )
            accepted, _reason, _meta = evaluate_filters(job, self.prefs)
            self.assertFalse(accepted, f"Deveria rejeitar cidade '{loc}'")

    def test_rejects_santos_false_positives(self) -> None:
        false_positives = [
            ("Vitória", "ES", "Presencial - Espírito Santo", "Empresa no Espírito Santo busca dev Node.js"),
            ("Santos Dumont", "MG", "Santos Dumont - MG", "Presencial em Santos Dumont - MG, Node.js"),
            ("Santo André", "SP", "Santo André - SP", "Híbrido em Santo André - SP com TypeScript"),
            ("Salvador", "BA", "Todos os Santos - BA", "Presencial no bairro Todos os Santos, Node.js"),
        ]
        for city, state, loc, desc in false_positives:
            job = RawJob(
                source="gupy",
                title="Desenvolvedor Node.js Júnior",
                company="Empresa FP",
                location=loc,
                city=city,
                state=state,
                is_remote_hint=False,
                description=desc,
            )
            accepted, _reason, _meta = evaluate_filters(job, self.prefs)
            self.assertFalse(accepted, f"Falso positivo de Santos não rejeitado: {loc}")

    def test_rejects_foreign_only_remote(self) -> None:
        job = RawJob(
            source="gemini_search",
            title="Junior Node.js Backend Developer",
            company="US Corp",
            location="Remote - US only",
            is_remote_hint=True,
            description="Must reside in the US. Node.js and TypeScript APIs.",
        )
        accepted, _reason, _meta = evaluate_filters(job, self.prefs)
        self.assertFalse(accepted)

    def test_seniority_filter(self) -> None:
        for title, should_accept, expected_level in [
            ("Desenvolvedor Node.js Júnior", True, "junior"),
            ("Backend TypeScript Entry Level / New Grad", True, "junior"),
            ("Desenvolvedor Back-end Júnior/Pleno Node.js", True, "junior"),
            ("Pessoa Desenvolvedora Node.js", True, "nao_informado"),
            ("Backend TypeScript Pleno", False, "pleno"),
            ("Fullstack Developer Node.JS Pleno/Sênior", False, "senior"),
            ("Desenvolvedor Node.js Sênior", False, "senior"),
            ("Staff Backend Engineer Node.js", False, "senior"),
            ("Tech Lead Node.js", False, "senior"),
            ("Estágio em Desenvolvimento Node.js", False, "estagio"),
        ]:
            job = RawJob(
                source="github",
                title=title,
                company="Empresa Teste",
                is_remote_hint=True,
                description="API REST com Node.js e TypeScript.",
            )
            accepted, _reason, meta = evaluate_filters(job, self.prefs)
            self.assertEqual(accepted, should_accept, f"Falha para título: {title}")
            if should_accept:
                self.assertEqual(meta["seniority"], expected_level)

        # Quando usuário habilita explicitamente Pleno nas preferências, deve aceitar Pleno (mas continuar rejeitando Pleno/Sênior)
        prefs_with_pleno = {
            **self.prefs,
            "exclude_seniority": ["senior", "staff", "principal", "especialista", "tech lead", "estagio"],
        }
        pleno_job = RawJob(
            source="github",
            title="Backend TypeScript Pleno",
            company="Empresa Pl",
            is_remote_hint=True,
            description="API REST em Node.js e TypeScript.",
        )
        ok_pl, _, meta_pl = evaluate_filters(pleno_job, prefs_with_pleno)
        self.assertTrue(ok_pl)
        self.assertEqual(meta_pl["seniority"], "pleno")

        pl_sr_job = RawJob(
            source="github",
            title="Fullstack Node.JS Pleno/Sênior",
            company="Empresa Sr",
            is_remote_hint=True,
            description="API REST em Node.js.",
        )
        ok_pl_sr, _, _ = evaluate_filters(pl_sr_job, prefs_with_pleno)
        self.assertFalse(ok_pl_sr)

    def test_rejects_excessive_years_experience(self) -> None:
        for desc in [
            "Requisitos: 3+ anos de experiência com Node.js e TypeScript.",
            "Experiência mínima de 5 anos em desenvolvimento back-end.",
            "Buscamos pessoa com 4 years of experience in backend APIs.",
        ]:
            job = RawJob(
                source="linkedin",
                title="Backend Node.js Developer",
                company="Empresa Exp",
                is_remote_hint=True,
                description=desc,
            )
            accepted, reason, _ = evaluate_filters(job, self.prefs)
            self.assertFalse(accepted, f"Deveria rejeitar exigência de anos: {desc}")
            self.assertIn("anos", reason.lower())

        junior_exp = RawJob(
            source="linkedin",
            title="Backend Node.js Developer Junior",
            company="Empresa Ok",
            is_remote_hint=True,
            description="1 a 2 anos de experiência com Node.js, TypeScript e APIs REST.",
        )
        ok, reason, _ = evaluate_filters(junior_exp, self.prefs)
        self.assertTrue(ok, reason)

    def test_tech_relevance_filter(self) -> None:
        good = RawJob(
            source="gupy",
            title="Desenvolvedor Back-end Júnior",
            company="API Labs",
            is_remote_hint=True,
            description="Construção de APIs REST em Node.js, TypeScript e Docker.",
        )
        ok, _, _ = evaluate_filters(good, self.prefs)
        self.assertTrue(ok)

        sales = RawJob(
            source="gupy",
            title="Vendedor Comercial B2B",
            company="Vendas SA",
            is_remote_hint=True,
            description="Prospecção de clientes e metas comerciais.",
        )
        ok_sales, _, _ = evaluate_filters(sales, self.prefs)
        self.assertFalse(ok_sales)

        for other_title in [
            "Desenvolvedor Java Júnior",
            "Pessoa Desenvolvedora Fullstack Go/Node.js",
            "Pessoa Desenvolvedora Fullstack Java/React/Node.js",
            "Forward Deployed Engineer, Gen AI, Google Cloud",
        ]:
            other_job = RawJob(
                source="gupy",
                title=other_title,
                company="Banco X",
                is_remote_hint=True,
                description="Spring Boot, Go, Node.js, APIs REST.",
            )
            ok_other, _, _ = evaluate_filters(other_job, self.prefs)
            self.assertFalse(ok_other, f"Deveria rejeitar '{other_title}'")

    def test_rejects_spanish_only_latam_jobs(self) -> None:
        spanish_job = RawJob(
            source="gupy",
            title="Backend Developer Junior (Node.js / TypeScript)",
            company="Stefanini Latam",
            is_remote_hint=True,
            description=(
                "¡Se parte de Stefanini! Buscamos un/a Backend Developer Junior. "
                "Responsabilidades y atribuciones: desarrollar APIs con Node.js y TypeScript. "
                "Requisitos excluyentes: Conocimientos sólidos en desarrollo backend."
            ),
        )
        ok_es, reason_es, _ = evaluate_filters(spanish_job, self.prefs)
        self.assertFalse(ok_es)
        self.assertIn("espanhol", reason_es.lower())

        pt_job = RawJob(
            source="gupy",
            title="Pessoa Desenvolvedora Node.js Júnior",
            company="Tech Brasil",
            is_remote_hint=True,
            description=(
                "Requisitos e qualificações: experiência com Node.js, TypeScript e APIs REST. "
                "Vaga remota para todo o Brasil."
            ),
        )
        ok_pt, reason_pt, _ = evaluate_filters(pt_job, self.prefs)
        self.assertTrue(ok_pt, reason_pt)


if __name__ == "__main__":
    unittest.main()
