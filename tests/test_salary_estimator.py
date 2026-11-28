"""Testes do estimador salarial transparente (parser, sanitização Gemini, radar local e benchmarks)."""

from __future__ import annotations

import json
import math
import time
import unittest

from job_agent.filters import extract_salary
from job_agent.models import LEVELS
from job_agent.salary_estimator import (
    SalaryRadarIndex,
    estimate_salary,
    load_salary_benchmarks,
    parse_salary,
    sanitize_gemini_salary_estimate,
)
from job_agent.tracks import get_tracks

REQUIRED_SALARY_INFO_KEYS = {
    "source",
    "source_label",
    "ai_provider",
    "is_estimate",
    "currency",
    "period",
    "min",
    "max",
    "display",
    "regime",
    "regime_label",
    "sample_size",
    "explanation",
}


class TestSalaryParserAndFilters(unittest.TestCase):
    def test_rejects_micro_values_and_legacy_db_noise(self) -> None:
        for noisy in ("R$ 14,00", "R$ 72,50", "R$32,94", "R$ 958,76", "R$ 1.033,50", "R$35", "$5", "$80", "$1"):
            self.assertIsNone(parse_salary(noisy, seniority="junior"), msg=noisy)
            self.assertEqual(extract_salary(noisy), "", msg=noisy)

    def test_rejects_benefit_context_and_extracts_real_salary_after_benefits(self) -> None:
        self.assertEqual(extract_salary("VR R$ 1.800 e Plano de saúde"), "")
        self.assertEqual(extract_salary("Auxílio home office R$ 2.000"), "")
        self.assertEqual(extract_salary("Desconto de R$ 1.600 na anuidade"), "")
        self.assertEqual(extract_salary("Bônus anual R$ 3.000"), "")
        self.assertEqual(extract_salary("Diária R$ 200/dia para viagens"), "")
        self.assertEqual(extract_salary("Brands doing $80M-$500M in revenue."), "")
        self.assertIsNone(parse_salary("Brands doing $80M-$500M in revenue."))
        self.assertIsNone(parse_salary("Startup levantou R$ 50 milhões em rodada"))
        unfmt = parse_salary("R$ 8000 - R$ 10000")
        assert unfmt is not None
        self.assertEqual((unfmt.currency, unfmt.min_val, unfmt.max_val), ("BRL", 8000, 10000))

        mixed = "Benefícios: VA R$ 958,76, VR R$ 1.600 e Gympass R$ 200.\nSalário: R$ 5.500 - R$ 7.500 CLT."
        self.assertEqual(extract_salary(mixed), "R$ 5.500 - R$ 7.500")
        parsed = parse_salary(mixed, seniority="pleno")
        assert parsed is not None
        self.assertEqual((parsed.currency, parsed.min_val, parsed.max_val), ("BRL", 5500, 7500))

    def test_allows_internship_floor_above_600_brl(self) -> None:
        parsed = parse_salary("R$ 1.200", seniority="estagio")
        assert parsed is not None
        self.assertEqual((parsed.currency, parsed.min_val, parsed.max_val), ("BRL", 1200, 1200))
        self.assertIsNone(parse_salary("R$ 550", seniority="estagio"))
        self.assertEqual(extract_salary("Bolsa estágio de R$ 1.200 + VT"), "R$ 1.200")

    def test_normalizes_hourly_and_annual_salaries(self) -> None:
        brl_hour = parse_salary("R$ 80/hora", seniority="senior")
        assert brl_hour is not None
        self.assertTrue(brl_hour.was_hourly)
        self.assertEqual((brl_hour.currency, brl_hour.min_val, brl_hour.max_val), ("BRL", 12800, 12800))

        usd_hour = parse_salary("US$ 40 - 50/hour", seniority="senior", modality="remoto_internacional")
        assert usd_hour is not None
        self.assertTrue(usd_hour.was_hourly)
        self.assertEqual((usd_hour.currency, usd_hour.min_val, usd_hour.max_val), ("USD", 6400, 8000))

        # Taxa horária implausível é rejeitada
        self.assertIsNone(parse_salary("R$ 5/hora"))
        self.assertIsNone(parse_salary("R$ 900/hora"))
        self.assertIsNone(parse_salary("$5/hour"))

        # Anual explícito e implícito
        usd_annual_exp = parse_salary("US$ 60,000/ano", modality="remoto_internacional")
        assert usd_annual_exp is not None
        self.assertTrue(usd_annual_exp.was_annual)
        self.assertEqual((usd_annual_exp.currency, usd_annual_exp.min_val), ("USD", 5000))

        usd_annual_imp = parse_salary("US$ 48,000", modality="remoto_internacional")
        assert usd_annual_imp is not None
        self.assertTrue(usd_annual_imp.was_annual)
        self.assertEqual(usd_annual_imp.min_val, 4000)

        brl_annual_imp = parse_salary("R$ 96.000")
        assert brl_annual_imp is not None
        self.assertTrue(brl_annual_imp.was_annual)
        self.assertEqual(brl_annual_imp.min_val, 8000)

        # Mensal explícito acima do corte anual NÃO divide por 12
        brl_monthly_high = parse_salary("R$ 65.000/mês")
        assert brl_monthly_high is not None
        self.assertFalse(brl_monthly_high.was_annual)
        self.assertEqual(brl_monthly_high.min_val, 65000)

    def test_parses_from_min_and_foreign_ranges(self) -> None:
        from_min = parse_salary("A partir de R$ 3.000,00", seniority="junior")
        assert from_min is not None
        self.assertTrue(from_min.is_from_min)
        self.assertEqual((from_min.min_val, from_min.max_val), (3000, 3000))

        usd_range = parse_salary("USD 5.000 - USD 7.083", seniority="pleno")
        assert usd_range is not None
        self.assertEqual((usd_range.currency, usd_range.min_val, usd_range.max_val), ("USD", 5000, 7083))


