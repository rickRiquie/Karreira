"""Sinais de alerta (Fase A): cada regra com casos positivos e negativos em PT-BR, sem IA nem rede."""

from __future__ import annotations

import time
import unittest
from datetime import date

from job_agent.red_flags import (
    EVIDENCE_MAX_CHARS,
    EXCESS_STACK_MIN_TAGS,
    INTERN_ATTENTION_YEARS,
    INTERN_STRONG_YEARS,
    JUNIOR_ATTENTION_YEARS,
    JUNIOR_STRONG_YEARS,
    OLD_JOB_ATTENTION_DAYS,
    OLD_JOB_STRONG_DAYS,
    RED_FLAG_LABELS,
    RED_FLAG_RULES,
    RED_FLAGS_MAX_CHARS,
    RED_FLAGS_MAX_ITEMS,
    REPOST_MIN_GAP_DAYS,
    _fold,
    clear_red_flags_cache,
    build_repost_index,
    detect_red_flags,
    parse_published_age_days,
)

TODAY = date(2026, 11, 29)
NOT_REPORTED = {"source": "local_benchmark"}
REPORTED = {"source": "reported"}


def job(description: str = "", **fields) -> dict:
    base = {
        "title": "Desenvolvedor Python",
        "company": "Acme",
        "description": description,
        "seniority": "pleno",
        "tags": [],
        "salary": "",
        "published_at": "",
        "source": "gupy",
        "fingerprint": "fp-atual",
        "created_at": "2026-11-29T10:00:00+00:00",
    }
    base.update(fields)
    return base


def flags(description: str = "", *, salary_info=NOT_REPORTED, repost_index=None, **fields) -> dict:
    return detect_red_flags(job(description, **fields), salary_info=salary_info, repost_index=repost_index, today=TODAY)


def rule(description: str = "", rule_id: str = "", **kw) -> dict | None:
    return next((f for f in flags(description, **kw)["items"] if f["id"] == rule_id), None)


class RuleAssertions(unittest.TestCase):
    RULE = ""

    def assertFlag(self, description: str = "", severity: str | None = None, **kw) -> dict:
        found = rule(description, self.RULE, **kw)
        self.assertIsNotNone(found, f"{self.RULE} deveria disparar: {description!r} {kw}")
        if severity:
            self.assertEqual(found["severity"], severity, description)
        ev = found["evidence"]
        self.assertTrue(ev["text"])
        self.assertLessEqual(len(ev["text"]), EVIDENCE_MAX_CHARS)
        self.assertEqual(found["label"], RED_FLAG_LABELS[self.RULE])
        self.assertEqual(found["origin"], "local")
        return found

    def assertNoFlag(self, description: str = "", **kw) -> None:
        found = rule(description, self.RULE, **kw)
        self.assertIsNone(found, f"{self.RULE} NÃO deveria disparar: {description!r} → {found}")

    def highlighted(self, found: dict) -> str:
        ev = found["evidence"]
        return ev["text"][ev["match_start"] : ev["match_end"]]


class TestPjComCaraDeClt(RuleAssertions):
    RULE = "pj_com_cara_de_clt"

    def test_positive(self) -> None:
        f = self.assertFlag("Contratação PJ. Horário das 9h às 18h.", "attention")
        self.assertEqual(f["message"], "A vaga é PJ, mas pede horário fixo, que é uma característica de CLT.")
        self.assertFlag("Modelo PJ com dedicação exclusiva ao projeto.", "attention")
        self.assertFlag("Contrato PJ, subordinado ao gerente de TI.", "attention")
        f = self.assertFlag("Vaga PJ. Segunda a sexta, das 8h às 17h, com dedicação exclusiva.", "strong")
        self.assertIn("que são características de CLT", f["message"])
        f = self.assertFlag("Pessoa jurídica. É preciso bater ponto todos os dias.", "strong")
        self.assertEqual(self.highlighted(f), "bater ponto")

    def test_negative(self) -> None:
        self.assertNoFlag("Contratação CLT ou PJ, das 9h às 18h.")  # detect_regime → nao_informado
        self.assertNoFlag("Contratação PJ com horário flexível.")
        self.assertNoFlag("Experiência com PJe (processo judicial eletrônico), das 9h às 18h.")
        self.assertNoFlag("Contratação PJ. Acesso exclusivo e desconto exclusivo em cursos.")
        self.assertNoFlag("Contratação PJ. Clube de descontos com exclusividade para parceiros.")
        self.assertNoFlag("Contratação PJ, sem exclusividade e sem horário fixo.")
        self.assertNoFlag("Contratação CLT, das 9h às 18h, com controle de ponto.")


