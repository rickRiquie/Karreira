"""Estimativa salarial transparente em modo duplo (real, Gemini, radar local e benchmark)."""

from __future__ import annotations

import functools
import json
import math
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable

from job_agent.filters import has_salary_context, normalize_text
from job_agent.models import (
    AI_ANALYSIS_SOURCES,
    ANALYSIS_LABELS,
    ANALYSIS_SOURCE_PROVIDER,
    LEVEL_LABELS,
)
from job_agent.tracks import get_tracks

BENCHMARKS_PATH = Path(__file__).resolve().parent / "salary_benchmarks.json"

VALID_CURRENCIES = frozenset({"BRL", "USD", "EUR"})
VALID_REGIMES = frozenset({"clt", "pj", "estagio", "nao_informado"})
REGIME_LABELS: dict[str, str] = {
    "clt": "CLT",
    "pj": "PJ",
    "estagio": "Estágio",
    "nao_informado": "",
}
CURRENCY_SYMBOLS: dict[str, str] = {
    "BRL": "R$",
    "USD": "US$",
    "EUR": "€",
}

MIN_RADAR_SAMPLES = 3
MIN_RADAR_WIDTH_RATIO = 0.15

_GEMINI_BOUNDS: dict[str, tuple[int, int]] = {
    "BRL": (600, 80000),
    "USD": (500, 30000),
    "EUR": (500, 30000),
}
_GEMINI_MAX_RATIO = 3.5

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")
# `<[^<>]*>` (não `<[^>]+>`) é linear mesmo com milhares de `<` seguidos.
_HTML_TAG_RE = re.compile(r"<[^<>]*>")
_RATIONALE_RAW_MAX = 2000

# Quantificadores limitados + bordas (?<!\d)/(?!\d): evita varredura quadrática (ReDoS) em
# sequências longas de dígitos vindas de descrições raspadas.
_AMOUNT_TOKEN = (
    r"(?<!\d)(?:\d{1,3}(?:[.,]\d{3}){1,4}(?:[.,]\d{1,2})?|\d{1,9}(?:[.,]\d{1,2})?)(?!\d)(?:\s*[kK])?"
)
# Texto analisado por vaga: descrições reais têm até ~12k caracteres; acima disso é ruído.
MAX_PARSE_CHARS = 20000
_CANDIDATE_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "BRL",
        re.compile(
            rf"R\$\s*(?P<v1>{_AMOUNT_TOKEN})(?:\s*(?:-|–|—|a|até|ate)\s*R?\$?\s*(?P<v2>{_AMOUNT_TOKEN}))?",
            re.IGNORECASE,
        ),
    ),
    (
        "EUR",
        re.compile(
            rf"(?:EUR|€)\s*(?P<v1>{_AMOUNT_TOKEN})(?:\s*(?:-|–|—|a|até|ate|to)\s*(?:EUR|€)?\s*(?P<v2>{_AMOUNT_TOKEN}))?",
            re.IGNORECASE,
        ),
    ),
    (
        "EUR",
        re.compile(
            rf"(?P<v1>{_AMOUNT_TOKEN})(?:\s*(?:-|–|—|a|até|ate|to)\s*(?P<v2>{_AMOUNT_TOKEN}))?\s*(?:€|\bEUR\b)",
            re.IGNORECASE,
        ),
    ),
    (
        "USD",
        re.compile(
            rf"(?:US\$|\bUSD\b|(?<![A-Za-z])\$)\s*(?P<v1>{_AMOUNT_TOKEN})(?:\s*(?:-|–|—|a|até|ate|to)\s*(?:US\$|\bUSD\b|(?<![A-Za-z])\$)?\s*(?P<v2>{_AMOUNT_TOKEN}))?",
            re.IGNORECASE,
        ),
    ),
    (
        "USD",
        re.compile(
            rf"(?P<v1>{_AMOUNT_TOKEN})(?:\s*(?:-|–|—|a|até|ate|to)\s*(?P<v2>{_AMOUNT_TOKEN}))?\s*\bUSD\b",
            re.IGNORECASE,
        ),
    ),
    (
        "AUTO",
        re.compile(
            r"\b(?P<v1>\d{1,2}(?:[.,]\d)?\s*[kK])\s*(?:-|–|—|a|até|ate|to)\s*(?P<v2>\d{1,2}(?:[.,]\d)?\s*[kK])\b"
        ),
    ),
)

