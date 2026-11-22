"""Avaliador heurístico instantâneo (offline) baseado no perfil do candidato (data/profile.json)."""

from __future__ import annotations

import re
from typing import Any

from job_agent.filters import extract_min_years_experience, normalize_text
from job_agent.models import JobAnalysis

_UNMASTERED_STACK_PENALTIES: list[tuple[str, str, int]] = [
    (
        "Go / Golang",
        r"\bgolang\b|\bgo\s*(?=[/|,&+-]|$|\)|developer|engineer|dev|backend|back-end|fullstack|pleno|junior|senior)",
        14,
    ),
    ("Java / Spring", r"\bjava\b|\bspring\b", 14),
    ("C# / .NET", r"\bc#\b|\b\.net\b|\bdotnet\b", 14),
    ("PHP / Laravel", r"\bphp\b|\blaravel\b", 14),
    ("Ruby / Rails", r"\bruby\b|\brails\b", 14),
    ("React / Next.js", r"\breact(?:\.js|js)?\b|\bnext(?:\.js|js)?\b", 10),
    ("Angular / Vue", r"\bangular\b|\bvue(?:\.js|js)?\b", 10),
    ("Kubernetes", r"\bkubernetes\b|\bk8s\b", 6),
    ("Mensageria (Kafka / RabbitMQ)", r"\bkafka\b|\brabbitmq\b", 6),
    ("Terraform / IaC", r"\bterraform\b", 6),
]

# Pesos calibrados para o perfil-alvo (Node.js/TS Back-end Júnior + Segurança + AWS/Docker)
_POSITIVE_CRITERIA: list[tuple[str, str, int]] = [
    ("Node.js", r"\bnode(?:\.js|js)?\b", 20),
    ("TypeScript", r"\btypescript\b", 18),
    ("APIs REST", r"\b(?:api\s*rest|apis?\s*rest|restful|rest\s*api)\b", 10),
    ("JavaScript", r"\bjavascript\b", 8),
    ("AWS", r"\baws\b|amazon\s+web\s+services", 8),
    ("Segurança / OWASP / Controle de Acesso", r"\bowasp\b|\bseguranca\b|\bsecurity\b|\bcontrole\s+de\s+acesso\b|\brbac\b", 7),
    ("Microsserviços", r"\bmicros?servi[cç]os?\b|\bmicroservices?\b", 6),
    ("MySQL / SQL", r"\bmysql\b|\bsql\b", 6),
    ("MongoDB / NoSQL", r"\bmongo(?:db)?\b|\bnosql\b", 6),
    ("Docker", r"\bdocker\b|\bcontainer", 6),
    ("Zoho / Deluge / Integrações", r"\bzoho\b|\bdeluge\b|\bintegrac", 5),
    ("Sequelize / Mongoose", r"\bsequelize\b|\bmongoose\b", 4),
    ("Python", r"\bpython\b", 4),
    ("IA Aplicada / LLMs", r"\b(?:ia|ai|llm|gemini|openai|inteligencia\s+artificial)\b", 4),
    ("Git / GitHub", r"\bgit(?:hub)?\b", 3),
    ("Linux / Bash", r"\blinux\b|\bbash\b", 3),
]

_GAP_CATALOG: list[tuple[str, str]] = [
    ("NestJS", r"\bnest(?:\.js|js)?\b"),
    ("PostgreSQL", r"\bpostgres(?:ql)?\b"),
    ("Redis / Cache", r"\bredis\b"),
    ("Mensageria (RabbitMQ / Kafka / SQS)", r"\brabbitmq\b|\bkafka\b|\bsqs\b"),
    ("Kubernetes", r"\bkubernetes\b|\bk8s\b"),
    ("GraphQL", r"\bgraphql\b"),
    ("Prisma / TypeORM", r"\bprisma\b|\btypeorm\b"),
    ("Terraform / IaC", r"\bterraform\b"),
    ("CI/CD (GitHub Actions)", r"\bci/cd\b|\bgithub\s+actions\b"),
    ("Testes automatizados (Jest / Vitest)", r"\bjest\b|\bvitest\b|\btdd\b"),
    ("React / Front-end", r"\breact(?:\.js|js)?\b|\bnext(?:\.js|js)?\b"),
    ("Java / Spring", r"\bjava\b|\bspring\b"),
    ("Go / Golang", r"\bgolang\b"),
    ("C# / .NET", r"\bc#\b|\b\.net\b"),
]


