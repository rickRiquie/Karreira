"""Interface de linha de comando (CLI) do Karreira."""

from __future__ import annotations

import argparse
import os
import secrets
import sqlite3
import sys
import threading
import webbrowser
from pathlib import Path

from job_agent.config import (
    DB_PATH,
    ENV_PATH,
    PROFILE_PATH,
    enforce_private_file,
    load_profile,
    load_settings,
    mask_secret,
    parse_env_file,
    write_private_text,
)
from job_agent.db import JobDatabase
from job_agent.exporter import export_csv, export_markdown
from job_agent.pipeline import JobSearchPipeline
from job_agent.profile_prefs import resolve_preferences
from job_agent.sources import SOURCE_REGISTRY
from job_agent.web.server import (
    MIN_ACCESS_TOKEN_LENGTH,
    WebAppContext,
    create_server,
    is_loopback_host,
)


def _env_value(key: str) -> str:
    file_vals = parse_env_file(ENV_PATH)
    return (file_vals.get(key) or os.environ.get(key) or "").strip()


def _resolve_access_token() -> str:
    """Usa JOB_AGENT_ACCESS_TOKEN (>= 32 caracteres) ou gera um token aleatório por execução."""
    configured = _env_value("JOB_AGENT_ACCESS_TOKEN")
    if configured:
        if len(configured) < MIN_ACCESS_TOKEN_LENGTH:
            raise ValueError(
                f"JOB_AGENT_ACCESS_TOKEN deve ter pelo menos {MIN_ACCESS_TOKEN_LENGTH} caracteres."
            )
        return configured
    return secrets.token_urlsafe(32)