_BENEFIT_CONTEXT_RE = re.compile(
    r"\b(?:va|vr|vt|vale[\s-]*(?:refeicao|alimentacao|transporte|cultura|home)|"
    r"auxilio|ajuda\s+de\s+custo|gympass|wellhub|totalpass|plano\s+(?:de\s+)?(?:saude|odonto)|"
    r"plano\s+odontologico|convenio|desconto|bonus|plr|ppr|reembolso|beneficio|beneficios|"
    r"cesta\s+basica|creche|voucher|cartao\s+(?:caju|flash|swile|beneficio)|caju|flash|swile|"
    r"ifood\s+beneficios|home\s+office|teletrabalho|diaria|estacionamento|combustivel|"
    r"seguro\s+de\s+vida|cashback|taxa|multa|assinatura|mensalidade|ingresso|"
    r"ticket|alelo|sodexo|pluxee|vr\s+beneficios)\b"
)
_SALARY_CONTEXT_RE = re.compile(
    r"\b(?:salario|remuneracao|faixa\s+salarial|pretensao|bolsa(?:[\s-]*auxilio)?|"
    r"vencimento|compensation|salary|pay(?:\s+range)?|base\s+pay|ganhos)\b"
)
_HOURLY_SUFFIX_RE = re.compile(
    r"^\s*(?:/\s*(?:h|hr|hora|hour)\b|(?:por|p/)\s*hora\b|per\s+hour\b|hourly\b)",
    re.IGNORECASE,
)
_DAILY_SUFFIX_RE = re.compile(
    r"^\s*(?:/\s*(?:dia|day|d)\b|(?:por|ao|p/)\s*dia\b|diari[ao]\b|per\s+day\b|daily\b)",
    re.IGNORECASE,
)
_MAGNITUDE_SUFFIX_RE = re.compile(
    r"^(?:[mMbBtT]\b|MM\b|\s*(?:mi(?:lh(?:ão|ao|ões|oes))?|bi(?:lh(?:ão|ao|ões|oes))?|million|billion)\b)",
    re.IGNORECASE,
)
_MONTHLY_SUFFIX_RE = re.compile(
    r"^\s*(?:/\s*(?:mes|m[eê]s|mo|month)\b|(?:por|ao|p/)\s*m[eê]s\b|mensal\b|monthly\b|per\s+month\b)",
    re.IGNORECASE,
)
_ANNUAL_SUFFIX_RE = re.compile(
    r"^\s*(?:/\s*(?:ano|yr|year|a)\b|(?:por|ao|p/)\s*ano\b|anual\b|annual(?:ly)?\b|yearly\b|per\s+year\b|p\.?\s*a\.?\b)",
    re.IGNORECASE,
)
_FROM_MIN_PREFIX_RE = re.compile(r"\b(?:a\s+partir\s+de|partir\s+de|desde|minimo\s+de|from)\s*$")
_ESTAGIO_RE = re.compile(r"\b(?:estagio|estagiari[oa]|bolsa[\s-]*auxilio|intern(?:ship)?)\b")
# Públicos para reuso (ex.: red_flags); os nomes com "_" ficam como aliases.
PJ_RE = re.compile(r"\b(?:pj|pessoa\s+juridica|cooperado|contractor)\b")
CLT_RE = re.compile(r"\b(?:clt|carteira\s+assinada|fgts|decimo\s+terceiro|13o)\b")
_PJ_RE = PJ_RE
_CLT_RE = CLT_RE


