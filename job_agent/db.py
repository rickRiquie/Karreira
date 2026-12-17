"""Camada de persistência SQLite com WAL e conexões curtas thread-safe."""

from __future__ import annotations

import hashlib
import json
import os
import re
import sqlite3
import unicodedata
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from job_agent.http_security import UnsafeDestinationError, validate_external_http_url
from job_agent.models import AI_ANALYSIS_SOURCES, JobAnalysis, VALID_STATUSES, analysis_label

_TRACKING_PARAM_PREFIXES = ("utm_",)
_TRACKING_PARAM_NAMES = frozenset(
    {"fbclid", "gclid", "mc_cid", "mc_eid", "ref", "source", "trk", "referrer"}
)
_MANUAL_ORDER_SQL = "CASE WHEN position > 0 THEN 0 ELSE 1 END ASC, position ASC, match_score DESC, created_at DESC"
_MAX_REORDER_IDS = 1000
MAX_KIT_JSON_BYTES = 256 * 1024
# has_kit na mesma consulta das vagas (EXISTS pela PK de application_kits, sem N+1)
_JOB_SELECT = "jobs.*, EXISTS(SELECT 1 FROM application_kits k WHERE k.job_id = jobs.id) AS has_kit"


def utc_now_iso() -> str:
    """Retorna timestamp ISO 8601 em UTC sem microssegundos."""
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _enforce_private_db_permissions(db_path: Path) -> None:
    """Restringe permissões do diretório data/ (0o700) e arquivos SQLite (0o600)."""
    try:
        if db_path.parent.name == "data" and db_path.parent.exists():
            os.chmod(db_path.parent, 0o700)
    except OSError:
        pass
    for candidate in (db_path, Path(f"{db_path}-wal"), Path(f"{db_path}-shm")):
        try:
            if candidate.exists():
                os.chmod(candidate, 0o600)
        except OSError:
            pass


def _sanitize_job_url(url: str) -> str:
    """Mantém apenas URLs HTTP/HTTPS públicas válidas, bloqueando localhost/IPs privados/javascript."""
    raw = (url or "").strip()
    if not raw:
        return ""
    try:
        validate_external_http_url(raw)
    except UnsafeDestinationError:
        return ""
    return raw[:2048]


def normalize_url(url: str) -> str:
    """Normaliza uma URL externa pública removendo parâmetros de tracking e barra final."""
    raw = (url or "").strip()
    if not raw:
        return ""
    try:
        validate_external_http_url(raw)
    except UnsafeDestinationError:
        return ""
    parsed = urlsplit(raw)
    scheme = parsed.scheme.lower()
    netloc = parsed.netloc.lower()

    path = parsed.path.rstrip("/") or "/"
    filtered_params = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=False)
        if not k.lower().startswith(_TRACKING_PARAM_PREFIXES)
        and k.lower() not in _TRACKING_PARAM_NAMES
    ]
    filtered_params.sort()
    query = urlencode(filtered_params)
    return urlunsplit((scheme, netloc, path, query, ""))


def compute_fingerprint(url: str, source: str, company: str, title: str) -> str:
    """Gera identificador único determinístico para deduplicação de vagas."""
    norm_url = normalize_url(url)
    if norm_url:
        payload = f"url:{norm_url}"
    else:
        src = " ".join((source or "").lower().split())
        comp = " ".join((company or "").lower().split())
        ttl = " ".join((title or "").lower().split())
        payload = f"meta:{src}|{comp}|{ttl}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


# ---------------------------------------------------------------- mesma vaga em portais diferentes

# Janela em que a mesma empresa + mesmo cargo (+ mesma cidade) conta como a mesma vaga.
CROSS_SOURCE_DEDUP_DAYS = 60
_NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")
_ANON_COMPANY_KEYS = frozenset({
    "", "naoinformada", "naoinformado", "confidencial", "empresaconfidencial", "sigilosa",
    "empresasigilosa", "anonima", "empresaanonima",
})
_TITLE_SYNONYMS = {
    "jr": "junior", "sr": "senior", "pl": "pleno", "dev": "desenvolvedor", "desenvolvedora": "desenvolvedor",
    "engenheira": "engenheiro", "analista": "analista", "estagiaria": "estagiario", "estagio": "estagiario",
}
# Palavras que os portais acrescentam ao título sem mudar a vaga.
_TITLE_NOISE = frozenset({
    "remoto", "remota", "hibrido", "hibrida", "presencial", "home", "office", "vaga", "oportunidade",
    "urgente", "brasil", "de", "da", "do", "das", "dos", "em", "para", "e", "a", "o", "na", "no",
})
_COMPANY_NOISE = frozenset({"ltda", "sa", "me", "eireli", "inc", "llc", "ltd", "brasil", "br"})