def _cmd_web(args: argparse.Namespace) -> int:
    settings = load_settings(ENV_PATH)
    host = (args.host or settings.host).strip()
    port = int(args.port or settings.port)

    remote = not is_loopback_host(host)
    if remote and not getattr(args, "allow_remote", False):
        print(
            f"ERRO de Segurança: recusado bind em host não-loopback '{host}' sem --allow-remote.",
            file=sys.stderr,
        )
        print(
            "Para manter sua chave Gemini API e painel protegidos, use 127.0.0.1 (padrão) "
            "ou passe --allow-remote apenas em rede confiável.",
            file=sys.stderr,
        )
        return 2

    access_token = ""
    allowed_hosts: list[str] = []
    if remote:
        try:
            access_token = _resolve_access_token()
        except ValueError as exc:
            print(f"ERRO de Segurança: {exc}", file=sys.stderr)
            return 2
        allowed_hosts = [
            h.strip()
            for h in (list(args.allowed_host or []) + _env_value("JOB_AGENT_ALLOWED_HOSTS").split(","))
            if h.strip()
        ]
        print(
            f"AVISO: servidor exposto fora de loopback ({host}). Use apenas em rede privada confiável.",
            file=sys.stderr,
        )
        print(
            "AVISO: tráfego HTTP sem TLS — o token pode ser capturado por quem estiver na mesma rede.",
            file=sys.stderr,
        )

    for private_path in (ENV_PATH, PROFILE_PATH):
        enforce_private_file(private_path)

    db = JobDatabase(DB_PATH)
    db.init_db()
    ctx = WebAppContext(
        db=db,
        profile_path=PROFILE_PATH,
        env_path=ENV_PATH,
        access_token=access_token,
        allowed_hosts=allowed_hosts,
    )
    server = create_server(host, port, ctx)
    actual_port = server.server_address[1]
    display_host = f"[{host}]" if ":" in host and not host.startswith("[") else host
    if host in ("0.0.0.0", "::", ""):
        display_host = "<IP-desta-máquina>"
    url = f"http://{display_host}:{actual_port}"
    open_url = url if not remote else f"http://127.0.0.1:{actual_port}/?token={access_token}"

    if remote:
        print(f"Painel Karreira (modo remoto) em: {url}/?token={access_token}", flush=True)
        print("Guarde este link: ele é a senha do painel. Um novo token é gerado a cada execução", flush=True)
        print("(ou defina JOB_AGENT_ACCESS_TOKEN no .env para fixá-lo).", flush=True)
        if allowed_hosts:
            print(f"Hostnames liberados: {', '.join(allowed_hosts)}", flush=True)
    else:
        print(f"Painel Karreira disponível em: {url}", flush=True)
    print("Pressione Ctrl+C para encerrar.", flush=True)

    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(open_url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nEncerrando servidor...")
    finally:
        server.server_close()
    return 0


def _cmd_search(args: argparse.Namespace) -> int:
    settings = load_settings(ENV_PATH)
    profile = load_profile(PROFILE_PATH)
    db = JobDatabase(DB_PATH)
    db.init_db()

    selected = None
    if args.sources:
        selected = [s.strip() for s in args.sources.split(",") if s.strip()]

    pipeline = JobSearchPipeline(db=db, settings=settings, profile=profile)
    summary = pipeline.run(selected_sources=selected, use_ai=not args.no_ai)

    print("=== Resumo da Busca ===")
    print(f"Execução #{summary['run_id']} ({summary['status']})")
    print(f"Fontes usadas: {', '.join(summary['sources'])}")
    print(f"Coletadas: {summary['total_fetched']}")
    print(f"Filtradas (fora do perfil/local): {summary['filtered_out']}")
    print(f"Novas vagas salvas: {summary['new_jobs']}")
    print(f"Vagas atualizadas: {summary['updated_jobs']}")
    print(f"Analisadas com Gemini IA: {summary['ai_analyzed']}")
    if summary["errors"]:
        print("Avisos/Erros:")
        for err in summary["errors"]:
            print(f"  - {err}")
    return 0


def _cmd_export(args: argparse.Namespace) -> int:
    db = JobDatabase(DB_PATH)
    db.init_db()
    jobs = db.list_jobs(
        status=args.status or None,
        min_score=int(args.min_score or 0),
        sort="score",
        limit=500,
    )
    stats = db.get_stats()

    if args.format == "csv":
        output = export_csv(jobs)
    else:
        output = export_markdown(jobs, stats)

    if args.output:
        out_path = Path(args.output)
        write_private_text(out_path, output, mode=0o600)  # grava já em 0o600 (sem TOCTOU)
        print(f"Relatório exportado ({len(jobs)} vagas) para {out_path}")
    else:
        print(output)
    return 0


def _cmd_doctor(_args: argparse.Namespace) -> int:
    settings = load_settings(ENV_PATH)
    print("=== Diagnóstico Karreira ===")
    print(f"Python: {sys.version.split()[0]}")
    print(f"SQLite: {sqlite3.sqlite_version}")

    try:
        profile = load_profile(PROFILE_PATH)
        prefs = profile.get("preferences") or {}
        print(
            f"Perfil: {profile.get('name')} — {profile.get('target_role')} "
            f"({profile.get('location')})"
        )
        resolved = resolve_preferences(prefs)
        print(f"Trilhas: {', '.join(resolved.tracks)}")
        print(f"Níveis: {', '.join(resolved.target_levels)}")
        print(
            f"Preferências: Remoto BR={resolved.allow_remote_brazil} | "
            f"Remoto internacional={resolved.allow_remote_international} | "
            f"Cidades locais={list(resolved.allowed_cities)} | "
            f"Queries={list(resolved.search_queries)}"
        )
    except Exception as exc:  # noqa: BLE001
        print(f"ERRO no perfil ({PROFILE_PATH}): {exc}")
        return 1

    db = JobDatabase(DB_PATH)
    db.init_db()
    stats = db.get_stats()
    print(f"Banco SQLite: {DB_PATH} (vagas salvas: {stats['total']})")

    print(f"Fontes registradas: {', '.join(SOURCE_REGISTRY.keys())}")
    if settings.gemini_api_key:
        print(
            f"Gemini API: configurada ({mask_secret(settings.gemini_api_key)}) "
            f"| modelo: {settings.gemini_model}"
        )
    else:
        print(
            "Gemini API: não configurada (rodará em modo heurístico até definir GEMINI_API_KEY)"
        )

    if settings.github_token:
        print(f"GitHub Token: configurado ({mask_secret(settings.github_token)})")
    else:
        print("GitHub Token: não configurado (usando acesso público sem token)")

    return 0


def _cmd_prune(_args: argparse.Namespace) -> int:
    settings = load_settings(ENV_PATH)
    profile = load_profile(PROFILE_PATH)
    db = JobDatabase(DB_PATH)
    db.init_db()
    pipeline = JobSearchPipeline(db=db, settings=settings, profile=profile)
    res = pipeline.prune_outdated_new_jobs()
    print(
        f"Limpeza concluída: {res['checked']} vagas 'nova' avaliadas, "
        f"{res['removed']} removidas, {res['kept']} mantidas."
    )
    return 0


def build_parser() -> argparse.ArgumentParser:
    """Constrói o parser de argumentos da CLI."""
    parser = argparse.ArgumentParser(
        prog="karreira",
        description="Karreira — Busca e análise inteligente de vagas.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_web = sub.add_parser("web", help="Inicia o painel web local.")
    p_web.add_argument("--host", default=None, help="Host de bind (padrão: 127.0.0.1)")
    p_web.add_argument("--port", type=int, default=None, help="Porta HTTP (padrão: 8765)")
    p_web.add_argument(
        "--no-browser",
        action="store_true",
        help="Não abrir o navegador automaticamente.",
    )
    p_web.add_argument(
        "--allow-remote",
        action="store_true",
        help=(
            "Permite bind fora de 127.0.0.1/localhost. Exige token de acesso "
            "(gerado automaticamente; não recomendado em redes públicas)."
        ),
    )
    p_web.add_argument(
        "--allowed-host",
        action="append",
        default=None,
        metavar="HOSTNAME",
        help="Hostname extra aceito no header Host em modo remoto (ex.: meu-pc.lan). Pode repetir.",
    )
    p_web.set_defaults(func=_cmd_web)

    p_search = sub.add_parser("search", help="Executa uma busca via terminal.")
    p_search.add_argument(
        "--sources",
        default=None,
        help="Lista de fontes separadas por vírgula (ex.: programathor,vagas_com,gupy,github,catho,geekhunter,remotar,99jobs,gemini_search). O LinkedIn fica desligado por padrão; inclua linkedin para usá-lo.",
    )
    p_search.add_argument(
        "--no-ai",
        action="store_true",
        help="Usa apenas pontuação heurística sem chamar a Gemini API.",
    )
    p_search.set_defaults(func=_cmd_search)

    p_export = sub.add_parser("export", help="Exporta vagas salvas para Markdown ou CSV.")
    p_export.add_argument("--format", choices=("markdown", "csv"), default="markdown")
    p_export.add_argument("--status", default=None, help="Filtrar por status")
    p_export.add_argument("--min-score", type=int, default=0, help="Score mínimo")
    p_export.add_argument("--output", "-o", default=None, help="Arquivo de destino")
    p_export.set_defaults(func=_cmd_export)

    p_prune = sub.add_parser(
        "prune",
        help="Reavalia vagas 'nova' com os filtros atuais e remove incompatíveis.",
    )
    p_prune.set_defaults(func=_cmd_prune)

    p_doc = sub.add_parser("doctor", help="Verifica ambiente, banco e configurações.")
    p_doc.set_defaults(func=_cmd_doctor)

    return parser


def main(argv: list[str] | None = None) -> int:
    """Ponto de entrada principal da CLI."""
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))