@dataclass(frozen=True)
class ParsedSalary:
    """Faixa salarial mensal normalizada extraída de texto real da vaga."""

    currency: str
    min_val: int
    max_val: int
    was_hourly: bool = False
    was_annual: bool = False
    is_from_min: bool = False
    raw_min: float = 0.0
    raw_max: float = 0.0


def parse_number_token(token: str) -> float | None:
    """Converte número em formato BR/US (ex.: 4.000,00, 5,000, 4.5k, 72,50) em float."""
    raw = (token or "").strip().replace(" ", "")
    if not raw:
        return None
    multiplier = 1.0
    if raw[-1] in ("k", "K"):
        multiplier = 1000.0
        raw = raw[:-1].strip()
    if not raw:
        return None

    has_dot = "." in raw
    has_comma = "," in raw
    if has_dot and has_comma:
        last_dot = raw.rfind(".")
        last_comma = raw.rfind(",")
        if last_comma > last_dot:
            dec_part = raw[last_comma + 1 :]
            if not (1 <= len(dec_part) <= 2 and dec_part.isdigit()):
                return None
            normalized = raw[:last_comma].replace(".", "") + "." + dec_part
        else:
            dec_part = raw[last_dot + 1 :]
            if not (1 <= len(dec_part) <= 2 and dec_part.isdigit()):
                return None
            normalized = raw[:last_dot].replace(",", "") + "." + dec_part
    elif has_comma:
        if re.fullmatch(r"\d{1,3}(?:,\d{3})+", raw):
            normalized = raw.replace(",", "")
        elif re.fullmatch(r"\d+,\d{1,2}", raw):
            normalized = raw.replace(",", ".")
        else:
            return None
    elif has_dot:
        if re.fullmatch(r"\d{1,3}(?:\.\d{3})+", raw):
            normalized = raw.replace(".", "")
        elif re.fullmatch(r"\d+\.\d{1,2}", raw):
            normalized = raw
        else:
            return None
    elif raw.isdigit():
        normalized = raw
    else:
        return None

    try:
        value = float(normalized) * multiplier
    except ValueError:
        return None
    if math.isnan(value) or math.isinf(value) or value <= 0:
        return None
    return value


def _is_benefit_context(text: str, match_start: int) -> bool:
    """Retorna True se o trecho imediatamente anterior ao valor indicar benefício/ruído."""
    window_raw = text[max(0, match_start - 55) : match_start]
    # Para no último separador forte de linha/sentença para não vazar benefício de outra linha
    for sep in ("\n", "•", "|", ";"):
        if sep in window_raw:
            window_raw = window_raw.rsplit(sep, 1)[-1]
    window_norm = normalize_text(window_raw)
    benefit_matches = list(_BENEFIT_CONTEXT_RE.finditer(window_norm))
    if not benefit_matches:
        return False
    last_benefit = benefit_matches[-1].end()
    salary_matches = list(_SALARY_CONTEXT_RE.finditer(window_norm))
    # `end >= last_benefit` cobre "bolsa auxílio" (o termo de salário contém o "auxílio").
    if salary_matches and salary_matches[-1].end() >= last_benefit:
        return False
    return True


def _format_int_br(value: int) -> str:
    return f"{int(value):,}".replace(",", ".")


def format_salary_display(
    min_val: int,
    max_val: int,
    currency: str,
    *,
    is_from_min: bool = False,
) -> str:
    """Formata faixa salarial para exibição humana em PT-BR."""
    symbol = CURRENCY_SYMBOLS.get(currency, currency)
    low_str = f"{symbol} {_format_int_br(min_val)}"
    if min_val == max_val:
        return f"A partir de {low_str}" if is_from_min else low_str
    high_str = f"{symbol} {_format_int_br(max_val)}"
    return f"{low_str} – {high_str}"