class TestSalarioACombinar(RuleAssertions):
    RULE = "salario_a_combinar"

    def test_positive(self) -> None:
        f = self.assertFlag(salary="A combinar", severity="attention")
        self.assertEqual(f["evidence"]["field"], "salary")
        self.assertEqual(f["message"], "A vaga não informa salário e diz 'A combinar'.")
        self.assertFlag("Remuneração compatível com o mercado.", "attention")
        self.assertFlag("Oferecemos salário competitivo e plano de saúde.", "attention")
        self.assertFlag("Salário: a negociar.", "attention")
        self.assertFlag("Faixa salarial de acordo com a experiência.", "attention")

    def test_negative(self) -> None:
        self.assertNoFlag("Vaga de back-end com Python e Django.")  # ausência simples não vira alerta
        self.assertNoFlag("Salário de R$ 5.000 a R$ 7.000, negociável.", salary_info=REPORTED)
        self.assertNoFlag("Salário a combinar.", salary_info=REPORTED)
        self.assertNoFlag("Atividades de acordo com a experiência do time.")
        self.assertNoFlag("Prazos a combinar com o cliente.")

    def test_never_strong(self) -> None:
        f = rule("Salário a combinar. Remuneração compatível com o mercado.", self.RULE)
        self.assertEqual(f["severity"], "attention")


class TestSenioridadeIncoerente(RuleAssertions):
    RULE = "senioridade_incoerente"

    def test_positive(self) -> None:
        f = self.assertFlag(f"Requisitos: {JUNIOR_STRONG_YEARS} anos de experiência com Python.", "strong",
                            seniority="junior")
        self.assertEqual(f["message"], f"A vaga é Júnior e pede {JUNIOR_STRONG_YEARS}+ anos de experiência.")
        self.assertEqual(self.highlighted(f), f"{JUNIOR_STRONG_YEARS} anos de experiência")
        self.assertFlag(f"Mínimo de {JUNIOR_ATTENTION_YEARS} anos de experiência.", "attention", seniority="junior")
        self.assertFlag(f"Pede {INTERN_ATTENTION_YEARS} ano de experiência em suporte.", "attention",
                        seniority="estagio")
        self.assertFlag(f"Experiência de {INTERN_STRONG_YEARS} anos com React.", "strong", seniority="estagio")
        self.assertFlag("Requisitos: 6+ years of experience with Go.", "strong", seniority="junior")

    def test_negative(self) -> None:
        self.assertNoFlag("Empresa com 5 anos de mercado. Buscamos júnior.", seniority="junior")
        self.assertNoFlag("5 anos de experiência é um diferencial.", seniority="junior")
        self.assertNoFlag("Desejável 5 anos de experiência com Python.", seniority="junior")
        self.assertNoFlag("Requisitos: 5 anos de experiência com Python.", seniority="pleno")
        self.assertNoFlag("Requisitos: 5 anos de experiência com Python.", seniority="senior")
        self.assertNoFlag(f"Requisitos: {JUNIOR_ATTENTION_YEARS - 1} anos de experiência.", seniority="junior")


class TestExcessoDeStacks(RuleAssertions):
    RULE = "excesso_de_stacks"

    def test_positive(self) -> None:
        tags = [f"Tech{i}" for i in range(EXCESS_STACK_MIN_TAGS)]
        f = self.assertFlag(tags=tags, severity="attention")
        self.assertEqual(f["message"],
                         f"A vaga cita {EXCESS_STACK_MIN_TAGS} competências diferentes do seu mapa de trilhas.")
        self.assertEqual(f["evidence"], {"field": "tags", "text": ", ".join(tags[:10]),
                                         "match_start": None, "match_end": None})
        self.assertFlag(tags=[f"t{i}" for i in range(26)])
        self.assertFlag(tags=tuple(f"t{i}" for i in range(EXCESS_STACK_MIN_TAGS + 1)))

    def test_negative(self) -> None:
        self.assertNoFlag(tags=[f"t{i}" for i in range(18)])
        self.assertNoFlag(tags=["Python"] * 30)  # repetidas contam uma vez
        self.assertNoFlag(tags="python, django")
        self.assertNoFlag(tags=None)


