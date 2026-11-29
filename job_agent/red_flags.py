"""Sinais de alerta determinísticos (Fase A): só leitura do texto da vaga, 100% offline.

Cada sinal traz um trecho literal como prova; sem trecho, não há sinal. Os textos descrevem o que está
escrito na vaga e nunca acusam a empresa. Nada aqui altera a nota (`match_score`) nem grava no banco.
"""

from __future__ import annotations

import hashlib
import json
import re
import threading
import unicodedata
from collections import OrderedDict
from datetime import date, datetime, timedelta
from itertools import islice
from functools import lru_cache
from typing import Any, Callable, Iterable, Mapping

from job_agent.filters import detect_seniority, extract_min_years_experience, extract_salary
from job_agent.salary_estimator import detect_regime

# Limites aprovados pelo produto (seção 12 da arquitetura). Os testes importam estes nomes.
OLD_JOB_ATTENTION_DAYS = 30
OLD_JOB_STRONG_DAYS = 90
EXCESS_STACK_MIN_TAGS = 20
REPOST_MIN_GAP_DAYS = 14
JUNIOR_ATTENTION_YEARS = 3
JUNIOR_STRONG_YEARS = 5
INTERN_ATTENTION_YEARS = 1
INTERN_STRONG_YEARS = 2
RED_FLAGS_MAX_CHARS = 20000
RED_FLAGS_MAX_ITEMS = 8
EVIDENCE_MAX_CHARS = 160
PUBLISHED_AT_MAX_CHARS = 200
MAX_MATCHES_PER_PATTERN = 40  # teto de achados examinados por regex: texto repetitivo não vira custo quadrático

RED_FLAGS_VERSION = 1
SEVERITIES = ("attention", "strong")
RED_FLAG_RULES: tuple[str, ...] = (
    "pj_com_cara_de_clt",
    "salario_a_combinar",
    "senioridade_incoerente",
    "excesso_de_stacks",
    "pagamento_antecipado",
    "dados_sensiveis_antecipados",
    "contato_informal",
    "vaga_antiga",
    "possivel_republicacao",
    "comissao_sem_fixo",
)
RED_FLAG_LABELS: dict[str, str] = {
    "pj_com_cara_de_clt": "PJ com características de CLT",
    "salario_a_combinar": "Salário a combinar",
    "senioridade_incoerente": "Experiência acima do nível da vaga",
    "excesso_de_stacks": "Muitas tecnologias pedidas",
    "pagamento_antecipado": "Pede pagamento do candidato",
    "dados_sensiveis_antecipados": "Pede dados sensíveis antes da entrevista",
    "contato_informal": "Candidatura por canal informal",
    "vaga_antiga": "Vaga antiga",
    "possivel_republicacao": "Possível republicação",
    "comissao_sem_fixo": "Comissão sem salário fixo",
}

_CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]")
_WORD_RE = re.compile(r"[a-z0-9]+")
_NEGATIONS = frozenset({"nao", "sem", "nunca", "jamais", "nenhum", "nenhuma", "isento", "isenta"})
_SENTENCE_SEP_RE = re.compile(r"[.;!?\n•|]")
# Negação de frase ("não há exigência de", "não pedimos que", "sem necessidade de", "dispensa"): vale na mesma
# frase, até NEGATION_WINDOW_CHARS antes do achado, sem cruzar ponto final, ":" nem "mas/porém".
NEGATION_WINDOW_CHARS = 90
_CLAUSE_BREAK_RE = re.compile(r"[.;!?\n•|:]|\b(?:mas|porem|contudo|entretanto|todavia)\b")
_PHRASE_NEGATION_RE = re.compile(
    r"\bnao\s{1,3}(?:ha|existe|existira|havera|teremos|temos)\s{1,3}(?:(?:qualquer|nenhuma?)\s{1,3})?"
    r"(?:exigencia|necessidade|obrigatoriedade|obrigacao|requisito|cobranca)"
    r"|\bnao\s{1,3}(?:pedimos|solicitamos|exigimos|requeremos|cobramos|precisamos|aceitamos"
    r"|e\s{1,3}(?:necessari[oa]|obrigatori[oa]|precis[oa]|exigid[oa])|sera\s{1,3}(?:necessari[oa]|exigid[oa])"
    r"|precisa|e\s{1,3}preciso)\b"
    r"|\bsem\s{1,3}(?:(?:qualquer|nenhuma?)\s{1,3})?(?:exigencia|necessidade|obrigatoriedade|obrigacao|cobranca)\b"
    r"|\bdispensa(?:mos|d[oa]s?)?\b|\bnao\s{1,3}e\s{1,3}(?:um\s{1,3})?requisito\b"
)


# ---------------------------------------------------------------- texto


def _clean(value: Any) -> str:
    """Texto não confiável → str sem Cf (zero-width, bidi); controles viram espaço (mesmo tamanho)."""
    if not isinstance(value, str):
        return ""
    text = value[: RED_FLAGS_MAX_CHARS * 2]
    format_chars = {ord(ch): None for ch in set(text) if unicodedata.category(ch) == "Cf"}
    if format_chars:
        text = text.translate(format_chars)
    return _CONTROL_RE.sub(" ", text)[:RED_FLAGS_MAX_CHARS]


