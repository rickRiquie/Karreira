"""Conector para repositórios de vagas da comunidade no GitHub."""

from __future__ import annotations

import re
from typing import Any

from job_agent.config import AppSettings
from job_agent.models import RawJob, SourceResult
from job_agent.search_plan import MAX_REQUESTS, build_search_plan
from job_agent.sources.base import JobSource, SourceFetchError, http_get_json

def _infer_company_and_location(title: str, body: str, labels: list[str]) -> tuple[str, str]:
    company = ""
    location = ""

    # Padrões comuns de título: "[Remoto] Pessoa Desenvolvedora Node.js @ Empresa"
    at_match = re.search(r"@\s*([A-Za-z0-9À-ÿ ._-]{2,60})$", title)
    if at_match:
        company = at_match.group(1).strip(" -|[]")

    if not company:
        pipe_match = re.search(
            r"(?:\|| na | no |\s-\s)\s*([A-Za-z0-9À-ÿ ._-]{2,50})$",
            title,
            re.IGNORECASE,
        )
        if pipe_match:
            candidate = pipe_match.group(1).strip(" -|[]")
            if candidate.lower() not in (
                "remoto",
                "hibrido",
                "híbrido",
                "presencial",
                "junior",
                "júnior",
                "pleno",
                "senior",
                "sênior",
                "clt",
                "pj",
                "sp",
                "rj",
                "mg",
                "br",
                "brasil",
            ):
                company = candidate

    if not company and body:
        body_match = re.search(
            r"(?:\*\*Empresa:?\*\*|##\s*Empresa)\s*[:\n]\s*([^\n]{2,60})",
            body,
            re.IGNORECASE,
        )
        if body_match:
            company = body_match.group(1).strip(" *#-")

    bracket_matches = re.findall(r"\[([^\]]+)\]", title)
    if bracket_matches:
        location = ", ".join(m.strip() for m in bracket_matches if m.strip())

    if not location:
        loc_labels = [
            lb
            for lb in labels
            if any(
                k in lb.lower()
                for k in ("remot", "híbrid", "hibrid", "presencial", "brasil", "home office")
            )
        ]
        if loc_labels:
            location = ", ".join(loc_labels)

    return company or "Comunidade GitHub", location


class GitHubVagasSource(JobSource):
    """Coleta vagas publicadas como Issues abertas em repositórios BR do GitHub."""

    name = "github"

    def __init__(
        self, repos: tuple[str, ...] = (), per_page: int = 30
    ) -> None:
        self.repos = repos
        self.per_page = per_page

    def fetch(
        self, queries: list[str], profile: dict[str, Any], settings: AppSettings
    ) -> SourceResult:
        headers = {
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        }
        if settings.github_token:
            headers["Authorization"] = f"Bearer {settings.github_token}"

        collected: list[RawJob] = []
        errors: list[str] = []
        seen_urls: set[str] = set()

        repos = self.repos or build_search_plan(profile, queries).github_repos
        for repo in repos[: MAX_REQUESTS["github"]]:
            url = f"https://api.github.com/repos/{repo}/issues?state=open&per_page={self.per_page}"
            try:
                payload = http_get_json(url, headers=headers, timeout=20)
            except SourceFetchError as exc:
                errors.append(f"GitHub ({repo}): {exc}")
                continue

            if not isinstance(payload, list):
                continue

            for item in payload:
                if not isinstance(item, dict):
                    continue
                # Issues endpoint retorna PRs também; ignorar PRs
                if "pull_request" in item:
                    continue

                title = str(item.get("title") or "").strip()
                html_url = str(item.get("html_url") or "").strip()
                if not title or html_url in seen_urls:
                    continue
                seen_urls.add(html_url)

                body = str(item.get("body") or "").strip()
                labels = [
                    str(lb.get("name") or "").strip()
                    for lb in (item.get("labels") or [])
                    if isinstance(lb, dict) and lb.get("name")
                ]
                company, location = _infer_company_and_location(title, body, labels)

                labels_lower = " ".join(lb.lower() for lb in labels)
                is_remote_hint: bool | None = None
                if "remot" in labels_lower or "home office" in labels_lower:
                    is_remote_hint = True

                collected.append(
                    RawJob(
                        source=self.name,
                        title=title,
                        company=company,
                        url=html_url,
                        location=location,
                        is_remote_hint=is_remote_hint,
                        description=body,
                        published_at=str(item.get("created_at") or "").strip(),
                        labels=labels,
                        external_id=str(item.get("id") or ""),
                    )
                )

        err_msg = "; ".join(errors) if (errors and not collected) else ""
        return SourceResult(source=self.name, jobs=collected, error=err_msg)