class TestPagamentoAntecipado(RuleAssertions):
    RULE = "pagamento_antecipado"

    def test_positive(self) -> None:
        f = self.assertFlag("Há uma taxa de inscrição de R$ 50.", "strong")
        self.assertEqual(f["message"], "A vaga pede pagamento do candidato: 'taxa de inscrição'.")
        self.assertFlag("O candidato precisa pagar o curso de formação antes de começar.", "strong")
        self.assertFlag("Faça um Pix de R$ 30 para garantir a vaga.", "strong")
        self.assertFlag("Curso obrigatório pago para todos os candidatos.", "strong")
        self.assertFlag("O candidato deve adquirir o kit de trabalho.", "strong")

    def test_negative(self) -> None:
        self.assertNoFlag("Não cobramos taxa de inscrição.")
        self.assertNoFlag("Oferecemos auxílio para pagar o curso de inglês.")
        self.assertNoFlag("Bolsa de estudos: pagamos seu curso de pós-graduação.")
        self.assertNoFlag("Curso gratuito, custeado pela empresa.")
        self.assertNoFlag("Experiência com integração de Pix e boletos.")
        self.assertNoFlag("Reembolso de taxa de matrícula em cursos.")


class TestDadosSensiveis(RuleAssertions):
    RULE = "dados_sensiveis_antecipados"

    def test_positive(self) -> None:
        f = self.assertFlag("Envie seu currículo junto com CPF e RG para análise.", "strong")
        self.assertEqual(f["message"], "A vaga pede CPF e RG antes da entrevista.")
        self.assertEqual(self.highlighted(f), "CPF")
        self.assertFlag("Informe seus dados bancários no formulário.", "strong")
        self.assertFlag("Mande uma foto e a data de nascimento.", "attention")
        self.assertFlag("Anexe a CNH ao currículo.", "strong")
        self.assertFlag("Coloque seu estado civil no currículo.", "attention")

    def test_negative(self) -> None:
        self.assertNoFlag("Não envie foto no currículo.")
        self.assertNoFlag("Currículo sem foto, por favor envie em PDF.")
        self.assertNoFlag("Na admissão, envie CPF e RG.")
        self.assertNoFlag("Após a contratação, informe sua conta bancária.")
        self.assertNoFlag("Fintech: validação de CPF e API de dados bancários.")
        self.assertNoFlag("Documentos admissionais: CPF, RG e CNH.")


class TestContatoInformal(RuleAssertions):
    RULE = "contato_informal"

    def test_positive(self) -> None:
        f = self.assertFlag("Mande seu currículo pelo WhatsApp.", "attention")
        self.assertEqual(f["message"], "A candidatura é por WhatsApp, não por canal da empresa.")
        f = self.assertFlag("Envie o currículo para recrutamento.acme@gmail.com", "attention")
        self.assertEqual(f["message"], "A candidatura é por e-mail pessoal (gmail.com), não por canal da empresa.")
        self.assertEqual(self.highlighted(f), "recrutamento.acme@gmail.com")
        self.assertFlag("Currículos para (11) 98765-4321.", "attention")
        self.assertFlag("Candidate-se pelo zap.")
        self.assertFlag("Envie seu CV: vagas@hotmail.com.br")

    def test_negative(self) -> None:
        self.assertNoFlag("Envie o currículo para rh@acme.com.br")
        self.assertNoFlag("Oferecemos suporte via WhatsApp aos clientes.")
        self.assertNoFlag("Candidatura pela Gupy. Dúvidas: fulano@gmail.com")
        self.assertNoFlag("Integração com a API do WhatsApp Business.")