def _fold_tokens(value: Any) -> list[str]:
    text = unicodedata.normalize("NFKD", str(value or "")).encode("ascii", "ignore").decode("ascii").lower()
    return [tok for tok in _NON_ALNUM_RE.sub(" ", text).split() if tok]


def job_identity_key(company: Any, title: Any) -> str:
    """Chave "empresa|cargo" que ignora acento, hífen, sufixo societário e palavras de modalidade.

    "Desenvolvedor Back-end Jr (Remoto)" na "Acme Tech Ltda." e "Desenvolvedor Backend Júnior"
    na "ACME TECH" geram a mesma chave. Empresa anônima não gera chave (não dá para afirmar que é igual).
    """
    company_key = "".join(t for t in _fold_tokens(company) if t not in _COMPANY_NOISE and len(t) > 1)
    if company_key in _ANON_COMPANY_KEYS:
        return ""
    title_tokens = [_TITLE_SYNONYMS.get(t, t) for t in _fold_tokens(title)]
    title_key = "".join(t for t in title_tokens if t not in _TITLE_NOISE)
    if not title_key:
        return ""
    return f"{company_key}|{title_key}"[:400]


def _city_key(location: Any, modality: Any) -> str:
    """Cidade da vaga para comparar portais; vazio quando remota ou sem cidade (combina com qualquer uma)."""
    if str(modality or "").strip().lower() == "remoto":
        return ""
    first = re.split(r"[,/|()\-–]", str(location or ""), maxsplit=1)[0]
    tokens = [t for t in _fold_tokens(first) if t not in ("brasil", "br")]
    key = " ".join(tokens)
    return "" if not key or key.startswith("remot") else key


def _same_city(a_location: Any, a_modality: Any, b_location: Any, b_modality: Any) -> bool:
    a = _city_key(a_location, a_modality)
    b = _city_key(b_location, b_modality)
    return not a or not b or a == b