class TestGeminiSanitization(unittest.TestCase):
    def test_accepts_valid_and_sanitizes_rationale(self) -> None:
        clean = sanitize_gemini_salary_estimate(
            {
                "min": 6000,
                "max": 8500,
                "currency": " brl ",
                "regime": " CLT ",
                "rationale": "<b>Faixa</b> padrão\x00 para pleno " + ("x" * 250),
            }
        )
        assert clean is not None
        self.assertEqual(clean["min"], 6000)
        self.assertEqual(clean["max"], 8500)
        self.assertEqual(clean["currency"], "BRL")
        self.assertEqual(clean["regime"], "clt")
        self.assertNotIn("<b>", clean["rationale"])
        self.assertNotIn("\x00", clean["rationale"])
        self.assertLessEqual(len(clean["rationale"]), 180)

    def test_rejects_malformed_out_of_bounds_and_invalid_regimes(self) -> None:
        invalid_cases = [
            None,
            "R$ 5000",
            {"min": True, "max": 6000, "currency": "BRL", "regime": "clt"},
            {"min": 4000, "max": False, "currency": "BRL", "regime": "clt"},
            {"min": math.nan, "max": 6000, "currency": "BRL", "regime": "clt"},
            {"min": 0, "max": 5000, "currency": "BRL", "regime": "clt"},
            {"min": 6000, "max": 6000, "currency": "BRL", "regime": "clt"},
            {"min": 7000, "max": 5000, "currency": "BRL", "regime": "clt"},
            {"min": 2000, "max": 9000, "currency": "BRL", "regime": "clt"},  # ratio 4.5 > 3.5
            {"min": 500, "max": 1000, "currency": "BRL", "regime": "clt"},  # < 600 BRL
            {"min": 50000, "max": 90000, "currency": "BRL", "regime": "clt"},  # > 80000 BRL
            {"min": 400, "max": 800, "currency": "USD", "regime": "nao_informado"},  # < 500 USD
            {"min": 20000, "max": 35000, "currency": "EUR", "regime": "nao_informado"},  # > 30000 EUR
            {"min": 4000, "max": 6000, "currency": "GBP", "regime": "clt"},
            {"min": 4000, "max": 6000, "currency": "BRL", "regime": "freela"},
        ]
        for raw in invalid_cases:
            self.assertIsNone(sanitize_gemini_salary_estimate(raw), msg=repr(raw))