class TestVagaAntiga(RuleAssertions):
    RULE = "vaga_antiga"

    def test_positive(self) -> None:
        f = self.assertFlag(published_at="2026-10-30", severity="attention")
        self.assertEqual(f["message"], f"Publicada há cerca de {OLD_JOB_ATTENTION_DAYS} dias, segundo a fonte.")
        self.assertEqual(f["evidence"]["field"], "published_at")
        self.assertFlag(published_at="2026-07-01T10:00:00Z", severity="strong")
        self.assertFlag(published_at="Publicada há 2 meses", severity="attention")
        self.assertFlag(published_at=f"há {OLD_JOB_STRONG_DAYS} dias", severity="strong")
        self.assertFlag(published_at="Publicada em 15/12", severity="strong")  # ano anterior

    def test_negative(self) -> None:
        self.assertNoFlag(published_at="")
        self.assertNoFlag(published_at="Atualizada Ontem")
        self.assertNoFlag(published_at="data desconhecida")
        self.assertNoFlag(published_at="2026-11-20")
        self.assertNoFlag(published_at="2027-03-01")  # futuro: sem chute
        self.assertNoFlag(published_at=None)

    def test_evidence_shows_readable_date_with_coherent_offsets(self) -> None:
        f = rule(published_at="2026-08-25T23:59:59Z", rule_id=self.RULE)
        ev = f["evidence"]
        self.assertEqual(ev["text"], "Publicada em 25/08/2026, há 96 dias, segundo a fonte.")
        self.assertEqual(ev["text"][ev["match_start"] : ev["match_end"]], "25/08/2026")
        self.assertNotIn("T23", ev["text"])
        f = rule(published_at="Publicada em 15/12", rule_id=self.RULE)
        self.assertEqual(f["evidence"]["text"], "Publicada em 15/12/2025, há 349 dias, segundo a fonte.")
        f = rule(published_at="Publicada\nhá 2 meses", rule_id=self.RULE)
        ev = f["evidence"]
        self.assertEqual(ev["text"], "Fonte: “Publicada há 2 meses” (cerca de 60 dias).")
        self.assertEqual(ev["text"][ev["match_start"] : ev["match_end"]], "Publicada há 2 meses")
        self.assertLessEqual(len(rule(published_at="há 99 dias " + "x" * 300, rule_id=self.RULE)["evidence"]["text"]),
                             EVIDENCE_MAX_CHARS)

    def test_parse_published_age_days(self) -> None:
        cases = {
            "2026-11-28T08:00:00Z": 1, "2026-11-01": 28, "Publicada em 20/11": 9, "Publicada Ontem": 1,
            "Publicada hoje": 0, "há 3 semanas": 21, "Publicada há 2 meses": 60, "há um mês": 30,
            "29/11/2025": 365, "há 5 horas": 0, "3 days ago": 3, "": None, "31/02": None, "abc": None,
        }
        for raw, expected in cases.items():
            self.assertEqual(parse_published_age_days(raw, TODAY), expected, raw)

    def test_dd_mm_without_year_across_new_year(self) -> None:
        jan = date(2027, 1, 5)
        self.assertEqual(parse_published_age_days("Publicada em 28/12", jan), 8)
        self.assertEqual(parse_published_age_days("Publicada em 05/01", jan), 0)
        self.assertEqual(parse_published_age_days("Publicada em 06/01", jan), 364)
        self.assertGreaterEqual(parse_published_age_days("Publicada em 31/12", date(2026, 12, 30)), 0)


class TestPossivelRepublicacao(RuleAssertions):
    RULE = "possivel_republicacao"

    def _index(self, *rows):
        return build_repost_index(rows)

    def _row(self, created, **kw):
        base = {"id": 1, "source": "gupy", "company": "Acme", "title": "Desenvolvedor Python",
                "fingerprint": "fp-antiga", "created_at": created}
        base.update(kw)
        return base

    def test_positive(self) -> None:
        idx = self._index(self._row("2026-11-01T09:00:00+00:00"))
        f = self.assertFlag(repost_index=idx, severity="attention")
        self.assertEqual(f["message"], "Uma vaga igual desta fonte já tinha sido salva em 01/11/2026.")
        self.assertEqual(f["evidence"]["field"], "history")
        self.assertIn("01/11/2026", f["evidence"]["text"])
        idx = self._index(self._row("2026-11-15T10:00:00+00:00", company="ACME", title="desenvolvedor  python"))
        self.assertFlag(repost_index=idx)  # exatamente REPOST_MIN_GAP_DAYS, normalizado
        idx = self._index(self._row("2026-09-01T00:00:00Z"), self._row("2026-10-01T00:00:00Z", fingerprint="fp-2"))
        self.assertIn("01/09/2026", self.assertFlag(repost_index=idx)["message"])

    def test_negative(self) -> None:
        self.assertNoFlag(repost_index=self._index(self._row("2026-11-01T09:00:00Z", source="linkedin")))
        self.assertNoFlag(repost_index=self._index(self._row("2026-11-20T09:00:00Z")))  # < 14 dias
        self.assertNoFlag(repost_index=self._index(self._row("2026-11-01T09:00:00Z", fingerprint="fp-atual")))
        anon = self._index(self._row("2026-10-01T09:00:00Z", company="Confidencial"))
        self.assertNoFlag(repost_index=anon, company="Confidencial")
        anon = self._index(self._row("2026-10-01T09:00:00Z", company="Não informada"))
        self.assertNoFlag(repost_index=anon, company="Não informada")
        self.assertNoFlag(repost_index=None)

    def test_gap_constant(self) -> None:
        self.assertEqual(REPOST_MIN_GAP_DAYS, 14)


