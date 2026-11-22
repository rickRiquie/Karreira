"""Testes dos filtros geográficos, modalidade, senioridade e relevância técnica."""


import unittest
from pathlib import Path

from job_agent.config import load_profile
from job_agent.filters import detect_seniority, evaluate_filters, extract_salary, match_tracks
from job_agent.models import RawJob
from job_agent.tracks import resolve_tracks

# Perfil fictício: os testes não dependem do data/profile.json (dados pessoais, fora do Git)
PROFILE_PATH = Path(__file__).resolve().parent / "fixtures" / "profile.json"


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
        self.assertEqual(meta_h["modality"], "hibrido")
        self.assertIn("Santos", meta_h["location"])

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
        self.assertEqual(meta_o["modality"], "presencial")
        self.assertIn("Santos", meta_o["location"])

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
        prefs_with_pleno = {**self.prefs, "target_levels": ["junior", "pleno"]}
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

    def test_generic_city_matching(self) -> None:
        def onsite(location: str, city: str = "", state: str = "") -> RawJob:
            return RawJob(
                source="gupy",
                title="Desenvolvedor Node.js Júnior",
                company="Empresa Local",
                location=location,
                city=city,
                state=state,
                is_remote_hint=False,
                modality_hint="presencial",
                description=f"Atuação presencial em {location} com Node.js e TypeScript.",
            )

        sv_prefs = {**self.prefs, "allowed_local_cities": ["São Vicente"], "allowed_local_states": ["SP"]}
        ok, reason, meta = evaluate_filters(onsite("sao vicente - sp"), sv_prefs)
        self.assertTrue(ok, reason)
        self.assertEqual(meta["modality"], "presencial")
        ok_santos, _, _ = evaluate_filters(onsite("Santos - SP", "Santos", "SP"), sv_prefs)
        self.assertFalse(ok_santos)

        santos_prefs = {**self.prefs, "allowed_local_cities": ["Santos"], "allowed_local_states": ["SP"]}
        for loc, city, state in [
            ("Santo André - SP", "Santo André", "SP"),
            ("Santos Dumont - MG", "Santos Dumont", "MG"),
            ("Espírito Santo", "Vitória", "ES"),
        ]:
            ok_fp, _, _ = evaluate_filters(onsite(loc, city, state), santos_prefs)
            self.assertFalse(ok_fp, f"Deveria rejeitar {loc}")

        empty_loc = RawJob(
            source="gupy",
            title="Desenvolvedor Node.js Júnior",
            company="Empresa Local",
            city="São Vicente",
            state="SP",
            is_remote_hint=False,
            modality_hint="hibrido",
            description="Modelo híbrido com Node.js.",
        )
        ok_e, reason_e, meta_e = evaluate_filters(empty_loc, sv_prefs)
        self.assertTrue(ok_e, reason_e)
        self.assertEqual(meta_e["location"], "São Vicente - SP")

    def test_lideranca_level(self) -> None:
        self.assertEqual(detect_seniority("Tech Lead Node.js"), "lideranca")
        self.assertEqual(detect_seniority("Staff Backend Engineer Node.js"), "lideranca")
        self.assertEqual(detect_seniority("Desenvolvedor Node.js Sênior"), "senior")
        senior_prefs = {**self.prefs, "target_levels": ["senior", "lideranca"], "max_required_years": 0}
        job = RawJob(
            source="github",
            title="Desenvolvedor Sênior Node.js",
            company="Empresa Sr",
            is_remote_hint=True,
            description="APIs REST com Node.js, 6 anos de experiência.",
        )
        ok, reason, meta = evaluate_filters(job, senior_prefs)
        self.assertTrue(ok, reason)
        self.assertEqual(meta["seniority"], "senior")

    def test_match_tracks_multi(self) -> None:
        tracks = resolve_tracks(["backend-node"])
        self.assertEqual(match_tracks("Designer de Produto", "Figma e prototipação.", tracks), [])
        self.assertEqual(match_tracks("Desenvolvedor Java Júnior", "Spring Boot, APIs REST.", tracks), [])
        accepted = match_tracks("Desenvolvedor Back-end Júnior", "APIs REST em Node.js.", tracks)
        self.assertEqual([t.id for t in accepted], ["backend-node"])

    def test_remote_international(self) -> None:
        def remote(title: str, location: str, description: str) -> RawJob:
            return RawJob(
                source="linkedin",
                title=title,
                company="Global Corp",
                location=location,
                is_remote_hint=True,
                description=description,
            )

        worldwide = remote(
            "Junior Node.js Engineer",
            "Remote",
            "We are hiring worldwide. You will build APIs with Node.js and TypeScript with our team. Paid in USD.",
        )
        austin = remote(
            "Junior Node.js Engineer",
            "Remote",
            "You will join our team in Austin and build APIs with Node.js and TypeScript. The role requires experience.",
        )
        us_only = remote(
            "Junior Node.js Engineer",
            "Remote - US only",
            "Must reside in the US. You will build Node.js and TypeScript APIs with our team.",
        )

        intl_prefs = {**self.prefs, "allow_remote_international": True}
        ok_w, reason_w, meta_w = evaluate_filters(worldwide, intl_prefs)
        self.assertTrue(ok_w, reason_w)
        self.assertEqual(meta_w["modality"], "remoto_internacional")
        self.assertEqual(meta_w["location"], "Remote")
        ok_a, reason_a, _ = evaluate_filters(austin, intl_prefs)
        self.assertFalse(ok_a)
        self.assertIn("Brasil", reason_a)
        self.assertFalse(evaluate_filters(us_only, intl_prefs)[0])

        off_prefs = {**self.prefs, "allow_remote_international": False}
        ok_off, reason_off, meta_off = evaluate_filters(worldwide, off_prefs)
        self.assertTrue(ok_off, reason_off)
        self.assertEqual(meta_off["modality"], "remoto")
        self.assertFalse(evaluate_filters(us_only, off_prefs)[0])

        no_loc = remote("Junior Node.js Engineer", "", worldwide.description)
        self.assertEqual(evaluate_filters(no_loc, intl_prefs)[2]["location"], "Remoto (Internacional)")

    def test_extract_foreign_salary(self) -> None:
        self.assertTrue(extract_salary("Salary: USD 4k - 6k per month"))
        self.assertTrue(extract_salary("Compensation US$ 5,000 monthly"))
        self.assertTrue(extract_salary("Salário: €3.500/mês"))
        self.assertEqual(extract_salary("Salário: 3.500 € por mês"), "3.500 €")
        self.assertTrue(extract_salary("Pay range $4k-$6k"))
        self.assertEqual(extract_salary("R$ 4.000"), "R$ 4.000")

    def test_review_non_tech_titles_stay_rejected(self) -> None:
        for title in (
            "Recrutador Tech - Developer hiring Node.js",
            "Analista de Marketing JavaScript",
            "Designer / Desenvolvedor Front-end",
            "Desenvolvedor de Negócios (Vendas)",
        ):
            job = RawJob(
                source="linkedin",
                title=title,
                company="X",
                is_remote_hint=True,
                description="Vaga remota. Node.js, TypeScript e APIs REST no dia a dia do time.",
            )
            self.assertFalse(evaluate_filters(job, self.prefs)[0], title)

    def test_review_city_context_and_regions(self) -> None:
        def onsite(location: str, description: str) -> RawJob:
            return RawJob(
                source="gupy",
                title="Desenvolvedor Node.js Júnior",
                company="X",
                location=location,
                is_remote_hint=False,
                description=description,
            )

        ok, reason, meta = evaluate_filters(
            onsite("", "Vaga presencial em Santos (Baixada Santista). Node.js e TypeScript."), self.prefs
        )
        self.assertTrue(ok, reason)
        self.assertEqual(meta["modality"], "presencial")
        self.assertFalse(
            evaluate_filters(
                onsite("", "Presencial em Santos Dumont - MG. Empresa com sede em São Paulo. Node.js."), self.prefs
            )[0]
        )
        sj_prefs = {**self.prefs, "allowed_local_cities": ["São José"], "allowed_local_states": ["SC"]}
        self.assertFalse(evaluate_filters(onsite("", "Híbrido em São José dos Campos, SP. Node.js."), sj_prefs)[0])
        no_state = {**self.prefs, "allowed_local_states": []}
        self.assertFalse(evaluate_filters(onsite("", "Presencial em Santos Dumont. Node.js."), no_state)[0])

    def test_review_relevance_parity_backend_node(self) -> None:
        container_job = RawJob(
            source="gupy",
            title="Conferente de Containers",
            company="Porto",
            location="Santos - SP",
            is_remote_hint=False,
            description="Presencial em Santos - SP. Conferência de containers no porto, SQL básico.",
        )
        self.assertFalse(evaluate_filters(container_job, self.prefs)[0])
        apis_job = RawJob(
            source="github",
            title="Analista Jr",
            company="X",
            is_remote_hint=True,
            description="Desenvolvimento de APIs e manutenção de integrações.",
        )
        self.assertTrue(evaluate_filters(apis_job, self.prefs)[0])

    def test_review_portuguese_remote_kept_with_international_on(self) -> None:
        job = RawJob(
            source="linkedin",
            title="Backend Engineer Jr (Node.js)",
            company="X",
            is_remote_hint=True,
            description=(
                "Vaga 100% remota para pessoa dev júnior. O que você vai fazer: criar APIs com Node "
                "and TypeScript, trabalhar com o team de produto. Experience com Docker é diferencial."
            ),
        )
        intl = {**self.prefs, "allow_remote_international": True}
        ok, reason, meta = evaluate_filters(job, intl)
        self.assertTrue(ok, reason)
        self.assertEqual(meta["modality"], "remoto")

    def test_review_github_location_labels(self) -> None:
        job = RawJob(
            source="github",
            title="[Presencial] Desenvolvedor Node.js Júnior",
            company="X",
            labels=["Santos", "SP", "Node.js", "Júnior"],
            description="Atuação presencial com Node.js e TypeScript.",
        )
        ok, reason, meta = evaluate_filters(job, self.prefs)
        self.assertTrue(ok, reason)
        self.assertEqual(meta["modality"], "presencial")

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