class TestSalaryLayersAndBenchmarks(unittest.TestCase):
    def test_benchmarks_cover_all_12_tracks_and_levels(self) -> None:
        data = load_salary_benchmarks()
        tracks = data["tracks"]
        self.assertIn("default", tracks)
        self.assertEqual(data["pj_multiplier"], 1.30)
        for track_id in get_tracks():
            self.assertIn(track_id, tracks, msg=f"Faltou benchmark para trilha {track_id}")
            for bucket in ("br", "intl"):
                self.assertIn(bucket, tracks[track_id])
                for lvl in (*LEVELS, "nao_informado"):
                    lo, hi = tracks[track_id][bucket][lvl]
                    self.assertGreater(lo, 0)
                    self.assertGreater(hi, lo)

    def test_reported_always_beats_gemini_and_radar(self) -> None:
        radar = SalaryRadarIndex(
            [
                {"fingerprint": f"fp{i}", "company": f"Emp {i}", "title": f"Dev {i}", "track": "backend-python", "seniority": "pleno", "modality": "remoto", "salary": f"R$ {8000 + i * 500}"}
                for i in range(4)
            ]
        )
        job = {
            "title": "Dev Python Pleno CLT",
            "company": "Acme",
            "track": "backend-python",
            "seniority": "pleno",
            "modality": "remoto",
            "salary": "R$ 9.000 - R$ 11.000",
            "description": "Contratação CLT",
            "analysis_source": "gemini",
            "ai_salary_json": json.dumps(
                {"min": 7000, "max": 9000, "currency": "BRL", "regime": "clt", "rationale": "Estimativa."}
            ),
        }
        info = estimate_salary(job, radar=radar)
        self.assertEqual(set(info.keys()), REQUIRED_SALARY_INFO_KEYS)
        self.assertEqual(info["source"], "reported")
        self.assertEqual(info["source_label"], "Informado na vaga")
        self.assertFalse(info["is_estimate"])
        self.assertEqual((info["min"], info["max"]), (9000, 11000))
        self.assertEqual(info["display"], "R$ 9.000 – R$ 11.000")
        self.assertEqual(info["regime"], "clt")
        self.assertEqual(info["regime_label"], "CLT")

    def test_legacy_noise_in_salary_falls_back_to_estimate_without_polluting_radar(self) -> None:
        radar = SalaryRadarIndex(
            [
                {"fingerprint": f"noise{i}", "company": f"E{i}", "title": f"T{i}", "track": "backend-node", "seniority": "junior", "modality": "remoto", "salary": noisy}
                for i, noisy in enumerate(("R$ 14,00", "R$ 72,50", "R$ 958,76", "$5", "$80"))
            ]
        )
        job = {
            "title": "Dev Node Júnior",
            "company": "Startup",
            "track": "backend-node",
            "seniority": "junior",
            "modality": "remoto",
            "salary": "R$ 14,00",
            "description": "APIs em Node.js e TypeScript.",
            "analysis_source": "heuristic",
        }
        info = estimate_salary(job, radar=radar)
        self.assertEqual(info["source"], "local_benchmark")
        self.assertTrue(info["is_estimate"])
        self.assertEqual(job["salary"], "R$ 14,00")  # não muta campo bruto

    def test_gemini_beats_local_radar_and_falls_back_when_invalid(self) -> None:
        radar = SalaryRadarIndex(
            [
                {"fingerprint": f"r{i}", "company": f"C{i}", "title": f"Dev {i}", "track": "backend-python", "seniority": "pleno", "modality": "remoto", "salary": f"R$ {8000 + i * 1000}"}
                for i in range(3)
            ]
        )
        job_ok = {
            "title": "Dev Python Pleno",
            "company": "Beta",
            "track": "backend-python",
            "seniority": "pleno",
            "modality": "remoto",
            "salary": "",
            "description": "FastAPI e PostgreSQL.",
            "analysis_source": "gemini",
            "ai_salary_json": json.dumps(
                {"min": 9500, "max": 12500, "currency": "BRL", "regime": "pj", "rationale": "Vaga PJ com cloud."}
            ),
        }
        info = estimate_salary(job_ok, radar=radar)
        self.assertEqual(info["source"], "ai")
        self.assertEqual(info["ai_provider"], "gemini_api")
        self.assertEqual(info["source_label"], "Estimativa Gemini")
        self.assertTrue(info["is_estimate"])
        self.assertEqual((info["min"], info["max"]), (9500, 12500))
        self.assertEqual(info["regime"], "pj")
        self.assertEqual(info["regime_label"], "PJ")

        # Gemini com estimativa inválida cai para local_radar
        job_bad = {**job_ok, "ai_salary_json": json.dumps({"min": 100, "max": 90000, "currency": "BRL", "regime": "clt"})}
        fallback = estimate_salary(job_bad, radar=radar)
        self.assertEqual(fallback["source"], "local_radar")
        self.assertEqual(fallback["sample_size"], 3)

    def test_local_radar_deduplication_currency_isolation_and_min_width(self) -> None:
        # 3 cópias da mesma vaga (empresa+título+faixa) com fingerprints distintos contam como 1 amostra
        dups = [
            {"fingerprint": f"fp{i}", "company": "Mesma Empresa", "title": "Dev Node Júnior", "track": "backend-node", "seniority": "junior", "modality": "remoto", "salary": "R$ 5.000"}
            for i in range(3)
        ]
        radar_dups = SalaryRadarIndex(dups)
        job = {"title": "Dev Node", "company": "Outra", "track": "backend-node", "seniority": "junior", "modality": "remoto", "salary": "", "description": ""}
        self.assertEqual(estimate_salary(job, radar=radar_dups)["source"], "local_benchmark")

        # 3 amostras distintas com MESMO valor R$ 5.000 garantem largura mínima >= 15% e múltiplos de 100
        same_val = [
            {"fingerprint": f"s{i}", "company": f"Emp {i}", "title": f"Dev {i}", "track": "backend-node", "seniority": "junior", "modality": "remoto", "salary": "R$ 5.000"}
            for i in range(3)
        ]
        # Amostras USD na mesma trilha/nível NÃO podem misturar com BRL
        usd_samples = [
            {"fingerprint": f"u{i}", "company": f"US {i}", "title": f"Eng {i}", "track": "backend-node", "seniority": "junior", "modality": "remoto_internacional", "salary": "US$ 3.000"}
            for i in range(3)
        ]
        radar = SalaryRadarIndex(same_val + usd_samples)

        br_info = estimate_salary(job, radar=radar)
        self.assertEqual(br_info["source"], "local_radar")
        self.assertEqual(br_info["currency"], "BRL")
        self.assertEqual(br_info["sample_size"], 3)
        self.assertEqual(br_info["min"] % 100, 0)
        self.assertEqual(br_info["max"] % 100, 0)
        self.assertGreaterEqual((br_info["max"] - br_info["min"]) / br_info["min"], 0.15)

        intl_job = {**job, "modality": "remoto_internacional"}
        intl_info = estimate_salary(intl_job, radar=radar)
        self.assertEqual(intl_info["source"], "local_radar")
        self.assertEqual(intl_info["currency"], "USD")
        self.assertEqual(intl_info["sample_size"], 3)
        self.assertEqual(intl_info["min"] % 50, 0)
        self.assertEqual(intl_info["max"] % 50, 0)
        self.assertGreaterEqual((intl_info["max"] - intl_info["min"]) / intl_info["min"], 0.15)

    def test_benchmark_pj_multiplier_and_missing_metadata_explanations(self) -> None:
        base_clt = estimate_salary(
            {"title": "Dev Python Pleno", "track": "backend-python", "seniority": "pleno", "modality": "remoto", "salary": "", "description": "Regime CLT"}
        )
        base_pj = estimate_salary(
            {"title": "Dev Python Pleno PJ", "track": "backend-python", "seniority": "pleno", "modality": "remoto", "salary": "", "description": "Contratação PJ"}
        )
        self.assertEqual(base_clt["source"], "local_benchmark")
        self.assertEqual(base_pj["regime"], "pj")
        self.assertGreater(base_pj["min"], base_clt["min"])
        self.assertIn("PJ", base_pj["explanation"])

        # Nunca aplica multiplicador PJ em estágio
        estagio_with_pj_word = estimate_salary(
            {"title": "Estágio Python", "track": "backend-python", "seniority": "estagio", "modality": "remoto", "salary": "", "description": "Trabalha com time PJ"}
        )
        estagio_clean = estimate_salary(
            {"title": "Estágio Python", "track": "backend-python", "seniority": "estagio", "modality": "remoto", "salary": "", "description": "Bolsa"}
        )
        self.assertEqual(estagio_with_pj_word["regime"], "estagio")
        self.assertEqual(estagio_with_pj_word["min"], estagio_clean["min"])
        self.assertEqual(estagio_with_pj_word["max"], estagio_clean["max"])

        # Avisa claramente quando senioridade ou trilha não foram informadas
        no_level = estimate_salary(
            {"title": "Dev Python", "track": "backend-python", "seniority": "nao_informado", "modality": "remoto", "salary": "", "description": ""}
        )
        self.assertIn("senioridade não informada", no_level["explanation"].lower())

        no_track = estimate_salary(
            {"title": "Dev", "track": "", "seniority": "junior", "modality": "remoto", "salary": "", "description": ""}
        )
        self.assertIn("trilha não identificada", no_track["explanation"].lower())

        neither = estimate_salary(
            {"title": "Dev", "track": "", "seniority": "nao_informado", "modality": "remoto", "salary": "", "description": ""}
        )
        self.assertIn("trilha e senioridade não informadas", neither["explanation"].lower())