class TestComissaoSemFixo(RuleAssertions):
    RULE = "comissao_sem_fixo"

    def test_positive(self) -> None:
        f = self.assertFlag("Remuneração 100% comissão sobre vendas.", "strong")
        self.assertEqual(f["message"], "A remuneração é só comissão: '100% comissão'.")
        self.assertFlag("Ganhos apenas por comissão.", "strong")
        self.assertFlag("Vaga sem salário fixo, ganhos por performance.", "strong")
        f = self.assertFlag("Ganhos por comissão nas vendas.", "attention")
        self.assertEqual(f["message"], "A vaga cita comissão e não informa salário fixo.")
        self.assertFlag("Remuneração: comissionamento atrativo.", "attention")

    def test_negative(self) -> None:
        self.assertNoFlag("Salário fixo de R$ 3.000 + comissão sobre vendas.", salary_info=REPORTED)
        self.assertNoFlag("Participe da comissão de formatura.")
        self.assertNoFlag("Integrante da comissão interna de prevenção.")
        self.assertNoFlag("Não é 100% comissão: há salário fixo.")
        self.assertNoFlag("Trabalho sem horário fixo.")


class TestSentenceNegation(unittest.TestCase):
    """Negações de frase (QA da Robin): não podem disparar; o controle positivo continua disparando."""

    def assertNone(self, text: str, rule_id: str) -> None:
        self.assertIsNone(rule(text, rule_id), text)

    def assertSome(self, text: str, rule_id: str) -> None:
        self.assertIsNotNone(rule(text, rule_id), text)

    def test_pj_exclusividade_negada(self) -> None:
        pj = "pj_com_cara_de_clt"
        self.assertNone("Contratação PJ. Não há exigência de exclusividade. O prestador poderá atender outros "
                        "clientes", pj)  # vaga #2
        self.assertNone("Contrato PJ. Não há exigência de exclusividade.", pj)
        self.assertNone("Contrato PJ. Não existe qualquer exigência de dedicação exclusiva.", pj)
        self.assertNone("Contrato PJ, sem exigência de dedicação exclusiva.", pj)
        self.assertNone("Contrato PJ. Dispensa dedicação exclusiva.", pj)
        self.assertNone("Contrato PJ. Não é necessário bater ponto.", pj)
        self.assertSome("Contrato PJ. Exigimos dedicação exclusiva.", pj)
        self.assertSome("Contrato PJ. Não há plano de saúde. Exigimos dedicação exclusiva.", pj)  # outra frase
        self.assertSome("Contrato PJ. Não há vale-refeição, mas exigimos dedicação exclusiva.", pj)

    def test_dados_sensiveis_negados(self) -> None:
        ds = "dados_sensiveis_antecipados"
        self.assertNone("Não pedimos que você envie foto.", ds)
        self.assertNone("Não solicitamos foto, CPF ou RG no currículo.", ds)
        self.assertNone("Não é necessário enviar CPF junto com o currículo.", ds)
        self.assertSome("Pedimos que você envie foto.", ds)
        self.assertSome("Não é necessário experiência, envie CPF junto com o currículo.", ds)
        self.assertSome("Não esqueça de enviar o CPF junto com o currículo.", ds)

    def test_other_rules_with_phrase_negation(self) -> None:
        self.assertNone("Não existe qualquer cobrança de taxa de inscrição.", "pagamento_antecipado")
        self.assertSome("Existe uma taxa de inscrição.", "pagamento_antecipado")
        self.assertNone("Não é 100% comissão.", "comissao_sem_fixo")
        self.assertSome("Remuneração 100% comissão.", "comissao_sem_fixo")
        self.assertNone("Não aceitamos currículo pelo WhatsApp. Mande seu currículo pelo nosso site.", "contato_informal")
        self.assertSome("Mande seu currículo pelo WhatsApp.", "contato_informal")