@lru_cache(maxsize=4096)
def _fold_char(ch: str) -> str:
    base = unicodedata.normalize("NFKD", ch)[:1] or ch
    return base.lower()[:1] or base


def _fold(text: str) -> str:
    """Minúsculas e sem acento, com o MESMO tamanho do original (offsets do regex valem nos dois)."""
    # Tabela só com os caracteres distintos do texto: custo linear em C, não por caractere em Python.
    return text.translate({ord(ch): _fold_char(ch) for ch in set(text)})


def _matches(pattern: re.Pattern[str], text: str) -> Iterable[re.Match[str]]:
    return islice(pattern.finditer(text), MAX_MATCHES_PER_PATTERN)


_RENEWED_REQUEST_RE = re.compile(
    r"\b(?:envie|mande|informe|anexe|encaminhe|basta|exigimos|pedimos|solicitamos|obrigatori[oa]|necessari[oa])\b"
)


def _negated(folded: str, start: int, *, phrase: bool = True) -> bool:
    """Negação em até 3 palavras antes ("sem foto") ou, com phrase=True, construção negativa na mesma oração."""
    words = _WORD_RE.findall(folded[max(0, start - 40) : start])[-3:]
    for i, w in enumerate(words):
        # "não esqueça de enviar" / "não deixe de enviar" reforçam o pedido: não são negação.
        if w in _NEGATIONS and not (i + 1 < len(words) and words[i + 1].startswith(("esquec", "deix"))):
            return True
    if not phrase:
        return False
    clause = _CLAUSE_BREAK_RE.split(folded[max(0, start - NEGATION_WINDOW_CHARS) : start])[-1]
    neg = None
    for neg in _PHRASE_NEGATION_RE.finditer(clause):
        pass
    if neg is None:
        return False
    # "Não é necessário experiência, envie CPF": um novo pedido depois da vírgula anula a negação.
    tail = clause[neg.end():]
    return not any(_RENEWED_REQUEST_RE.search(part) for part in tail.split(",")[1:])


def _sentence_window(folded: str, start: int, end: int, size: int = 60) -> tuple[str, str]:
    """(antes, depois) do achado, limitado a `size` caracteres e à mesma frase."""
    before = folded[max(0, start - size) : start]
    after = folded[end : end + size]
    before = _SENTENCE_SEP_RE.split(before)[-1]
    after = _SENTENCE_SEP_RE.split(after)[0]
    return before, after