def _job(**overrides: object) -> dict:
    base = {
        "title": "Dev Python",
        "company": "Acme",
        "track": "backend-python",
        "seniority": "pleno",
        "modality": "remoto",
        "salary": "",
        "description": "",
    }
    base.update(overrides)
    return base


class TestSalaryHardeningRegressions(unittest.TestCase):
    """Regressões da validação de Segurança/QA da Estimativa Salarial."""

    def test_long_digit_runs_are_linear_redos(self) -> None:
        payloads = (
            "1" * 50000,
            "9" * 20000 + " USD",
            "1" * 20000 + " €",
            "1.000" * 10000 + " EUR",
            "R$ " + " " * 30000 + "x",
        )
        for payload in payloads:
            start = time.perf_counter()
            self.assertIsNone(parse_salary(payload))
            self.assertEqual(extract_salary(payload), "")
            estimate_salary(_job(description=payload))
            self.assertLess(time.perf_counter() - start, 0.5, msg=payload[:20])
        # Formatos legítimos continuam casando depois das bordas (?<!\d)/(?!\d)
        self.assertEqual(extract_salary("Salário: 3.500 € por mês"), "3.500 €")
        self.assertEqual(extract_salary("4000 - 6000 EUR"), "4000 - 6000 EUR")
        self.assertEqual(extract_salary("R$ 1.000.000"), "R$ 1.000.000")

    def test_giant_or_non_finite_gemini_numbers_are_rejected(self) -> None:
        giant = 10**400
        for bad in (giant, -giant, float("inf"), float("nan")):
            self.assertIsNone(
                sanitize_gemini_salary_estimate({"min": 5000, "max": bad, "currency": "BRL"})
            )
            self.assertIsNone(
                sanitize_gemini_salary_estimate({"min": bad, "max": 9000, "currency": "BRL"})
            )

    def test_rationale_strips_invisible_format_chars(self) -> None:
        clean = sanitize_gemini_salary_estimate(
            {"min": 5000, "max": 8000, "currency": "BRL", "rationale": "Pleno‮ BR​ ok"}
        )
        assert clean is not None
        self.assertEqual(clean["rationale"], "Pleno BR ok")

    def test_description_numbers_without_salary_context_are_not_reported(self) -> None:
        for text in (
            "Nossa plataforma atende 20k-40k usuários ativos por dia.",
            "Empresa fatura R$ 50.000 por mês com SaaS.",
            "Orçamento de R$ 3.000 para cursos e certificações.",
        ):
            info = estimate_salary(_job(description=text))
            self.assertTrue(info["source"].startswith("local_"), msg=(text, info))
            self.assertTrue(info["is_estimate"])
            self.assertEqual(extract_salary(text, require_context=True), "", msg=text)

    def test_description_salary_with_context_is_reported(self) -> None:
        info = estimate_salary(_job(description="Benefícios ótimos. Salário: R$ 6.000 a R$ 8.000 CLT."))
        self.assertEqual(info["source"], "reported")
        self.assertEqual((info["min"], info["max"]), (6000, 8000))
        heading = estimate_salary(
            _job(description="### Faixa salarial\n\nR$ 7.000 – R$ 9.000\n\n### Benefícios")
        )
        self.assertEqual(heading["source"], "reported")
        self.assertEqual(
            extract_salary("Remuneração: R$ 5.000 + VR R$ 800", require_context=True), "R$ 5.000"
        )

    def test_salary_as_first_list_item_under_section_heading(self) -> None:
        for text in (
            "Remuneração e benefícios:\n• R$ 6.000\n• Plano de saúde",
            "## Remuneração\n- R$ 6.000",
            "Ganho mensal de R$ 6.000",
        ):
            info = estimate_salary(_job(description=text))
            self.assertEqual(info["source"], "reported", msg=text)
            self.assertEqual(info["min"], 6000)
        for text in (
            "Benefícios:\n• R$ 3.000 para cursos",
            "• Salário competitivo\n• R$ 3.000 de orçamento para cursos",
        ):
            self.assertTrue(estimate_salary(_job(description=text))["is_estimate"], msg=text)

    def test_rationale_with_many_angle_brackets_is_fast(self) -> None:
        start = time.perf_counter()
        clean = sanitize_gemini_salary_estimate(
            {"min": 5000, "max": 9000, "currency": "BRL", "rationale": "<" * 200000}
        )
        self.assertLess(time.perf_counter() - start, 0.2)
        assert clean is not None
        self.assertLessEqual(len(clean["rationale"]), 180)

    def test_internship_bolsa_auxilio_is_reported(self) -> None:
        for salary, expected in (
            ("Bolsa-auxílio: R$ 1.800", 1800),
            ("Bolsa auxílio de R$ 2.000 + VT", 2000),
        ):
            info = estimate_salary(_job(seniority="estagio", salary=salary))
            self.assertEqual(info["source"], "reported", msg=salary)
            self.assertEqual(info["min"], expected)
            self.assertEqual(extract_salary(salary), f"R$ {expected // 1000}.{expected % 1000:03d}")
        # "auxílio" sozinho continua sendo benefício
        self.assertIsNone(parse_salary("Auxílio home office R$ 1.500"))

    def test_meal_card_brands_are_benefits(self) -> None:
        for text in ("Ticket alimentação R$ 1.600", "Alelo R$ 1.500", "Sodexo R$ 1.700", "Pluxee R$ 1.900"):
            self.assertIsNone(parse_salary(text), msg=text)
            self.assertEqual(extract_salary(text), "", msg=text)

    def test_converted_values_show_original_and_monthly(self) -> None:
        hourly = estimate_salary(
            _job(description="Valor de referência: R$ 72,50 por hora de serviço.", seniority="junior")
        )
        self.assertEqual(hourly["source"], "reported")
        self.assertEqual(hourly["display"], "R$ 72,50/h (~R$ 11.600/mês)")
        self.assertEqual((hourly["min"], hourly["max"]), (11600, 11600))

        annual = estimate_salary(_job(salary="US$ 60,000/ano", modality="remoto_internacional"))
        self.assertEqual(annual["display"], "US$ 60.000/ano (~US$ 5.000/mês)")
        self.assertEqual(annual["min"], 5000)

        plain = estimate_salary(_job(salary="R$ 6.000"))
        self.assertEqual(plain["display"], "R$ 6.000")

        # Radar continua usando o valor mensal convertido
        radar = SalaryRadarIndex(
            [
                {"fingerprint": f"h{i}", "company": f"E{i}", "title": f"T{i}", "track": "backend-python",
                 "seniority": "pleno", "modality": "remoto", "salary": f"R$ {50 + i * 5}/hora"}
                for i in range(3)
            ]
        )
        hit = radar.lookup(track="backend-python", seniority="pleno", modality="remoto", currency="BRL")
        assert hit is not None
        self.assertGreaterEqual(hit[0], 8000)

    def test_gemini_currency_must_match_modality(self) -> None:
        usd_estimate = json.dumps({"min": 3000, "max": 5000, "currency": "USD", "regime": "pj"})
        br_job = _job(analysis_source="gemini", ai_salary_json=usd_estimate)
        self.assertNotEqual(estimate_salary(br_job)["source"], "ai")
        intl_job = _job(
            analysis_source="gemini", ai_salary_json=usd_estimate, modality="remoto_internacional"
        )
        self.assertEqual(estimate_salary(intl_job)["source"], "ai")
        brl_estimate = json.dumps({"min": 6000, "max": 9000, "currency": "BRL"})
        self.assertNotEqual(
            estimate_salary(
                _job(analysis_source="gemini", ai_salary_json=brl_estimate, modality="remoto_internacional")
            )["source"],
            "ai",
        )


if __name__ == "__main__":
    unittest.main()