class TestStacksOverlap(unittest.TestCase):
    TAGS_176 = ['TypeScript', 'APIs REST', 'AWS', 'Segurança / OWASP / Controle de Acesso', 'MySQL / SQL',
                'Zoho / Deluge / Integrações', 'Python', 'IA Aplicada / LLMs', 'CI/CD (GitHub Actions)',
                'React / Front-end', 'SQL', 'Nuvem (AWS / Azure / GCP)', 'CI/CD', 'LLMs', 'RAG',
                'APIs de LLM (OpenAI / Gemini / Claude)', 'LangChain / LlamaIndex', 'Agentes e tool calling', 'MCP',
                'Avaliação de LLMs (evals)', 'IA generativa', 'Node.js / TypeScript']
    TEXT_176 = ("Forward Deployed AI Engineer. APIs REST, autenticação e integração entre sistemas. Garantir "
                "segurança e privacidade: controle de acesso. Python, TypeScript, Node.js, React, MySQL, AWS, "
                "CI/CD com GitHub Actions, LLMs, RAG, LangChain, MCP, evals e agentes com tool calling.")

    def test_vaga_176_nao_dispara(self) -> None:
        self.assertEqual(len(self.TAGS_176), 22)
        self.assertIsNone(rule(self.TEXT_176, "excesso_de_stacks", tags=self.TAGS_176))

    def test_overlap_and_generic_are_merged_or_dropped(self) -> None:
        from job_agent.red_flags import _distinct_competencies

        distinct = _distinct_competencies(self.TAGS_176, _fold(self.TEXT_176))
        self.assertNotIn("Zoho / Deluge / Integrações", distinct)  # só "integração" no texto
        self.assertNotIn("Segurança / OWASP / Controle de Acesso", distinct)  # sem "OWASP"
        self.assertEqual(sum(1 for d in distinct if "SQL" in d), 1)  # "SQL" + "MySQL / SQL" = 1
        self.assertEqual(sum(1 for d in distinct if "CI/CD" in d), 1)
        self.assertEqual(sum(1 for d in distinct if "TypeScript" in d), 1)
        self.assertLess(len(distinct), EXCESS_STACK_MIN_TAGS)

    def test_twenty_distinct_still_fires(self) -> None:
        tags = [f"Ferramenta{i}" for i in range(EXCESS_STACK_MIN_TAGS)] + ["SQL", "MySQL / SQL"]
        f = rule("x", "excesso_de_stacks", tags=tags)
        self.assertIn(f"{EXCESS_STACK_MIN_TAGS + 1} competências", f["message"])


class TestSeniorityFromTitleAndRange(unittest.TestCase):
    def test_experiencia_de_n_a_m_anos(self) -> None:
        from job_agent.filters import extract_min_years_experience

        self.assertEqual(extract_min_years_experience("Experiência de 5 a 7 anos com Python."), 5)
        self.assertEqual(extract_min_years_experience("experiência de 2-4 anos"), 2)
        f = rule("Requisitos: experiência de 5 a 7 anos com Python.", "senioridade_incoerente", seniority="junior")
        self.assertEqual((f["severity"], f["message"]), ("strong", "A vaga é Júnior e pede 5+ anos de experiência."))

    def test_title_seniority_wins_over_saved_field(self) -> None:
        text = "Requisitos: 6 anos de experiência em segurança."
        self.assertIsNone(rule(text, "senioridade_incoerente", seniority="junior",
                               title="Analista de Segurança da Informação Sênior"))  # vaga #159
        self.assertIsNotNone(rule(text, "senioridade_incoerente", seniority="pleno",
                                  title="Analista de Segurança Júnior"))
        self.assertIsNotNone(rule(text, "senioridade_incoerente", seniority="junior", title="Analista de Segurança"))