def _parse_iso(raw: Any) -> datetime | None:
    try:
        parsed = datetime.fromisoformat(str(raw or "").strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _safe_json_loads(raw: str | None, default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return default


def _row_to_job_dict(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "fingerprint": row["fingerprint"],
        "source": row["source"],
        "title": row["title"],
        "company": row["company"],
        "url": row["url"],
        "location": row["location"],
        "modality": row["modality"],
        "seniority": row["seniority"],
        "salary": row["salary"],
        "description": row["description"],
        "tags": _safe_json_loads(row["tags_json"], []),
        "match_score": row["match_score"],
        "analysis_source": row["analysis_source"],
        "analysis_label": analysis_label(row["analysis_source"]),
        "has_kit": bool(row["has_kit"]) if "has_kit" in row.keys() else False,
        "ai_summary": row["ai_summary"],
        "ai_strengths": _safe_json_loads(row["ai_strengths_json"], []),
        "ai_gaps": _safe_json_loads(row["ai_gaps_json"], []),
        "ai_cv_tips": _safe_json_loads(row["ai_cv_tips_json"], []),
        "ai_pitch": row["ai_pitch"],
        "ai_salary_json": row["ai_salary_json"] if "ai_salary_json" in row.keys() else "",
        "status": row["status"],
        "notes": row["notes"],
        "published_at": row["published_at"],
        "track": row["track"] if "track" in row.keys() else "",
        "position": row["position"] if "position" in row.keys() else 0,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _row_to_run_dict(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "started_at": row["started_at"],
        "finished_at": row["finished_at"],
        "sources": _safe_json_loads(row["sources_json"], []),
        "status": row["status"],
        "total_fetched": row["total_fetched"],
        "filtered_out": row["filtered_out"],
        "new_jobs": row["new_jobs"],
        "updated_jobs": row["updated_jobs"],
        "ai_analyzed": row["ai_analyzed"],
        "errors": _safe_json_loads(row["errors_json"], []),
    }


class JobDatabase:
    """Gerencia operações SQLite de vagas e histórico de execuções."""

    def __init__(self, db_path: Path) -> None:
        self.db_path = Path(db_path)

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(self.db_path, timeout=30.0)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute("PRAGMA foreign_keys=ON;")
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
            _enforce_private_db_permissions(self.db_path)

    def init_db(self) -> None:
        """Cria tabelas e índices caso ainda não existam."""
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS jobs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    fingerprint TEXT NOT NULL UNIQUE,
                    source TEXT NOT NULL,
                    title TEXT NOT NULL,
                    company TEXT NOT NULL,
                    url TEXT NOT NULL DEFAULT '',
                    location TEXT NOT NULL DEFAULT '',
                    modality TEXT NOT NULL DEFAULT 'nao_informado',
                    seniority TEXT NOT NULL DEFAULT 'nao_informado',
                    salary TEXT NOT NULL DEFAULT '',
                    description TEXT NOT NULL DEFAULT '',
                    tags_json TEXT NOT NULL DEFAULT '[]',
                    match_score INTEGER NOT NULL DEFAULT 0,
                    analysis_source TEXT NOT NULL DEFAULT 'heuristic',
                    ai_summary TEXT NOT NULL DEFAULT '',
                    ai_strengths_json TEXT NOT NULL DEFAULT '[]',
                    ai_gaps_json TEXT NOT NULL DEFAULT '[]',
                    ai_cv_tips_json TEXT NOT NULL DEFAULT '[]',
                    ai_pitch TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'nova',
                    notes TEXT NOT NULL DEFAULT '',
                    published_at TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    track TEXT NOT NULL DEFAULT '',
                    position INTEGER NOT NULL DEFAULT 0,
                    ai_salary_json TEXT NOT NULL DEFAULT '',
                    identity_key TEXT NOT NULL DEFAULT ''
                );

                CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
                CREATE INDEX IF NOT EXISTS idx_jobs_score ON jobs(match_score DESC);
                CREATE INDEX IF NOT EXISTS idx_jobs_created ON jobs(created_at DESC);

                CREATE TABLE IF NOT EXISTS search_runs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    started_at TEXT NOT NULL,
                    finished_at TEXT NOT NULL DEFAULT '',
                    sources_json TEXT NOT NULL DEFAULT '[]',
                    status TEXT NOT NULL DEFAULT 'running',
                    total_fetched INTEGER NOT NULL DEFAULT 0,
                    filtered_out INTEGER NOT NULL DEFAULT 0,
                    new_jobs INTEGER NOT NULL DEFAULT 0,
                    updated_jobs INTEGER NOT NULL DEFAULT 0,
                    ai_analyzed INTEGER NOT NULL DEFAULT 0,
                    errors_json TEXT NOT NULL DEFAULT '[]'
                );
                """
            )
            self._migrate(conn)

    @staticmethod
    def _migrate(conn: sqlite3.Connection) -> None:
        """Migrações idempotentes de bancos criados por versões anteriores."""
        columns = {row[1] for row in conn.execute("PRAGMA table_info(jobs)")}
        if "track" not in columns:
            conn.execute("ALTER TABLE jobs ADD COLUMN track TEXT NOT NULL DEFAULT ''")
        if "position" not in columns:
            conn.execute("ALTER TABLE jobs ADD COLUMN position INTEGER NOT NULL DEFAULT 0")
        if "ai_salary_json" not in columns:
            conn.execute("ALTER TABLE jobs ADD COLUMN ai_salary_json TEXT NOT NULL DEFAULT ''")
        if "identity_key" not in columns:
            conn.execute("ALTER TABLE jobs ADD COLUMN identity_key TEXT NOT NULL DEFAULT ''")
            rows = conn.execute("SELECT id, company, title FROM jobs").fetchall()
            conn.executemany(
                "UPDATE jobs SET identity_key = ? WHERE id = ?",
                [(job_identity_key(r["company"], r["title"]), r["id"]) for r in rows],
            )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_jobs_identity ON jobs(identity_key)")
        conn.execute("UPDATE jobs SET modality = 'hibrido' WHERE modality = 'hibrido_santos'")
        conn.execute("UPDATE jobs SET modality = 'presencial' WHERE modality = 'presencial_santos'")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_jobs_track ON jobs(track)")
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_jobs_status_pos ON jobs(status, position ASC, match_score DESC)"
        )
        # Pacote de candidatura: um por vaga, apagado junto com a vaga (foreign_keys=ON).
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS application_kits (
                job_id INTEGER PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
                kit_json TEXT NOT NULL,
                source TEXT NOT NULL,
                ai_provider TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )

    def upsert_job(self, job_data: dict[str, Any]) -> tuple[int, bool]:
        """Insere ou atualiza vaga preservando status, notas e análise Gemini."""
        url = _sanitize_job_url(str(job_data.get("url") or ""))
        source = str(job_data.get("source") or "manual").strip()[:60]
        company = str(job_data.get("company") or "Não informada").strip()[:200]
        title = str(job_data.get("title") or "").strip()[:300]
        location = str(job_data.get("location") or "").strip()[:200]
        modality = str(job_data.get("modality") or "nao_informado").strip()[:40]
        seniority = str(job_data.get("seniority") or "nao_informado").strip()[:40]
        salary = str(job_data.get("salary") or "").strip()[:120]
        description = str(job_data.get("description") or "")[:25000]
        ai_summary = str(job_data.get("ai_summary") or "")[:4000]
        ai_pitch = str(job_data.get("ai_pitch") or "")[:4000]
        notes = str(job_data.get("notes") or "")[:10000]
        published_at = str(job_data.get("published_at") or "").strip()[:60]
        track = str(job_data.get("track") or "").strip()[:40]
        fingerprint = job_data.get("fingerprint") or compute_fingerprint(
            url, source, company, title
        )
        now = utc_now_iso()

        tags_json = json.dumps(job_data.get("tags") or [], ensure_ascii=False)
        strengths_json = json.dumps(
            job_data.get("ai_strengths") or [], ensure_ascii=False
        )
        gaps_json = json.dumps(job_data.get("ai_gaps") or [], ensure_ascii=False)
        tips_json = json.dumps(job_data.get("ai_cv_tips") or [], ensure_ascii=False)
        raw_ai_salary = job_data.get("ai_salary_json")
        if isinstance(raw_ai_salary, dict):
            ai_salary_json = json.dumps(raw_ai_salary, ensure_ascii=False)
        else:
            ai_salary_json = str(raw_ai_salary or "")[:2000]

        incoming_analysis_src = job_data.get("analysis_source") or "heuristic"
        initial_status = job_data.get("status") or "nova"
        if initial_status not in VALID_STATUSES:
            initial_status = "nova"

        identity_key = job_identity_key(company, title)

        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id, analysis_source FROM jobs WHERE fingerprint = ?",
                (fingerprint,),
            ).fetchone()

            if existing is None and identity_key:
                twin = self._find_cross_source_twin(conn, identity_key, location, modality)
                if twin is not None:
                    # Mesma vaga vinda de outro portal (ou republicada com outro link): mantém o registro
                    # original, com status, notas e análise, e só completa o que estava faltando.
                    conn.execute(
                        """
                        UPDATE jobs SET
                            description = CASE WHEN length(?) > length(description) THEN ? ELSE description END,
                            salary = CASE WHEN salary = '' THEN ? ELSE salary END,
                            location = CASE WHEN location = '' THEN ? ELSE location END,
                            published_at = CASE WHEN published_at = '' THEN ? ELSE published_at END,
                            updated_at = ?
                        WHERE id = ?
                        """,
                        (description, description, salary, location, published_at, now, twin),
                    )
                    return twin, False

            if existing is None:
                cursor = conn.execute(
                    """
                    INSERT INTO jobs (
                        fingerprint, source, title, company, url, location,
                        modality, seniority, salary, description, tags_json,
                        match_score, analysis_source, ai_summary,
                        ai_strengths_json, ai_gaps_json, ai_cv_tips_json,
                        ai_pitch, ai_salary_json, status, notes, published_at, created_at, updated_at, track,
                        identity_key
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        fingerprint,
                        source,
                        title,
                        company,
                        url,
                        location,
                        modality,
                        seniority,
                        salary,
                        description,
                        tags_json,
                        int(job_data.get("match_score") or 0),
                        incoming_analysis_src,
                        ai_summary,
                        strengths_json,
                        gaps_json,
                        tips_json,
                        ai_pitch,
                        ai_salary_json,
                        initial_status,
                        notes,
                        published_at,
                        now,
                        now,
                        track,
                        identity_key,
                    ),
                )
                return int(cursor.lastrowid), True

            job_id = int(existing["id"])
            # Nunca sobrescreve uma análise de IA (qualquer provedor) com a heurística da nova coleta.
            preserve_ai = (
                existing["analysis_source"] in AI_ANALYSIS_SOURCES
                and incoming_analysis_src not in AI_ANALYSIS_SOURCES
            )

            if preserve_ai:
                conn.execute(
                    """
                    UPDATE jobs SET
                        title = ?,
                        company = ?,
                        url = CASE WHEN ? != '' THEN ? ELSE url END,
                        location = CASE WHEN ? != '' THEN ? ELSE location END,
                        modality = ?,
                        seniority = ?,
                        salary = CASE WHEN ? != '' THEN ? ELSE salary END,
                        description = CASE WHEN length(?) > length(description) THEN ? ELSE description END,
                        tags_json = ?,
                        published_at = CASE WHEN ? != '' THEN ? ELSE published_at END,
                        track = CASE WHEN ? != '' THEN ? ELSE track END,
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        title,
                        company,
                        url,
                        url,
                        location,
                        location,
                        modality,
                        seniority,
                        salary,
                        salary,
                        description,
                        description,
                        tags_json,
                        published_at,
                        published_at,
                        track,
                        track,
                        now,
                        job_id,
                    ),
                )
            else:
                conn.execute(
                    """
                    UPDATE jobs SET
                        title = ?,
                        company = ?,
                        url = CASE WHEN ? != '' THEN ? ELSE url END,
                        location = CASE WHEN ? != '' THEN ? ELSE location END,
                        modality = ?,
                        seniority = ?,
                        salary = CASE WHEN ? != '' THEN ? ELSE salary END,
                        description = CASE WHEN length(?) > length(description) THEN ? ELSE description END,
                        tags_json = ?,
                        match_score = ?,
                        analysis_source = ?,
                        ai_summary = ?,
                        ai_strengths_json = ?,
                        ai_gaps_json = ?,
                        ai_cv_tips_json = ?,
                        ai_pitch = ?,
                        ai_salary_json = ?,
                        published_at = CASE WHEN ? != '' THEN ? ELSE published_at END,
                        track = CASE WHEN ? != '' THEN ? ELSE track END,
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        title,
                        company,
                        url,
                        url,
                        location,
                        location,
                        modality,
                        seniority,
                        salary,
                        salary,
                        description,
                        description,
                        tags_json,
                        int(job_data.get("match_score") or 0),
                        incoming_analysis_src,
                        ai_summary,
                        strengths_json,
                        gaps_json,
                        tips_json,
                        ai_pitch,
                        ai_salary_json,
                        published_at,
                        published_at,
                        track,
                        track,
                        now,
                        job_id,
                    ),
                )
            return job_id, False

    @staticmethod
    def _find_cross_source_twin(
        conn: sqlite3.Connection, identity_key: str, location: str, modality: str
    ) -> int | None:
        """Vaga já salva com a mesma empresa + cargo, na mesma cidade, nos últimos CROSS_SOURCE_DEDUP_DAYS dias."""
        cutoff = datetime.now(timezone.utc) - timedelta(days=CROSS_SOURCE_DEDUP_DAYS)
        rows = conn.execute(
            "SELECT id, location, modality, created_at FROM jobs WHERE identity_key = ? ORDER BY id ASC",
            (identity_key,),
        ).fetchall()
        for row in rows:
            created = _parse_iso(row["created_at"])
            if created is not None and created < cutoff:
                continue
            if _same_city(row["location"], row["modality"], location, modality):
                return int(row["id"])
        return None

    def update_job_analysis(self, job_id: int, analysis: JobAnalysis) -> bool:
        """Atualiza campos de análise de compatibilidade para uma vaga existente."""
        now = utc_now_iso()
        ai_salary_json = (
            json.dumps(analysis.salary_estimate, ensure_ascii=False)
            if analysis.salary_estimate
            else ""
        )
        with self._connect() as conn:
            cursor = conn.execute(
                """
                UPDATE jobs SET
                    match_score = ?,
                    analysis_source = ?,
                    ai_summary = ?,
                    ai_strengths_json = ?,
                    ai_gaps_json = ?,
                    ai_cv_tips_json = ?,
                    ai_pitch = ?,
                    ai_salary_json = ?,
                    track = CASE WHEN ? != '' THEN ? ELSE track END,
                    updated_at = ?
                WHERE id = ?
                """,
                (
                    max(0, min(100, int(analysis.match_score))),
                    analysis.analysis_source,
                    analysis.summary,
                    json.dumps(analysis.strengths, ensure_ascii=False),
                    json.dumps(analysis.gaps, ensure_ascii=False),
                    json.dumps(analysis.cv_tips, ensure_ascii=False),
                    analysis.pitch,
                    ai_salary_json,
                    analysis.track,
                    analysis.track,
                    now,
                    job_id,
                ),
            )
            return cursor.rowcount > 0

    def list_salary_samples(self) -> list[dict[str, Any]]:
        """Retorna amostras leves de vagas com salário informado para o radar local (somente leitura)."""
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT fingerprint, company, title, track, seniority, modality, salary
                FROM jobs
                WHERE salary != ''
                """
            ).fetchall()
            return [dict(r) for r in rows]

    def list_job_identities(self) -> list[dict[str, Any]]:
        """Identidade leve de todas as vagas, para detectar republicação (somente leitura)."""
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, source, company, title, fingerprint, created_at FROM jobs"
            ).fetchall()
            return [dict(r) for r in rows]

    def update_job_user_fields(
        self, job_id: int, status: str | None = None, notes: str | None = None
    ) -> dict[str, Any] | None:
        """Atualiza status e/ou anotações pessoais da vaga."""
        updates: list[str] = []
        params: list[Any] = []

        if status is not None:
            if status not in VALID_STATUSES:
                raise ValueError(
                    f"Status inválido '{status}'. Valores válidos: {', '.join(VALID_STATUSES)}"
                )
            updates.append("status = ?")
            params.append(status)

        if notes is not None:
            updates.append("notes = ?")
            params.append(str(notes)[:10000])

        if not updates:
            return self.get_job(job_id)

        with self._connect() as conn:
            existing = conn.execute("SELECT status FROM jobs WHERE id = ?", (job_id,)).fetchone()
            if existing is None:
                return None
            if status is not None and existing["status"] != status:
                updates.append("position = 0")
            updates.append("updated_at = ?")
            params.append(utc_now_iso())
            params.append(job_id)
            conn.execute(
                f"UPDATE jobs SET {', '.join(updates)} WHERE id = ?",
                tuple(params),
            )
            row = conn.execute(f"SELECT {_JOB_SELECT} FROM jobs WHERE id = ?", (job_id,)).fetchone()
            return _row_to_job_dict(row) if row else None

    def reorder_jobs(self, job_id: int, status: str, ordered_ids: list[int]) -> dict[str, Any] | None:
        """Move uma vaga para a coluna alvo e grava a ordenação manual da coluna de forma atômica."""
        if not isinstance(status, str) or status not in VALID_STATUSES:
            raise ValueError(
                f"Status inválido '{status}'. Valores válidos: {', '.join(VALID_STATUSES)}"
            )
        if isinstance(job_id, bool) or not isinstance(job_id, int) or job_id <= 0:
            raise ValueError("job_id deve ser um inteiro positivo.")
        if not isinstance(ordered_ids, list) or not ordered_ids:
            raise ValueError("ordered_ids deve ser uma lista não vazia de inteiros positivos.")
        if len(ordered_ids) > _MAX_REORDER_IDS:
            raise ValueError(f"ordered_ids excede o limite máximo de {_MAX_REORDER_IDS} itens.")

        seen: set[int] = set()
        for item in ordered_ids:
            if isinstance(item, bool) or not isinstance(item, int) or item <= 0:
                raise ValueError("ordered_ids deve conter apenas inteiros positivos.")
            if item in seen:
                raise ValueError("ordered_ids não pode conter IDs duplicados.")
            seen.add(item)
        if job_id not in seen:
            raise ValueError("ordered_ids deve conter o job_id informado.")

        with self._connect() as conn:
            exists = conn.execute("SELECT id FROM jobs WHERE id = ?", (job_id,)).fetchone()
            if exists is None:
                return None

            conn.execute(
                "UPDATE jobs SET status = ?, updated_at = ? WHERE id = ?",
                (status, utc_now_iso(), job_id),
            )
            col_rows = conn.execute(
                f"SELECT id FROM jobs WHERE status = ? ORDER BY {_MANUAL_ORDER_SQL}",
                (status,),
            ).fetchall()
            existing_ids = [int(r["id"]) for r in col_rows]
            existing_set = set(existing_ids)

            ordered_in_col = [jid for jid in ordered_ids if jid in existing_set]
            ordered_in_col_set = set(ordered_in_col)
            remaining = [jid for jid in existing_ids if jid not in ordered_in_col_set]
            final_ids = ordered_in_col + remaining

            conn.executemany(
                "UPDATE jobs SET position = ? WHERE id = ?",
                [(idx, jid) for idx, jid in enumerate(final_ids, start=1)],
            )
            row = conn.execute(f"SELECT {_JOB_SELECT} FROM jobs WHERE id = ?", (job_id,)).fetchone()
            return _row_to_job_dict(row) if row else None

    def get_job(self, job_id: int) -> dict[str, Any] | None:
        """Retorna uma vaga pelo ID ou None."""
        with self._connect() as conn:
            row = conn.execute(f"SELECT {_JOB_SELECT} FROM jobs WHERE id = ?", (job_id,)).fetchone()
            return _row_to_job_dict(row) if row else None

    def get_kit(self, job_id: int) -> dict[str, Any] | None:
        """Pacote de candidatura salvo da vaga (ou None)."""
        with self._connect() as conn:
            row = conn.execute("SELECT kit_json FROM application_kits WHERE job_id = ?", (int(job_id),)).fetchone()
        if row is None:
            return None
        kit = _safe_json_loads(row["kit_json"], None)
        return kit if isinstance(kit, dict) else None

    def save_kit(self, job_id: int, kit: dict[str, Any], source: str, ai_provider: str = "") -> None:
        """Grava (ou substitui) o pacote da vaga; recusa acima de 256 KB."""
        if source not in ("local", "ai"):
            raise ValueError("Origem do pacote inválida.")
        kit_json = json.dumps(kit, ensure_ascii=False)
        if len(kit_json.encode("utf-8")) > MAX_KIT_JSON_BYTES:
            raise ValueError("Pacote de candidatura passa do limite de 256 KB.")
        now = utc_now_iso()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO application_kits (job_id, kit_json, source, ai_provider, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(job_id) DO UPDATE SET
                    kit_json = excluded.kit_json,
                    source = excluded.source,
                    ai_provider = excluded.ai_provider,
                    updated_at = excluded.updated_at
                """,
                (int(job_id), kit_json, source, str(ai_provider or "")[:40], now, now),
            )

    def delete_kit(self, job_id: int) -> bool:
        with self._connect() as conn:
            return conn.execute("DELETE FROM application_kits WHERE job_id = ?", (int(job_id),)).rowcount > 0

    def delete_job(self, job_id: int) -> bool:
        """Remove uma vaga do banco pelo ID."""
        with self._connect() as conn:
            cursor = conn.execute("DELETE FROM jobs WHERE id = ?", (job_id,))
            return cursor.rowcount > 0

    def reset_all_data(self) -> dict[str, int]:
        """Remove todos os pacotes, vagas e execuções de busca em uma única transação."""
        with self._connect() as conn:
            # Apaga application_kits antes de jobs para contar os kits antes do ON DELETE CASCADE.
            kits = conn.execute("DELETE FROM application_kits").rowcount
            jobs = conn.execute("DELETE FROM jobs").rowcount
            runs = conn.execute("DELETE FROM search_runs").rowcount
        return {
            "jobs": max(0, int(jobs)),
            "kits": max(0, int(kits)),
            "runs": max(0, int(runs)),
        }

    def list_jobs(
        self,
        status: str | None = None,
        modality: str | None = None,
        source: str | None = None,
        min_score: int = 0,
        query: str | None = None,
        sort: str = "score",
        limit: int = 200,
        track: str | None = None,
    ) -> list[dict[str, Any]]:
        """Lista vagas com filtros parametrizados e ordenação segura."""
        clauses: list[str] = []
        params: list[Any] = []

        if status:
            if status not in VALID_STATUSES:
                raise ValueError(f"Status inválido: {status}")
            clauses.append("status = ?")
            params.append(status)

        if modality:
            clauses.append("modality = ?")
            params.append(modality)

        if source:
            clauses.append("source = ?")
            params.append(source)

        if track:
            clauses.append("track = ?")
            params.append(track)

        if min_score and min_score > 0:
            clauses.append("match_score >= ?")
            params.append(int(min_score))

        if query and query.strip():
            clean_q = query.strip()[:200]
            escaped_q = (
                clean_q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            )
            like_q = f"%{escaped_q}%"
            clauses.append(
                "(title LIKE ? ESCAPE '\\' OR company LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' "
                "OR tags_json LIKE ? ESCAPE '\\' OR location LIKE ? ESCAPE '\\')"
            )
            params.extend([like_q, like_q, like_q, like_q, like_q])

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""

        order_map = {
            "score": "match_score DESC, created_at DESC",
            "recent": "created_at DESC, match_score DESC",
            "published": "published_at DESC, match_score DESC",
            "manual": _MANUAL_ORDER_SQL,
        }
        order_sql = order_map.get(sort, order_map["score"])
        safe_limit = max(1, min(1000, int(limit)))
        params.append(safe_limit)

        with self._connect() as conn:
            rows = conn.execute(
                f"SELECT {_JOB_SELECT} FROM jobs {where_sql} ORDER BY {order_sql} LIMIT ?",
                tuple(params),
            ).fetchall()
            return [_row_to_job_dict(r) for r in rows]

    def get_jobs_pending_ai(self, limit: int = 12, min_score: int = 0) -> list[dict[str, Any]]:
        """Retorna vagas ainda sem análise de IA priorizadas pelo score heurístico."""
        safe_limit = max(1, min(100, int(limit)))
        safe_min = max(0, min(100, int(min_score)))
        placeholders = ", ".join("?" for _ in AI_ANALYSIS_SOURCES)
        with self._connect() as conn:
            rows = conn.execute(
                f"""
                SELECT {_JOB_SELECT} FROM jobs
                WHERE analysis_source NOT IN ({placeholders}) AND status != 'ignorada'
                  AND match_score >= ?
                ORDER BY match_score DESC, created_at DESC
                LIMIT ?
                """,
                (*AI_ANALYSIS_SOURCES, safe_min, safe_limit),
            ).fetchall()
            return [_row_to_job_dict(r) for r in rows]

    def get_stats(self) -> dict[str, Any]:
        """Retorna contagens agregadas de vagas por status e qualidade."""
        by_status = {s: 0 for s in VALID_STATUSES}
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT status, COUNT(*) AS cnt FROM jobs GROUP BY status"
            ).fetchall()
            for r in rows:
                if r["status"] in by_status:
                    by_status[r["status"]] = int(r["cnt"])

            total = sum(by_status.values())
            high_match = int(
                conn.execute(
                    "SELECT COUNT(*) FROM jobs WHERE match_score >= 75 AND status != 'ignorada'"
                ).fetchone()[0]
            )
            gemini_analyzed = int(
                conn.execute(
                    "SELECT COUNT(*) FROM jobs WHERE analysis_source = 'gemini'"
                ).fetchone()[0]
            )
            placeholders = ", ".join("?" for _ in AI_ANALYSIS_SOURCES)
            ai_analyzed = int(
                conn.execute(
                    f"SELECT COUNT(*) FROM jobs WHERE analysis_source IN ({placeholders})",
                    AI_ANALYSIS_SOURCES,
                ).fetchone()[0]
            )
            heuristic_only = total - ai_analyzed

        return {
            "total": total,
            "high_match": high_match,
            "gemini_analyzed": gemini_analyzed,
            "ai_analyzed": ai_analyzed,
            "heuristic_only": heuristic_only,
            "by_status": by_status,
        }

    def create_search_run(self, sources: list[str]) -> int:
        """Registra início de uma execução de busca."""
        with self._connect() as conn:
            cursor = conn.execute(
                """
                INSERT INTO search_runs (started_at, sources_json, status)
                VALUES (?, ?, 'running')
                """,
                (utc_now_iso(), json.dumps(sources, ensure_ascii=False)),
            )
            return int(cursor.lastrowid)

    def finish_search_run(
        self,
        run_id: int,
        status: str,
        total_fetched: int,
        filtered_out: int,
        new_jobs: int,
        updated_jobs: int,
        ai_analyzed: int,
        errors: list[str],
    ) -> None:
        """Finaliza o registro de execução com métricas e eventuais erros."""
        with self._connect() as conn:
            conn.execute(
                """
                UPDATE search_runs SET
                    finished_at = ?,
                    status = ?,
                    total_fetched = ?,
                    filtered_out = ?,
                    new_jobs = ?,
                    updated_jobs = ?,
                    ai_analyzed = ?,
                    errors_json = ?
                WHERE id = ?
                """,
                (
                    utc_now_iso(),
                    status,
                    int(total_fetched),
                    int(filtered_out),
                    int(new_jobs),
                    int(updated_jobs),
                    int(ai_analyzed),
                    json.dumps(errors, ensure_ascii=False),
                    run_id,
                ),
            )

    def list_search_runs(self, limit: int = 30) -> list[dict[str, Any]]:
        """Retorna histórico das últimas execuções de busca."""
        safe_limit = max(1, min(100, int(limit)))
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM search_runs ORDER BY id DESC LIMIT ?",
                (safe_limit,),
            ).fetchall()
            return [_row_to_run_dict(r) for r in rows]