def _format_amount_br(value: float) -> str:
    if abs(value - round(value)) < 0.005:
        return _format_int_br(int(round(value)))
    whole, cents = f"{value:.2f}".split(".")
    return f"{_format_int_br(int(whole))},{cents}"


def format_converted_display(parsed: ParsedSalary) -> str:
    """Mostra o valor original da vaga e o mensal aproximado: `R$ 72,50/h (~R$ 11.600/mês)`."""
    symbol = CURRENCY_SYMBOLS.get(parsed.currency, parsed.currency)
    unit = "/h" if parsed.was_hourly else "/ano"
    low = f"{symbol} {_format_amount_br(parsed.raw_min)}"
    if abs(parsed.raw_max - parsed.raw_min) < 0.005:
        original = f"{low}{unit}"
    else:
        original = f"{low} – {symbol} {_format_amount_br(parsed.raw_max)}{unit}"
    if parsed.is_from_min:
        original = f"A partir de {original}"
    monthly = format_salary_display(parsed.min_val, parsed.max_val, parsed.currency)
    return f"{original} (~{monthly}/mês)"


def parse_salary(
    raw_text: str,
    *,
    seniority: str = "nao_informado",
    modality: str = "nao_informado",
    require_context: bool = False,
) -> ParsedSalary | None:
    """Extrai e normaliza faixa salarial mensal plausível, descartando benefícios e micro-valores.

    `require_context=True` é para texto livre (descrição): só aceita valor com palavra de
    salário por perto e nunca usa o padrão sem moeda (`20k-40k`), para não exibir como
    "informado" um número que não é salário (usuários, faturamento, orçamento).
    """
    text = (raw_text or "").strip()[:MAX_PARSE_CHARS]
    if not text:
        return None

    text_norm = normalize_text(text)
    is_internship = seniority == "estagio" or bool(_ESTAGIO_RE.search(text_norm))

    candidates: list[tuple[int, str, re.Match[str]]] = []
    for curr_hint, pattern in _CANDIDATE_PATTERNS:
        if require_context and curr_hint == "AUTO":
            continue
        for match in pattern.finditer(text):
            candidates.append((match.start(), curr_hint, match))
    candidates.sort(key=lambda item: item[0])

    for start_pos, curr_hint, match in candidates:
        if _is_benefit_context(text, start_pos):
            continue
        if require_context and not has_salary_context(text, start_pos, match.end()):
            continue

        suffix = text[match.end() : match.end() + 28]
        if _DAILY_SUFFIX_RE.search(suffix) or _MAGNITUDE_SUFFIX_RE.search(suffix):
            continue

        v1 = parse_number_token(match.group("v1"))
        if v1 is None:
            continue
        v2_raw = match.group("v2")
        v2 = parse_number_token(v2_raw) if v2_raw else v1
        if v2 is None:
            continue
        low, high = (v1, v2) if v1 <= v2 else (v2, v1)

        if curr_hint == "AUTO":
            currency = "USD" if modality == "remoto_internacional" else "BRL"
        else:
            currency = curr_hint

        was_hourly = bool(_HOURLY_SUFFIX_RE.search(suffix))
        was_monthly = bool(_MONTHLY_SUFFIX_RE.search(suffix))
        was_annual = bool(_ANNUAL_SUFFIX_RE.search(suffix))

        if was_hourly:
            h_min, h_max = (15.0, 600.0) if currency == "BRL" else (8.0, 250.0)
            if not (h_min <= low <= h_max and h_min <= high <= h_max):
                continue
            min_monthly = int(round(low * 160.0))
            max_monthly = int(round(high * 160.0))
        else:
            annual_threshold = 60000.0 if currency == "BRL" else 25000.0
            if was_annual or (not was_monthly and low >= annual_threshold):
                was_annual = True
                min_monthly = int(round(low / 12.0))
                max_monthly = int(round(high / 12.0))
            else:
                min_monthly = int(round(low))
                max_monthly = int(round(high))

        if currency == "BRL":
            floor = 600 if is_internship else 1500
            ceiling = 120000
        else:
            floor = 500
            ceiling = 50000

        if min_monthly < floor or max_monthly > ceiling:
            continue
        if max_monthly > min_monthly and (max_monthly / min_monthly) > 4.0:
            continue

        prefix_norm = normalize_text(text[max(0, start_pos - 24) : start_pos])
        is_from_min = (v2_raw is None) and bool(_FROM_MIN_PREFIX_RE.search(prefix_norm))
        return ParsedSalary(
            currency=currency,
            min_val=min_monthly,
            max_val=max_monthly,
            was_hourly=was_hourly,
            was_annual=was_annual,
            is_from_min=is_from_min,
            raw_min=float(low),
            raw_max=float(high),
        )

    return None