class TestCache(unittest.TestCase):
    def test_cache_returns_equal_independent_copies(self) -> None:
        clear_red_flags_cache()
        j = job("Envie seu currículo junto com CPF. Remuneração 100% comissão.")
        first = detect_red_flags(j, salary_info=NOT_REPORTED, today=TODAY)
        first["items"][0]["message"] = "alterado"
        second = detect_red_flags(j, salary_info=NOT_REPORTED, today=TODAY)
        self.assertNotEqual(second["items"][0]["message"], "alterado")
        self.assertEqual(second["count"], 2)

    def test_cache_key_changes_with_text_date_and_salary_and_repost_is_live(self) -> None:
        clear_red_flags_cache()
        j = job("Salário a combinar.", published_at="2026-10-01")
        self.assertEqual(flags(j["description"], published_at="2026-10-01")["count"], 2)
        self.assertEqual(detect_red_flags(j, salary_info=REPORTED, today=TODAY)["count"], 1)
        self.assertEqual(detect_red_flags(j, salary_info=NOT_REPORTED, today=date(2026, 10, 2))["count"], 1)
        idx = build_repost_index([{"source": "gupy", "company": "Acme", "title": "Desenvolvedor Python",
                                   "fingerprint": "outra", "created_at": "2026-01-01T00:00:00Z"}])
        r = detect_red_flags(j, salary_info=NOT_REPORTED, repost_index=idx, today=TODAY)
        self.assertEqual([f["id"] for f in r["items"]], ["salario_a_combinar", "vaga_antiga", "possivel_republicacao"])