def heuristic_analyze(job_data: dict[str, Any], profile: dict[str, Any]) -> JobAnalysis:
    """Calcula compatibilidade de 0 a 100 sem depender de API externa."""
    title = job_data.get("title") or ""
    description = job_data.get("description") or ""
    tags = " ".join(job_data.get("tags") or [])
    combined = normalize_text(f"{title}\n{tags}\n{description}")

    score = 0
    strengths: list[str] = []

    for label, pattern, weight in _POSITIVE_CRITERIA:
        if re.search(pattern, combined):
            score += weight
            strengths.append(label)

    # Bônus se título citar diretamente Node/TypeScript/Back-end
    title_norm = normalize_text(title)
    if re.search(r"\b(?:back[\s-]*end|backend)\b", title_norm):
        score += 6
    if re.search(r"\bnode(?:\.js|js)?\b|\btypescript\b", title_norm):
        score += 6

    seniority = job_data.get("seniority") or "nao_informado"
    if seniority == "junior":
        score += 12
    elif seniority == "pleno":
        score -= 18
    elif seniority == "nao_informado":
        score += 3
    elif seniority == "senior":
        score -= 40
    elif seniority == "estagio":
        score -= 20

    min_years = extract_min_years_experience(description)
    if min_years is not None and min_years >= 3:
        score -= 25

    for _stack_label, pattern, penalty in _UNMASTERED_STACK_PENALTIES:
        if re.search(pattern, combined):
            score -= penalty

    modality = job_data.get("modality") or "nao_informado"
    if modality in ("remoto", "hibrido_santos"):
        score += 6
    elif modality == "presencial_santos":
        score += 4

    gaps: list[str] = []
    for gap_label, pattern in _GAP_CATALOG:
        if re.search(pattern, combined):
            gaps.append(gap_label)

    final_score = max(0, min(100, int(score)))

    cv_tips: list[str] = []
    if "Node.js" in strengths or "TypeScript" in strengths:
        cv_tips.append(
            "Destaque no topo do currículo sua experiência com Node.js, TypeScript e APIs REST."
        )
    if "Zoho / Deluge / Integrações" in strengths or "APIs REST" in strengths:
        cv_tips.append(
            "Enfatize projetos em produção com integrações REST, regras de negócio e proteção de dados."
        )
    if "Segurança / OWASP / Controle de Acesso" in strengths:
        cv_tips.append(
            "Coloque em evidência sua formação em segurança, OWASP Top 10 e controle de acesso (PoLP)."
        )
    if "AWS" in strengths or "Docker" in strengths:
        cv_tips.append(
            "Ressalte certificações de nuvem (ex.: AWS) e a conteinerização com Docker."
        )
    if gaps:
        cv_tips.append(
            f"Se tiver familiaridade ou projetos pessoais com {', '.join(gaps[:2])}, mencione na candidatura."
        )
    if not cv_tips:
        cv_tips.append(
            "Adapte o resumo do currículo destacando resultados com APIs REST, Node.js, TypeScript e boas práticas de segurança."
        )

    company = job_data.get("company") or "a empresa"
    candidate_name = str(profile.get("name") or "").strip()
    first_name = candidate_name.split()[0] if candidate_name else ""
    intro = f"Sou {first_name}, desenvolvedor" if first_name else "Sou desenvolvedor"

    # Histórico vem do perfil (data/profile.json), nunca escrito no código
    companies = [
        str(exp.get("company")).strip()
        for exp in (profile.get("experience") or [])
        if isinstance(exp, dict) and str(exp.get("company") or "").strip()
    ]
    experience_text = f" (com passagem por {' e '.join(companies[:2])})" if companies else ""

    if final_score >= 75:
        fit_label = "Alta aderência"
    elif final_score >= 50:
        fit_label = "Boa aderência"
    else:
        fit_label = "Aderência moderada/baixa"

    strengths_text = ", ".join(strengths[:4]) if strengths else "base back-end e APIs REST"
    summary = (
        f"{fit_label} (análise heurística): a vaga '{title}' da empresa {company} "
        f"conversa com seus pontos fortes em {strengths_text}."
    )

    pitch = (
        f"Olá! {intro} back-end com experiência em Node.js, TypeScript e APIs REST"
        f"{experience_text}. "
        f"Vi a vaga de {title} na {company} e acredito que minha base em {strengths_text} "
        f"pode agregar bastante ao time."
    )

    return JobAnalysis(
        match_score=final_score,
        analysis_source="heuristic",
        summary=summary,
        strengths=strengths[:8],
        gaps=gaps[:6],
        cv_tips=cv_tips[:5],
        pitch=pitch,
    )