def detect_regime(job: dict[str, Any]) -> str:
    """Detecta regime de contratação (clt, pj, estagio ou nao_informado)."""
    seniority = str(job.get("seniority") or "nao_informado")
    title_norm = normalize_text(str(job.get("title") or ""))
    salary_norm = normalize_text(str(job.get("salary") or ""))
    desc_norm = normalize_text(str(job.get("description") or ""))

    if seniority == "estagio" or _ESTAGIO_RE.search(title_norm) or _ESTAGIO_RE.search(salary_norm):
        return "estagio"

    sal_pj = bool(_PJ_RE.search(salary_norm))
    sal_clt = bool(_CLT_RE.search(salary_norm))
    if sal_pj and not sal_clt:
        return "pj"
    if sal_clt and not sal_pj:
        return "clt"

    combined = f"{title_norm} {desc_norm}"
    has_pj = bool(_PJ_RE.search(combined))
    has_clt = bool(_CLT_RE.search(combined))
    if has_pj and not has_clt:
        return "pj"
    if has_clt and not has_pj:
        return "clt"
    return "nao_informado"


def _safe_model_number(value: Any) -> float | None:
    """Número finito vindo do modelo; rejeita bool, NaN/inf e inteiros gigantes sem estourar."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if isinstance(value, int):
        return float(value) if -(10**9) <= value <= 10**9 else None
    return value if math.isfinite(value) else None


def sanitize_gemini_salary_estimate(raw: Any) -> dict[str, Any] | None:
    """Valida e sanitiza estimativa salarial do Gemini contra alucinações e prompt injection."""
    if not isinstance(raw, dict):
        return None

    raw_min = _safe_model_number(raw.get("min"))
    raw_max = _safe_model_number(raw.get("max"))
    if raw_min is None or raw_max is None:
        return None

    min_val = int(round(raw_min))
    max_val = int(round(raw_max))
    if min_val <= 0 or max_val <= min_val:
        return None
    if (max_val / min_val) > _GEMINI_MAX_RATIO:
        return None

    currency = raw.get("currency")
    if not isinstance(currency, str):
        return None
    currency = currency.strip().upper()
    if currency not in VALID_CURRENCIES:
        return None

    low_bound, high_bound = _GEMINI_BOUNDS[currency]
    if min_val < low_bound or max_val > high_bound:
        return None

    raw_regime = raw.get("regime")
    if raw_regime is None or raw_regime == "":
        regime = "nao_informado"
    elif isinstance(raw_regime, str):
        regime = raw_regime.strip().lower()
        if regime not in VALID_REGIMES:
            return None
    else:
        return None

    raw_rationale = raw.get("rationale")
    if raw_rationale is None:
        rationale = ""
    elif isinstance(raw_rationale, str):
        cleaned = _CONTROL_CHARS_RE.sub("", raw_rationale[:_RATIONALE_RAW_MAX])
        # Remove formatação invisível (U+202E, U+200B…) que poderia falsificar a exibição.
        cleaned = "".join(ch for ch in cleaned if unicodedata.category(ch) != "Cf")
        cleaned = _HTML_TAG_RE.sub("", cleaned)
        rationale = " ".join(cleaned.split())[:180]
    else:
        return None

    return {
        "min": min_val,
        "max": max_val,
        "currency": currency,
        "regime": regime,
        "rationale": rationale,
    }


@functools.lru_cache(maxsize=1)
def load_salary_benchmarks() -> dict[str, Any]:
    """Carrega tabela estática de benchmarks salariais em memória."""
    return json.loads(BENCHMARKS_PATH.read_text(encoding="utf-8"))


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return sorted_vals[0]
    pos = (len(sorted_vals) - 1) * pct
    lo = math.floor(pos)
    hi = math.ceil(pos)
    if lo == hi:
        return sorted_vals[lo]
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (pos - lo)


class SalaryRadarIndex:
    """Índice em memória de faixas P25–P75 derivadas de vagas reais do SQLite local."""

    def __init__(self, samples: Iterable[dict[str, Any]]) -> None:
        self._buckets: dict[tuple[str, str, str, str], list[tuple[int, int]]] = {}
        seen_fp: set[str] = set()
        seen_dedup: set[tuple[str, str, str, str, str, str, int, int]] = set()

        for row in samples:
            fp = str(row.get("fingerprint") or "").strip()
            if fp and fp in seen_fp:
                continue

            seniority = str(row.get("seniority") or "nao_informado")
            modality = str(row.get("modality") or "nao_informado")
            parsed = parse_salary(
                str(row.get("salary") or ""),
                seniority=seniority,
                modality=modality,
            )
            if parsed is None:
                continue

            track = str(row.get("track") or "").strip()
            modality_bucket = "intl" if modality == "remoto_internacional" else "br"
            key = (track, seniority, modality_bucket, parsed.currency)

            dedup_key = (
                track,
                seniority,
                modality_bucket,
                parsed.currency,
                normalize_text(str(row.get("company") or "")),
                normalize_text(str(row.get("title") or "")),
                parsed.min_val,
                parsed.max_val,
            )
            if dedup_key in seen_dedup:
                continue

            if fp:
                seen_fp.add(fp)
            seen_dedup.add(dedup_key)
            self._buckets.setdefault(key, []).append((parsed.min_val, parsed.max_val))

    def lookup(
        self,
        *,
        track: str,
        seniority: str,
        modality: str,
        currency: str,
    ) -> tuple[int, int, int] | None:
        """Retorna (min_val, max_val, sample_size) quando houver >= 3 amostras deduplicadas."""
        modality_bucket = "intl" if modality == "remoto_internacional" else "br"
        bucket = self._buckets.get((track, seniority, modality_bucket, currency))
        if not bucket or len(bucket) < MIN_RADAR_SAMPLES:
            return None

        sorted_mins = sorted(float(lo) for lo, _hi in bucket)
        sorted_maxs = sorted(float(hi) for _lo, hi in bucket)
        p25 = _percentile(sorted_mins, 0.25)
        p75 = _percentile(sorted_maxs, 0.75)

        step = 100 if currency == "BRL" else 50
        est_min = max(step, int(math.floor(p25 / step) * step))
        est_max = max(est_min + step, int(math.ceil(p75 / step) * step))

        if est_max < est_min * (1.0 + MIN_RADAR_WIDTH_RATIO):
            center = (p25 + p75) / 2.0
            half_span = max(center * 0.08, float(step))
            est_min = max(step, int(math.floor((center - half_span) / step) * step))
            est_max = int(math.ceil((center + half_span) / step) * step)
            while est_max < est_min * (1.0 + MIN_RADAR_WIDTH_RATIO):
                est_max += step

        return est_min, est_max, len(bucket)


def build_radar_index(samples: Iterable[dict[str, Any]]) -> SalaryRadarIndex:
    """Constrói SalaryRadarIndex a partir de amostras retornadas por db.list_salary_samples()."""
    return SalaryRadarIndex(samples)


def _track_label(track_id: str) -> str:
    if not track_id:
        return ""
    track = get_tracks().get(track_id)
    return track.name if track else track_id


def _build_salary_info(
    *,
    source: str,
    source_label: str,
    is_estimate: bool,
    currency: str,
    min_val: int,
    max_val: int,
    regime: str,
    sample_size: int,
    explanation: str,
    is_from_min: bool = False,
    display: str | None = None,
    ai_provider: str = "",
) -> dict[str, Any]:
    safe_regime = regime if regime in VALID_REGIMES else "nao_informado"
    return {
        "source": source,
        "source_label": source_label,
        "ai_provider": ai_provider,
        "is_estimate": is_estimate,
        "currency": currency,
        "period": "monthly",
        "min": int(min_val),
        "max": int(max_val),
        "display": display
        or format_salary_display(min_val, max_val, currency, is_from_min=is_from_min),
        "regime": safe_regime,
        "regime_label": REGIME_LABELS[safe_regime],
        "sample_size": int(sample_size),
        "explanation": explanation,
    }


def _try_gemini_estimate(
    job: dict[str, Any], seniority: str, modality: str
) -> dict[str, Any] | None:
    analysis_source = job.get("analysis_source")
    if analysis_source not in AI_ANALYSIS_SOURCES:
        return None
    raw_json = job.get("ai_salary_json")
    if not raw_json:
        return None
    if isinstance(raw_json, str):
        try:
            parsed = json.loads(raw_json)
        except json.JSONDecodeError:
            return None
    elif isinstance(raw_json, dict):
        parsed = raw_json
    else:
        return None

    clean = sanitize_gemini_salary_estimate(parsed)
    if clean is None:
        return None
    # Mesma segregação das camadas locais: vaga BR em BRL; USD/EUR só para remoto internacional.
    allowed = {"USD", "EUR"} if modality == "remoto_internacional" else {"BRL"}
    if clean["currency"] not in allowed:
        return None

    regime = clean["regime"]
    if seniority == "estagio":
        regime = "estagio"
    label = ANALYSIS_LABELS.get(str(analysis_source), "IA")
    explanation = (
        clean["rationale"]
        or f"Estimativa gerada pela análise {label} com base nos requisitos e senioridade da vaga."
    )
    return _build_salary_info(
        source="ai",
        source_label=f"Estimativa {label}",
        ai_provider=ANALYSIS_SOURCE_PROVIDER.get(str(analysis_source), ""),
        is_estimate=True,
        currency=clean["currency"],
        min_val=clean["min"],
        max_val=clean["max"],
        regime=regime,
        sample_size=0,
        explanation=explanation,
    )


def estimate_salary(
    job: dict[str, Any],
    *,
    radar: SalaryRadarIndex | None = None,
) -> dict[str, Any]:
    """Calcula `salary_info` respeitando a prioridade: reported > gemini > local_radar > local_benchmark."""
    seniority = str(job.get("seniority") or "nao_informado")
    modality = str(job.get("modality") or "nao_informado")
    track = str(job.get("track") or "").strip()
    regime = detect_regime(job)

    # Camada 1: salário real informado na vaga (sempre vence qualquer estimativa)
    parsed = parse_salary(str(job.get("salary") or ""), seniority=seniority, modality=modality)
    if parsed is None:
        description = str(job.get("description") or "")
        parsed = parse_salary(
            description, seniority=seniority, modality=modality, require_context=True
        )
    if parsed is not None:
        if parsed.was_hourly:
            explanation = "Valor por hora informado na vaga, convertido para base mensal (160h/mês)."
        elif parsed.was_annual:
            explanation = "Valor anual informado na vaga, convertido para base mensal (/12)."
        elif parsed.is_from_min:
            explanation = "Piso salarial informado diretamente na vaga."
        else:
            explanation = "Valor informado diretamente na vaga."
        return _build_salary_info(
            source="reported",
            source_label="Informado na vaga",
            is_estimate=False,
            currency=parsed.currency,
            min_val=parsed.min_val,
            max_val=parsed.max_val,
            regime=regime,
            sample_size=0,
            explanation=explanation,
            is_from_min=parsed.is_from_min,
            display=(
                format_converted_display(parsed)
                if (parsed.was_hourly or parsed.was_annual)
                else None
            ),
        )

    # Camada 2: estimativa Gemini (aprofundamento opcional sanitizado)
    gemini_info = _try_gemini_estimate(job, seniority, modality)
    if gemini_info is not None:
        return gemini_info

    # Camada 3: radar local (P25–P75 de >= 3 vagas reais na mesma chave)
    modality_bucket = "intl" if modality == "remoto_internacional" else "br"
    currency = "USD" if modality_bucket == "intl" else "BRL"
    if radar is not None:
        radar_hit = radar.lookup(
            track=track,
            seniority=seniority,
            modality=modality,
            currency=currency,
        )
        if radar_hit is not None:
            r_min, r_max, sample_size = radar_hit
            caveats: list[str] = []
            if not track:
                caveats.append("trilha não identificada")
            if seniority == "nao_informado":
                caveats.append("senioridade não informada")
            suffix = f" ({', '.join(caveats)})." if caveats else "."
            return _build_salary_info(
                source="local_radar",
                source_label="Estimativa local",
                is_estimate=True,
                currency=currency,
                min_val=r_min,
                max_val=r_max,
                regime=regime,
                sample_size=sample_size,
                explanation=(
                    f"Faixa P25–P75 calculada a partir de {sample_size} vagas reais no seu radar local{suffix}"
                ),
            )

    # Camada 4: benchmark local estático (100% offline)
    benchmarks = load_salary_benchmarks()
    tracks_table = benchmarks.get("tracks") or {}
    pj_multiplier = float(benchmarks.get("pj_multiplier") or 1.30)

    has_known_track = bool(track) and track in tracks_table
    track_entry = tracks_table[track] if has_known_track else tracks_table["default"]
    bucket_table = track_entry[modality_bucket]
    has_known_level = seniority in LEVEL_LABELS and seniority in bucket_table
    raw_low, raw_high = bucket_table[seniority] if has_known_level else bucket_table["nao_informado"]

    step = 100 if currency == "BRL" else 50
    est_min = int(raw_low)
    est_max = int(raw_high)
    applied_pj = False
    if regime == "pj" and seniority != "estagio" and modality_bucket == "br":
        est_min = int(round((est_min * pj_multiplier) / step) * step)
        est_max = int(round((est_max * pj_multiplier) / step) * step)
        applied_pj = True

    market_tag = "remoto internacional (USD)" if modality_bucket == "intl" else "mercado BR"
    t_label = _track_label(track) if has_known_track else ""
    l_label = LEVEL_LABELS.get(seniority, "") if has_known_level else ""

    if t_label and l_label:
        explanation = f"Referência de {market_tag} para {t_label} ({l_label}); a vaga não informou salário."
    elif t_label and not l_label:
        explanation = (
            f"Referência ampla de {market_tag} para {t_label} (senioridade não informada na vaga)."
        )
    elif not t_label and l_label:
        explanation = (
            f"Referência geral de tecnologia ({market_tag}, {l_label}; trilha não identificada na vaga)."
        )
    else:
        explanation = (
            f"Referência geral de tecnologia ({market_tag}; trilha e senioridade não informadas na vaga)."
        )

    if applied_pj:
        explanation = f"{explanation} Faixa ajustada para PJ (+30%)."

    return _build_salary_info(
        source="local_benchmark",
        source_label="Estimativa local",
        is_estimate=True,
        currency=currency,
        min_val=est_min,
        max_val=est_max,
        regime="estagio" if seniority == "estagio" else regime,
        sample_size=0,
        explanation=explanation,
    )