def _evidence(field: str, text: str, start: int | None = None, end: int | None = None) -> dict[str, Any]:
    """Trecho de até EVIDENCE_MAX_CHARS em volta do achado, cortado em limite de palavra."""
    if start is None or end is None:
        snippet = " ".join(text.split())
        if len(snippet) > EVIDENCE_MAX_CHARS:
            snippet = snippet[: EVIDENCE_MAX_CHARS - 1].rsplit(" ", 1)[0] + "…"
        return {"field": field, "text": snippet, "match_start": None, "match_end": None}

    budget = EVIDENCE_MAX_CHARS - 2  # reserva para "…" nas pontas
    end = min(end, start + budget)
    pad = max(0, (budget - (end - start)) // 2)
    s0, e0 = max(0, start - pad), min(len(text), end + pad)
    if s0 > 0:
        cut = text.find(" ", s0, start)
        s0 = cut + 1 if cut != -1 else s0
    if e0 < len(text):
        cut = text.rfind(" ", end, e0)
        e0 = cut if cut != -1 else e0
    prefix = "…" if s0 > 0 else ""
    suffix = "…" if e0 < len(text) else ""
    snippet = prefix + text[s0:e0] + suffix
    offset = len(prefix) - s0
    return {"field": field, "text": snippet, "match_start": start + offset, "match_end": end + offset}


def _flag(rule_id: str, severity: str, message: str, evidence: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": rule_id,
        "severity": severity,
        "label": RED_FLAG_LABELS[rule_id],
        "message": message,
        "evidence": evidence,
        "origin": "local",
    }


def _join_pt(items: list[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " e " + items[-1]


class _JobText:
    """Campos de texto da vaga já limpos e dobrados (calculados uma vez por vaga)."""

    def __init__(self, job: Mapping[str, Any]) -> None:
        self.description = _clean(job.get("description"))
        self.salary = _clean(job.get("salary"))
        self.title = _clean(job.get("title"))
        self.fold_description = _fold(self.description)
        self.fold_salary = _fold(self.salary)


# ---------------------------------------------------------------- regras

_PJ_INDICATORS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("controle de ponto", re.compile(
        r"\bbater\s{1,3}(?:o\s{1,3})?ponto\b|\bcontrole\s{1,3}de\s{1,3}(?:jornada|ponto)\b"
        r"|\bregistro\s{1,3}de\s{1,3}ponto\b|\bponto\s{1,3}eletronico\b"
    )),
    ("horário fixo", re.compile(
        r"\bdas\s{0,3}\d{1,2}\s{0,2}(?:h|:\d{2})\d{0,2}\s{0,3}(?:as|a|ate)\s{0,3}\d{1,2}\s{0,2}(?:h|:\d{2})"
        r"|\bsegunda\s{1,3}a\s{1,3}sexta(?:-feira)?,?\s{0,3}(?:das|de)\s{0,3}\d"
        r"|\bjornada\s{1,3}fixa\b|\bhorario\s{1,3}fixo\b"
    )),
    ("dedicação exclusiva", re.compile(r"\bdedicacao\s{1,3}exclusiva\b|\bexclusividade\b")),
    ("subordinação direta", re.compile(r"\bsubordinad[oa]s?\s{1,3}(?:a|ao|aos|as)\b")),
)
_PJ_HINT_RE = re.compile(r"\bpj\b|pessoa\s+juridica|cooperado|contractor")
_PJ_BENEFIT_RE = re.compile(r"desconto|acesso|beneficio|clube|parceri|cliente|produto|conteudo")


def _rule_pj_com_cara_de_clt(job: Mapping[str, Any], t: _JobText, ctx: dict[str, Any]) -> dict[str, Any] | None:
    if not any(_PJ_HINT_RE.search(f) for f in (t.fold_description, t.fold_salary, _fold(t.title))):
        return None
    if detect_regime(dict(job)) != "pj":
        return None
    found: list[tuple[str, re.Match[str]]] = []
    for name, pattern in _PJ_INDICATORS:
        for m in _matches(pattern, t.fold_description):
            if _negated(t.fold_description, m.start()):
                continue
            if name == "dedicação exclusiva":
                before, _ = _sentence_window(t.fold_description, m.start(), m.end(), 40)
                if _PJ_BENEFIT_RE.search(before):
                    continue
            found.append((name, m))
            break
    if not found:
        return None
    names = [name for name, _ in found]
    strong = len(found) >= 2 or "controle de ponto" in names
    _, best = found[0]  # a lista segue a ordem de força dos indicadores
    return _flag(
        "pj_com_cara_de_clt",
        "strong" if strong else "attention",
        f"A vaga é PJ, mas pede {_join_pt(names)}, "
        + ("que são características de CLT." if len(names) > 1 else "que é uma característica de CLT."),
        _evidence("description", t.description, best.start(), best.end()),
    )


_TO_NEGOTIATE_RE = re.compile(
    r"\ba\s{1,3}combinar\b|\ba\s{1,3}negociar\b|\bcompativel\s{1,3}com\s{1,3}(?:o\s{1,3})?mercado\b"
    r"|\bde\s{1,3}acordo\s{1,3}com\s{1,3}(?:a\s{1,3})?(?:sua\s{1,3})?experiencia\b"
    r"|\bsalario\s{1,3}competitivo\b|\bremuneracao\s{1,3}competitiva\b"
)
_PAY_CONTEXT_RE = re.compile(r"salari|remunera|pretensao|faixa|valor|bolsa|pagamento|ganho")


def _salary_reported(job: Mapping[str, Any], t: _JobText, salary_info: Mapping[str, Any] | None) -> bool:
    if isinstance(salary_info, Mapping):
        return salary_info.get("source") == "reported"
    return bool(extract_salary(t.salary) or extract_salary(t.description, require_context=True))


def _rule_salario_a_combinar(job: Mapping[str, Any], t: _JobText, ctx: dict[str, Any]) -> dict[str, Any] | None:
    m = _TO_NEGOTIATE_RE.search(t.fold_salary)
    if (m or _TO_NEGOTIATE_RE.search(t.fold_description)) is None:
        return None
    if _salary_reported(job, t, ctx.get("salary_info")):
        return None
    if m:
        return _flag(
            "salario_a_combinar", "attention",
            f"A vaga não informa salário e diz '{t.salary[m.start():m.end()]}'.",
            _evidence("salary", t.salary, m.start(), m.end()),
        )
    for m in _matches(_TO_NEGOTIATE_RE, t.fold_description):
        before, _ = _sentence_window(t.fold_description, m.start(), m.end())
        if m.group(0).startswith(("salario", "remuneracao")) or _PAY_CONTEXT_RE.search(before):
            return _flag(
                "salario_a_combinar", "attention",
                f"A vaga não informa salário e diz '{t.description[m.start():m.end()]}'.",
                _evidence("description", t.description, m.start(), m.end()),
            )
    return None


_YEARS_RES = (
    re.compile(
        r"(?<!\d)(\d{1,2})\s{0,2}\+?\s{0,2}(?:(?:a|e|-)\s{0,3}\d{1,2}\s{0,3})?anos?\s{1,3}(?:de\s{1,3})?"
        r"(?:experiencia|atuacao|pratica|vivencia)"
    ),
    re.compile(
        r"\bexperiencia\s{1,3}(?:minima\s{1,3})?(?:de\s{1,3})?(\d{1,2})\s{0,2}\+?\s{0,2}"
        r"(?:(?:a|e|-)\s{0,3}\d{1,2}\s{0,3})?anos?\b"
    ),
    re.compile(r"(?<!\d)(\d{1,2})\s{0,2}\+?\s{0,2}(?:to\s{1,3}\d{1,2}\s{1,3})?years?\s{1,3}(?:of\s{1,3})?experience"),
)
_YEARS_HINT_RE = re.compile(r"\d\s{0,2}\+?\s{0,2}(?:anos?|years?)\b|experiencia\s{1,3}(?:minima\s{1,3})?(?:de\s{1,3})?\d")
_NICE_TO_HAVE_RE = re.compile(
    r"diferencia|desejave|desejad|\bplus\b|nao\s+(?:e\s+)?obrigatori|seria\s+bom|\bbonus\b|nice\s+to\s+have|preferenci"
)
_LEVEL_LABELS = {"junior": "Júnior", "estagio": "Estágio"}


def _rule_senioridade_incoerente(job: Mapping[str, Any], t: _JobText, ctx: dict[str, Any]) -> dict[str, Any] | None:
    seniority = job.get("seniority")
    title_level = detect_seniority(t.title) if t.title else "nao_informado"
    if title_level != "nao_informado":
        seniority = title_level  # o nível escrito no título vence o campo salvo (ex.: "... Sênior" salvo como júnior)
    if seniority not in _LEVEL_LABELS or not _YEARS_HINT_RE.search(t.fold_description):
        return None
    if extract_min_years_experience(t.description) is None:
        return None
    best: tuple[int, re.Match[str]] | None = None
    for pattern in _YEARS_RES:
        for m in _matches(pattern, t.fold_description):
            years = int(m.group(1))
            if not 1 <= years <= 12:
                continue
            before, after = _sentence_window(t.fold_description, m.start(), m.end())
            if _NICE_TO_HAVE_RE.search(after) or _NICE_TO_HAVE_RE.search(before[-25:]):
                continue
            if best is None or years < best[0]:
                best = (years, m)
    if best is None:
        return None
    years, m = best
    attention, strong = (
        (JUNIOR_ATTENTION_YEARS, JUNIOR_STRONG_YEARS) if seniority == "junior"
        else (INTERN_ATTENTION_YEARS, INTERN_STRONG_YEARS)
    )
    if years < attention:
        return None
    return _flag(
        "senioridade_incoerente",
        "strong" if years >= strong else "attention",
        f"A vaga é {_LEVEL_LABELS[seniority]} e pede {years}+ anos de experiência.",
        _evidence("description", t.description, m.start(), m.end()),
    )


# Termos de taxonomia que casam por palavra comum do texto: sozinhos não contam como competência.
_GENERIC_TAG_TERMS = frozenset({
    "integracoes", "integracao", "seguranca", "controle de acesso", "nuvem", "cache", "normas",
    "certificacoes", "mensageria", "scripting", "front-end", "back-end", "testes automatizados",
    "ia generativa", "ia aplicada", "ia",
})
_TAG_SPLIT_RE = re.compile(r"\s+/\s+|[(),]")


def _tag_terms(label: str) -> set[str]:
    return {" ".join(part.split()) for part in _TAG_SPLIT_RE.split(_fold(label)) if part.strip()}


def _distinct_competencies(tags: Iterable[Any], fold_text: str) -> list[str]:
    """Tags da taxonomia sem sobreposição ("SQL" × "MySQL / SQL") e sem casamento só por palavra genérica."""
    labels: list[tuple[str, set[str]]] = []
    seen: set[str] = set()
    for tag in tags:
        label = " ".join(_clean(tag).split())
        terms = _tag_terms(label)
        if not label or label.lower() in seen or not terms:
            continue
        seen.add(label.lower())
        specific = terms - _GENERIC_TAG_TERMS
        if not specific:
            continue
        if terms & _GENERIC_TAG_TERMS and not any(
            re.search(rf"(?<!\w){re.escape(x)}(?!\w)", fold_text) for x in specific
        ):
            continue  # ex.: "Zoho / Deluge / Integrações" sem "zoho" nem "deluge" no texto: só a palavra genérica
        labels.append((label, terms))
    # Junta tags que compartilham um termo (união simples; listas pequenas, no máximo dezenas de itens).
    groups: list[tuple[str, set[str]]] = []
    for label, terms in sorted(labels, key=lambda lt: -len(lt[0])):
        for idx, (rep, group_terms) in enumerate(groups):
            if terms & group_terms:
                groups[idx] = (rep, group_terms | terms)
                break
        else:
            groups.append((label, set(terms)))
    order = {label.lower(): i for i, (label, _) in enumerate(labels)}
    return [rep for rep, _ in sorted(groups, key=lambda g: order[g[0].lower()])]


def _rule_excesso_de_stacks(job: Mapping[str, Any], t: _JobText, ctx: dict[str, Any]) -> dict[str, Any] | None:
    tags = job.get("tags")
    if not isinstance(tags, (list, tuple)) or len(tags) < EXCESS_STACK_MIN_TAGS:
        return None
    distinct = _distinct_competencies(tags[:200], f"{_fold(t.title)} {t.fold_description}")
    if len(distinct) < EXCESS_STACK_MIN_TAGS:
        return None
    return _flag(
        "excesso_de_stacks", "attention",
        f"A vaga cita {len(distinct)} competências diferentes do seu mapa de trilhas.",
        _evidence("tags", ", ".join(distinct[:10])),
    )


_PAYMENT_DIRECT_RE = re.compile(
    r"\btaxa\s{1,3}de\s{1,3}(?:inscricao|cadastro|matricula|adesao)\b"
    r"|\bpagar\s{1,3}(?:o|um|pelo)\s{1,3}curso\b"
    r"|\bcurso\s{1,3}(?:obrigatorio\s{1,3})?pago\b"
)
_PAYMENT_CONTEXT_RE = re.compile(
    r"\binvestimento\s{1,3}inicial\b|\badquirir\s{1,3}(?:o\s{1,3}|um\s{1,3}|seu\s{1,3})?kit\b|\bdeposito\b|\bpix\b"
)
_CANDIDATE_CTX_RE = re.compile(r"candidat|inscri|garantir\s+(?:a|sua)\s+vaga|\bvoce\b|participar")
_BENEFIT_RE = re.compile(
    r"auxilio|reembolso|bolsa\s+de\s+estudos?|pagamos|custeado|custeamos|custeio|gratuit|beneficio|subsidi"
    r"|pela\s+empresa|oferecemos|patrocin"
)


def _rule_pagamento_antecipado(job: Mapping[str, Any], t: _JobText, ctx: dict[str, Any]) -> dict[str, Any] | None:
    fold = t.fold_description
    candidates = [(m, False) for m in _matches(_PAYMENT_DIRECT_RE, fold)]
    candidates += [(m, True) for m in _matches(_PAYMENT_CONTEXT_RE, fold)]
    for m, needs_ctx in sorted(candidates, key=lambda c: c[0].start()):
        if _negated(fold, m.start()):
            continue
        before, after = _sentence_window(fold, m.start(), m.end())
        if _BENEFIT_RE.search(before[-40:]) or _BENEFIT_RE.search(after[:40]):
            continue
        if needs_ctx and not (_CANDIDATE_CTX_RE.search(before) or _CANDIDATE_CTX_RE.search(after)):
            continue
        return _flag(
            "pagamento_antecipado", "strong",
            f"A vaga pede pagamento do candidato: '{t.description[m.start():m.end()]}'.",
            _evidence("description", t.description, m.start(), m.end()),
        )
    return None


_SENSITIVE_DATA: tuple[tuple[str, str, re.Pattern[str]], ...] = (
    ("CPF", "strong", re.compile(r"\bcpf\b")),
    ("RG", "strong", re.compile(r"\brg\b")),
    ("CNH", "strong", re.compile(r"\bcnh\b")),
    ("conta bancária", "strong", re.compile(r"\bconta\s{1,3}bancaria\b")),
    ("dados bancários", "strong", re.compile(r"\bdados\s{1,3}bancarios\b")),
    ("senha", "strong", re.compile(r"\bsenhas?\b")),
    ("foto", "attention", re.compile(r"\bfotos?\b|\bfotografia\b")),
    ("selfie", "attention", re.compile(r"\bselfie\b")),
    ("data de nascimento", "attention", re.compile(r"\bdata\s{1,3}de\s{1,3}nascimento\b")),
    ("estado civil", "attention", re.compile(r"\bestado\s{1,3}civil\b")),
)
_REQUEST_VERB_RE = re.compile(
    r"\b(?:envi(?:e|ar|ando|em)|mand(?:e|ar|em)|inform(?:e|ar|em)|anex(?:e|ar|o|em)|encaminh(?:e|ar)"
    r"|junto\s{1,3}(?:com|ao)\s{1,3}(?:o\s{1,3}|seu\s{1,3})?(?:curriculo|cv)|no\s{1,3}(?:seu\s{1,3})?(?:curriculo|cv))\b"
)
_ADMISSION_RE = re.compile(
    r"admissa|admissiona|apos\s+(?:a\s+)?(?:contratacao|aprovacao)|na\s+contratacao|contratad|onboarding"
)


_SENSITIVE_ANY_RE = re.compile("|".join(f"(?:{p.pattern})" for _, _, p in _SENSITIVE_DATA))


def _rule_dados_sensiveis(job: Mapping[str, Any], t: _JobText, ctx: dict[str, Any]) -> dict[str, Any] | None:
    fold = t.fold_description
    if not _SENSITIVE_ANY_RE.search(fold):  # 1 varredura; as 10 específicas só quando há indício
        return None
    hits: list[tuple[str, str, re.Match[str]]] = []
    for name, severity, pattern in _SENSITIVE_DATA:
        for m in _matches(pattern, fold):
            before, after = _sentence_window(fold, m.start(), m.end())
            if _ADMISSION_RE.search(before) or _ADMISSION_RE.search(after):
                continue
            if _negated(fold, m.start()):
                continue
            verb = None
            for v in _matches(_REQUEST_VERB_RE, before):
                verb = v
            if verb is not None:
                # Só "não envie": a negação de frase já foi avaliada no próprio dado.
                if _negated(fold, m.start() - len(before) + verb.start(), phrase=False):
                    continue
            elif not _REQUEST_VERB_RE.search(after):
                continue
            hits.append((name, severity, m))
            break
    if not hits:
        return None
    strong = [h for h in hits if h[1] == "strong"]
    chosen = strong or hits
    names = [h[0] for h in chosen[:3]]
    first = chosen[0][2]
    return _flag(
        "dados_sensiveis_antecipados",
        "strong" if strong else "attention",
        f"A vaga pede {_join_pt(names)} antes da entrevista.",
        _evidence("description", t.description, first.start(), first.end()),
    )


_WHATSAPP_RE = re.compile(r"\b(?:whats\s?app|wpp|zap(?:zap)?)\b|(?<!\d)\(?\d{2}\)?\s?9\s?\d{4}[-\s]?\d{4}(?!\d)")
_SEND_VERB_RE = re.compile(
    r"\b(?:envi(?:e|ar|em)|mand(?:e|ar|em)|cham(?:e|ar)|candidat(?:e|ar|ura)|curriculos?|cv)\b"
)
# Ancorado no "@provedor": a parte local é medida depois, sem backtracking em texto longo.
_GENERIC_EMAIL_RE = re.compile(r"@(gmail|hotmail|outlook|yahoo|bol|live)\.com(?:\.br)?\b")
_EMAIL_LOCAL_CHARS = frozenset("abcdefghijklmnopqrstuvwxyz0123456789._%+-")
_QUESTIONS_RE = re.compile(r"duvida|questionamento|informacoes|esclarec")


def _rule_contato_informal(job: Mapping[str, Any], t: _JobText, ctx: dict[str, Any]) -> dict[str, Any] | None:
    fold = t.fold_description
    for m in _matches(_WHATSAPP_RE, fold):
        before, after = _sentence_window(fold, m.start(), m.end())
        if _negated(fold, m.start()) or not (_SEND_VERB_RE.search(before) or _SEND_VERB_RE.search(after)):
            continue
        return _flag(
            "contato_informal", "attention",
            "A candidatura é por WhatsApp, não por canal da empresa.",
            _evidence("description", t.description, m.start(), m.end()),
        )
    for m in _matches(_GENERIC_EMAIL_RE, fold):
        start = m.start()
        while start > 0 and m.start() - start < 64 and fold[start - 1] in _EMAIL_LOCAL_CHARS:
            start -= 1
        if start == m.start():
            continue
        before, _ = _sentence_window(fold, start, m.end())
        if _QUESTIONS_RE.search(before):
            continue
        domain = fold[m.start(1) : m.end()]
        return _flag(
            "contato_informal", "attention",
            f"A candidatura é por e-mail pessoal ({domain}), não por canal da empresa.",
            _evidence("description", t.description, start, m.end()),
        )
    return None


_ISO_DATE_RE = re.compile(r"^\s*(\d{4})-(\d{2})-(\d{2})")
_BR_DATE_RE = re.compile(r"(?<!\d)(\d{1,2})/(\d{1,2})(?:/(\d{4}|\d{2}))?(?!\d)")
_RELATIVE_RE = re.compile(
    r"\b(?:ha|faz|mais\s+de)?\s*(\d{1,3}|um|uma)\s*\+?\s*(minutos?|horas?|dias?|semanas?|mes|meses|anos?"
    r"|minutes?|hours?|days?|weeks?|months?|years?)\b"
)
_UNIT_DAYS = {"min": 0, "hor": 0, "hou": 0, "dia": 1, "day": 1, "sem": 7, "wee": 7, "mes": 30, "mon": 30,
              "ano": 365, "yea": 365}


def _parse_published(raw: Any, today: date) -> tuple[int, date | None] | None:
    """(idade em dias, data exata ou None quando a fonte só deu tempo relativo); None = desconhecido."""
    text = _fold(_clean(raw)[:PUBLISHED_AT_MAX_CHARS]).strip()
    if not text or not isinstance(today, date):
        return None
    published: date | None = None
    m = _ISO_DATE_RE.match(text)
    if m:
        try:
            published = date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            return None
    elif re.search(r"\b(?:hoje|agora|today|just\s+now)\b", text):
        return 0, None
    elif re.search(r"\b(?:ontem|yesterday)\b", text):
        return 1, None
    elif (m := _BR_DATE_RE.search(text)) is not None:
        day, month, year_raw = int(m.group(1)), int(m.group(2)), m.group(3)
        try:
            if year_raw:
                year = int(year_raw) + (2000 if len(year_raw) == 2 else 0)
                published = date(year, month, day)
            else:
                published = date(today.year, month, day)
                if published > today:  # "DD/MM" sem ano no futuro: é do ano anterior
                    published = date(today.year - 1, month, day)
        except ValueError:
            return None
    elif (m := _RELATIVE_RE.search(text)) is not None:
        amount = 1 if m.group(1) in ("um", "uma") else int(m.group(1))
        return amount * _UNIT_DAYS[m.group(2)[:3]], None
    if published is None:
        return None
    age = (today - published).days
    return (age, published) if age >= 0 else None


def parse_published_age_days(raw: Any, today: date) -> int | None:
    """Idade em dias de `published_at` (ISO, AAAA-MM-DD, DD/MM[/AAAA], Ontem, há N dias|semanas|meses).

    Formato desconhecido ou data no futuro → None (sem sinal, sem chute).
    """
    parsed = _parse_published(raw, today)
    return parsed[0] if parsed else None


def _rule_vaga_antiga(job: Mapping[str, Any], t: _JobText, ctx: dict[str, Any]) -> dict[str, Any] | None:
    raw = " ".join(_clean(job.get("published_at"))[:PUBLISHED_AT_MAX_CHARS].split())
    parsed = _parse_published(raw, ctx["today"])
    if parsed is None or parsed[0] < OLD_JOB_ATTENTION_DAYS:
        return None
    age, published = parsed
    # Evidence legível em PT-BR (nunca o ISO cru); o destaque cobre a data ou o texto relativo da fonte.
    if published is not None:
        highlight = published.strftime("%d/%m/%Y")
        prefix, suffix = "Publicada em ", f", há {age} dias, segundo a fonte."
    else:
        highlight = raw[: EVIDENCE_MAX_CHARS - 40]
        prefix, suffix = "Fonte: “", f"” (cerca de {age} dias)."
    text = prefix + highlight + suffix
    return _flag(
        "vaga_antiga",
        "strong" if age >= OLD_JOB_STRONG_DAYS else "attention",
        f"Publicada há cerca de {age} dias, segundo a fonte.",
        {"field": "published_at", "text": text, "match_start": len(prefix), "match_end": len(prefix) + len(highlight)},
    )


# ---------------------------------------------------------------- republicação

_ANON_COMPANIES = frozenset({
    "", "nao informada", "nao informado", "confidencial", "empresa confidencial", "sigilosa",
    "empresa sigilosa", "anonima", "empresa anonima",
})

RepostIndex = dict[tuple[str, str, str], list[tuple[date, str]]]


def _identity_key(source: Any, company: Any, title: Any) -> tuple[str, str, str] | None:
    company_norm = " ".join(_fold(_clean(company)).split())
    title_norm = " ".join(_fold(_clean(title)).split())
    source_norm = _clean(source).strip().lower()
    if company_norm in _ANON_COMPANIES or not title_norm or not source_norm:
        return None
    return source_norm, company_norm, title_norm


def _parse_created(raw: Any) -> date | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    try:
        return datetime.fromisoformat(raw.strip().replace("Z", "+00:00")).date()
    except ValueError:
        return None


def build_repost_index(rows: Iterable[Mapping[str, Any]]) -> RepostIndex:
    """Agrupa (fonte, empresa, título) normalizados → [(data em que foi salva, fingerprint)]."""
    index: RepostIndex = {}
    for row in rows or ():
        if not isinstance(row, Mapping):
            continue
        key = _identity_key(row.get("source"), row.get("company"), row.get("title"))
        created = _parse_created(row.get("created_at"))
        if key is None or created is None:
            continue
        index.setdefault(key, []).append((created, str(row.get("fingerprint") or "")))
    return index


def _rule_possivel_republicacao(job: Mapping[str, Any], t: _JobText, ctx: dict[str, Any]) -> dict[str, Any] | None:
    index = ctx.get("repost_index")
    if not index:
        return None
    key = _identity_key(job.get("source"), job.get("company"), job.get("title"))
    created = _parse_created(job.get("created_at"))
    if key is None or created is None:
        return None
    fingerprint = str(job.get("fingerprint") or "")
    limit = created - timedelta(days=REPOST_MIN_GAP_DAYS)
    older = [d for d, fp in index.get(key, ()) if fp != fingerprint and d <= limit]
    if not older:
        return None
    first = min(older).strftime("%d/%m/%Y")
    return _flag(
        "possivel_republicacao", "attention",
        f"Uma vaga igual desta fonte já tinha sido salva em {first}.",
        _evidence("history", f"Vaga igual desta fonte salva em {first}: {_clean(job.get('title'))}"),
    )


_COMMISSION_ONLY_RE = re.compile(
    r"\b100\s{0,2}%\s{0,3}(?:de\s{1,3})?comiss(?:ao|oes|ionad[oa])\b"
    r"|\b(?:apenas|somente|so|exclusivamente)\s{1,3}(?:por\s{1,3}|de\s{1,3})?comiss(?:ao|oes)\b"
    r"|\bsem\s{1,3}(?:salario\s{1,3})?fixo\b"
)
_COMMISSION_RE = re.compile(r"\bcomiss(?:ao|oes|ionamento|ionad[oa])\b")
_COMMISSION_OTHER_RE = re.compile(
    r"^\s{0,3}(?:de\s{1,3})?(?:formatura|interna|organizadora|etica|avaliacao|julgadora|eleitoral|cipa|tecnica)"
)
_REMUNERATION_RE = re.compile(r"salari|remunera|ganho|renda|receb|pagamento|variavel|vendas|\bmeta|bonus|fixo")


def _rule_comissao_sem_fixo(job: Mapping[str, Any], t: _JobText, ctx: dict[str, Any]) -> dict[str, Any] | None:
    fold = t.fold_description
    for m in _matches(_COMMISSION_ONLY_RE, fold):
        if _negated(fold, m.start()):
            continue
        before, after = _sentence_window(fold, m.start(), m.end())
        if m.group(0).startswith("sem") and not _REMUNERATION_RE.search(before + " " + after):
            continue
        return _flag(
            "comissao_sem_fixo", "strong",
            f"A remuneração é só comissão: '{t.description[m.start():m.end()]}'.",
            _evidence("description", t.description, m.start(), m.end()),
        )
    if not _COMMISSION_RE.search(fold) or _salary_reported(job, t, ctx.get("salary_info")):
        return None
    for m in _matches(_COMMISSION_RE, fold):
        before, after = _sentence_window(fold, m.start(), m.end())
        if _COMMISSION_OTHER_RE.search(after) or _negated(fold, m.start()):
            continue
        if not (_REMUNERATION_RE.search(before) or _REMUNERATION_RE.search(after)):
            continue
        return _flag(
            "comissao_sem_fixo", "attention",
            "A vaga cita comissão e não informa salário fixo.",
            _evidence("description", t.description, m.start(), m.end()),
        )
    return None


_RULES: tuple[tuple[str, Callable[..., dict[str, Any] | None]], ...] = (
    ("pj_com_cara_de_clt", _rule_pj_com_cara_de_clt),
    ("salario_a_combinar", _rule_salario_a_combinar),
    ("senioridade_incoerente", _rule_senioridade_incoerente),
    ("excesso_de_stacks", _rule_excesso_de_stacks),
    ("pagamento_antecipado", _rule_pagamento_antecipado),
    ("dados_sensiveis_antecipados", _rule_dados_sensiveis),
    ("contato_informal", _rule_contato_informal),
    ("vaga_antiga", _rule_vaga_antiga),
    ("possivel_republicacao", _rule_possivel_republicacao),
    ("comissao_sem_fixo", _rule_comissao_sem_fixo),
)


def _run_rule(rule: Callable[..., dict[str, Any] | None], job: Mapping[str, Any], text: "_JobText",
              ctx: dict[str, Any]) -> list[dict[str, Any]]:
    try:
        flag = rule(job, text, ctx)
    except Exception:  # noqa: BLE001 - a falha de uma regra não afeta as outras
        return []
    return [flag] if flag is not None and flag["evidence"].get("text") else []


def empty_red_flags() -> dict[str, Any]:
    return {"version": RED_FLAGS_VERSION, "count": 0, "strong_count": 0, "level": "none", "items": []}


RED_FLAGS_CACHE_SIZE = 2048
_CACHE_LOCK = threading.Lock()
_CACHE: OrderedDict[str, list[dict[str, Any]]] = OrderedDict()
_CACHE_FIELDS = ("title", "company", "description", "seniority", "tags", "salary", "published_at")


def _cache_key(job: Mapping[str, Any], salary_info: Any, today: date) -> str | None:
    """Hash do conteúdo que as regras leem (a republicação é calculada à parte, a cada chamada)."""
    try:
        payload = json.dumps(
            [[job.get(f) for f in _CACHE_FIELDS],
             salary_info.get("source") if isinstance(salary_info, Mapping) else None,
             today.isoformat(), RED_FLAGS_VERSION],
            ensure_ascii=False, default=str,
        )
    except (TypeError, ValueError):
        return None
    return hashlib.blake2b(payload.encode("utf-8", "replace"), digest_size=16).hexdigest()


def clear_red_flags_cache() -> None:
    with _CACHE_LOCK:
        _CACHE.clear()


def detect_red_flags(
    job: Mapping[str, Any] | None,
    *,
    salary_info: Mapping[str, Any] | None = None,
    repost_index: RepostIndex | None = None,
    today: date | None = None,
) -> dict[str, Any]:
    """Resumo `red_flags` (contrato v1). Nunca levanta exceção: regra com erro é pulada."""
    if not isinstance(job, Mapping):
        return empty_red_flags()
    ctx = {"salary_info": salary_info, "repost_index": repost_index, "today": today or date.today()}
    key = _cache_key(job, salary_info, ctx["today"])
    cached = None
    if key is not None:
        with _CACHE_LOCK:
            cached = _CACHE.get(key)
            if cached is not None:
                _CACHE.move_to_end(key)
    items: list[dict[str, Any]] = []
    if cached is not None:
        items = json.loads(json.dumps(cached))  # cópia profunda: quem recebe pode alterar à vontade
    else:
        try:
            text = _JobText(job)
        except Exception:  # noqa: BLE001 - entrada estranha nunca derruba a listagem
            return empty_red_flags()
        for rule_id, rule in _RULES:
            if rule_id == "possivel_republicacao":
                continue
            items.extend(_run_rule(rule, job, text, ctx))
        if key is not None:
            with _CACHE_LOCK:
                _CACHE[key] = json.loads(json.dumps(items))
                while len(_CACHE) > RED_FLAGS_CACHE_SIZE:
                    _CACHE.popitem(last=False)
    repost = _run_rule(_rule_possivel_republicacao, job, None, ctx)  # type: ignore[arg-type]
    if repost:  # mantém a ordem do catálogo: republicação vem antes de comissão
        pos = next((i for i, f in enumerate(items) if f["id"] == "comissao_sem_fixo"), len(items))
        items[pos:pos] = repost
    items.sort(key=lambda f: 0 if f["severity"] == "strong" else 1)  # sort estável: mantém o catálogo
    items = items[:RED_FLAGS_MAX_ITEMS]
    strong_count = sum(1 for f in items if f["severity"] == "strong")
    return {
        "version": RED_FLAGS_VERSION,
        "count": len(items),
        "strong_count": strong_count,
        "level": "strong" if strong_count else ("attention" if items else "none"),
        "items": items,
    }