class TestEngine(unittest.TestCase):
    def test_contract_shape_and_order(self) -> None:
        r = flags(
            "Contratação PJ com dedicação exclusiva. Salário a combinar. Há taxa de inscrição.",
            published_at="2026-10-15",
        )
        self.assertEqual(set(r), {"version", "count", "strong_count", "level", "items"})
        self.assertEqual(r["version"], 1)
        ids = [f["id"] for f in r["items"]]
        self.assertEqual(ids, ["pagamento_antecipado", "pj_com_cara_de_clt", "salario_a_combinar", "vaga_antiga"])
        self.assertEqual((r["count"], r["strong_count"], r["level"]), (4, 1, "strong"))
        for f in r["items"]:
            self.assertEqual(set(f), {"id", "severity", "label", "message", "evidence", "origin"})
            self.assertEqual(set(f["evidence"]), {"field", "text", "match_start", "match_end"})
            self.assertIn(f["id"], RED_FLAG_RULES)

    def test_none_level_and_attention_level(self) -> None:
        self.assertEqual(flags("Vaga de Python com Django.")["level"], "none")
        r = flags("Salário a combinar.")
        self.assertEqual((r["level"], r["strong_count"], r["count"]), ("attention", 0, 1))

    def test_max_items(self) -> None:
        self.assertEqual(RED_FLAGS_MAX_ITEMS, 8)
        text = (
            "Contratação PJ, bater ponto. Salário a combinar. Requisitos: 6 anos de experiência. "
            "Taxa de inscrição de R$ 10. Envie CPF junto com o currículo. Mande currículo pelo WhatsApp. "
            "Remuneração 100% comissão."
        )
        idx = build_repost_index([{"source": "gupy", "company": "Acme", "title": "Desenvolvedor Python",
                                   "fingerprint": "x", "created_at": "2026-01-01T00:00:00Z"}])
        r = flags(text, seniority="junior", tags=[f"t{i}" for i in range(25)], published_at="2026-01-01",
                  repost_index=idx)
        self.assertEqual(r["count"], RED_FLAGS_MAX_ITEMS)
        severities = [f["severity"] for f in r["items"]]
        self.assertEqual(severities, sorted(severities, key=lambda s: s != "strong"))

    def test_offsets_with_accents_and_fold_keeps_length(self) -> None:
        text = "Ação, informação e atenção: é obrigatório. Envie seu currículo junto com CPF à equipe."
        self.assertEqual(len(_fold(text)), len(text))
        self.assertEqual(_fold("ÇÃO É Ü ﬁ"), "cao e u f")
        f = rule(text, "dados_sensiveis_antecipados")
        self.assertEqual(f["evidence"]["text"][f["evidence"]["match_start"] : f["evidence"]["match_end"]], "CPF")

    def test_evidence_is_cut_at_word_boundary(self) -> None:
        text = ("palavra " * 60) + "Salário a combinar. " + ("depois " * 60)
        f = rule(text, "salario_a_combinar")
        ev = f["evidence"]
        self.assertLessEqual(len(ev["text"]), EVIDENCE_MAX_CHARS)
        self.assertTrue(ev["text"].startswith("…") and ev["text"].endswith("…"))
        self.assertEqual(ev["text"][ev["match_start"] : ev["match_end"]], "a combinar")
        self.assertNotIn("  ", ev["text"])
        self.assertTrue(ev["text"][1:].startswith(("palavra", "Salário")))

    def test_newlines_tabs_and_invisible_chars(self) -> None:
        text = "Requisitos:\n\tEnvie​ seu currículo junto com C​P​F.‮"
        f = rule(text, "dados_sensiveis_antecipados")
        self.assertIsNotNone(f)
        self.assertNotIn("\n", f["evidence"]["text"])
        self.assertNotIn("​", f["evidence"]["text"])
        self.assertNotIn("‮", f["evidence"]["text"])
        self.assertEqual(f["evidence"]["text"][f["evidence"]["match_start"] : f["evidence"]["match_end"]], "CPF")

    def test_input_limit(self) -> None:
        self.assertEqual(RED_FLAGS_MAX_CHARS, 20000)
        late = ("x " * (RED_FLAGS_MAX_CHARS // 2)) + "Há taxa de inscrição."
        self.assertIsNone(rule(late, "pagamento_antecipado"), "texto depois do limite não é analisado")
        early = "Há taxa de inscrição. " + ("x " * RED_FLAGS_MAX_CHARS)
        self.assertIsNotNone(rule(early, "pagamento_antecipado"))

    def test_never_raises_with_bad_input(self) -> None:
        empty = {"version": 1, "count": 0, "strong_count": 0, "level": "none", "items": []}
        self.assertEqual(detect_red_flags(None), empty)
        self.assertEqual(detect_red_flags("vaga"), empty)  # type: ignore[arg-type]
        self.assertEqual(detect_red_flags({}), empty)
        weird = {"description": 123, "title": None, "tags": {"a": 1}, "salary": ["x"], "published_at": 5,
                 "seniority": ["junior"], "created_at": object(), "source": None}
        self.assertEqual(detect_red_flags(weird, salary_info="x", repost_index={"k": "v"})["count"], 0)  # type: ignore[arg-type]
        self.assertEqual(build_repost_index([None, 1, {"created_at": "nada"}]), {})  # type: ignore[list-item]

    def test_without_salary_info_uses_local_extraction(self) -> None:
        r = detect_red_flags(job("Salário de R$ 5.000 a R$ 7.000, a combinar."), today=TODAY)
        self.assertNotIn("salario_a_combinar", [f["id"] for f in r["items"]])
        r = detect_red_flags(job("Salário a combinar."), today=TODAY)
        self.assertIn("salario_a_combinar", [f["id"] for f in r["items"]])

    def test_messages_never_accuse(self) -> None:
        text = (
            "Contratação PJ, bater ponto. Salário a combinar. Taxa de inscrição. Envie CPF junto com o currículo. "
            "Mande currículo pelo WhatsApp. Remuneração 100% comissão."
        )
        for f in flags(text)["items"]:
            for word in ("golpe", "fraude", "suspeit", "%"):
                if word == "%" and f["id"] == "comissao_sem_fixo":
                    continue
                self.assertNotIn(word, f["message"].lower())

    def test_adversarial_inputs_are_fast(self) -> None:
        payloads = ("a" * RED_FLAGS_MAX_CHARS, "9" * RED_FLAGS_MAX_CHARS, " " * RED_FLAGS_MAX_CHARS,
                    "comissao " * 2500, "cpf envie " * 2000, "x@gmail.com " * 1700, "PJ das 9h às 18h " * 1200)
        for payload in payloads:
            start = time.perf_counter()
            detect_red_flags(job(payload, salary=payload[:200], seniority="junior", published_at=payload),
                             salary_info=NOT_REPORTED, today=TODAY)
            # Teto folgado para não ficar instável em máquina lenta; a medição fina fica com a Robin.
            self.assertLess(time.perf_counter() - start, 0.25, payload[:12])


if __name__ == "__main__":
    unittest.main()
