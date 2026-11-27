# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Profissionais e estudantes de tecnologia no Brasil (do estágio à liderança técnica, em 12 trilhas como Back-end, Front-end, Mobile, Dados, IA Aplicada, QA, DevOps/Cloud, Segurança e UX/UI) que buscam emprego ativamente e precisam filtrar dezenas de anúncios diários sem perder horas abrindo portais repetidos ou reescrevendo abordagens do zero.

## Product Purpose

O Karreira é um agente e painel web local-first que coleta vagas públicas em múltiplas plataformas, descarta automaticamente anúncios incompatíveis com o perfil da pessoa (área/trilha, senioridade, anos exigidos, cidade/UF, modalidade e idioma), calcula aderência de 0 a 100 com análise técnica e prática, e organiza o funil de candidaturas em um único lugar. Sucesso significa transformar a busca diária em uma triagem rápida, confiável e sob controle total do candidato.

## Positioning

Diferente de portais de vagas genéricos ou SaaS na nuvem que exigem cadastro e retêm o currículo do usuário, o Karreira roda localmente na própria máquina com biblioteca padrão do Python (zero dependências externas no back-end): combina filtragem determinística rigorosa por catálogos de trilhas (`job_agent/tracks/*.json`) e pontuação heurística 100% offline com análise profunda opcional via chave própria do Google Gemini (resumo, pontos fortes, lacunas, dicas de currículo e pitch ao recrutador) e importação transparente de currículo (`.pdf`/`.docx`) com prévia diferencial campo a campo.

## Operating Context

- Uso diário ou recorrente (triagem matinal no computador e acompanhamento rápido pelo celular na rede local), alternando entre descoberta de vagas novas, leitura crítica de requisitos, adaptação de currículo/pitch e atualização de estágio (`nova` → `salva` → `aplicada` → `entrevista` / `ignorada`).
- Integra-se ao fluxo real de candidatura externa: as vagas vêm de LinkedIn, Gupy, ProgramaThor, Vagas.com, Issues do GitHub da comunidade, Catho, GeekHunter, Remotar, 99jobs, busca web opcional via Gemini e colagem manual; a aplicação final ocorre no link original da vaga.
- Dados sensíveis (`data/profile.json`, `data/jobs.db`, `.env`) vivem localmente com permissão `0600`.

## Capabilities and Constraints

- **Back-end intocado e seguro:** servidor HTTP local (`127.0.0.1:8765` por padrão) apenas com stdlib Python 3.11+, SQLite WAL, proteção contra SSRF/CSRF/DNS rebinding (`X-Karreira-Request: 1`) e CSP restritiva (`script-src 'self'`, `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`, `font-src 'self' https://fonts.gstatic.com data:`).
- **Modo duplo obrigatório (Local vs. Gemini):** toda tela e fluxo precisa funcionar com excelência sem chave da Gemini API; a IA aprofunda a leitura e destrava PDF escaneado e busca web, nunca bloqueia o uso básico.
- **Telemetria atual de busca:** `/api/search/status` expõe estado global de execução (`running`, `started_at`, `last_result`, `last_error`), não progresso individual por fonte em tempo real.
- **Trilhas declarativas:** 12 trilhas carregadas de `job_agent/tracks/*.json`; um perfil pode combinar múltiplas trilhas.

## Brand Commitments

- **Nome e voz:** Karreira — tom direto, acolhedor, brasileiro e encorajador, sem jargão corporativo artificial nem alarmismo nas lacunas (`"Você já tem"` / `"Vale estudar"`).
- **Mascote e metáfora:** a capivara farejadora (ilustração 2D flat e macia, com uma pose própria em cada parte do app) e a linguagem de ficha de campo (carimbos datados, trilha de candidatura) são marcas registradas do produto, usadas com contenção funcional.
- **Paleta raiz da marca (`Pedra & Areia` — Estúdio Orgânico Monocromático, Dark-First):** neutros quentes de pedra (`#111110` / `#181816` / `#21211e` + `#f4f3ef` no escuro; papel quente `#f8f7f4` / `#ffffff` / `#f2f0ea` + `#161614` no claro) com botões primários 100% monocromáticos, **um único fio de areia/bronze** (`#c8b08a` no escuro / `#785d32` no claro) reservado para seleção, nota `>= 85`, requisitos atendidos e foco, e etapas da candidatura em tons orgânicos contidos (`Nova` verde folha, `Salva` pedra quente, `Aplicada` terracota, `Entrevista` ouro champanhe e `Ignorada` cinza pedra). Rejeita neon, azul/roxo genérico de IA, azulado frio e preto `#000000` puro.

## Evidence on Hand

- Catálogo real de 12 trilhas em `job_agent/tracks/*.json`, pipeline funcional de coleta/filtragem/pontuação em `job_agent/`, importador de currículo `.docx`/`.pdf` em `job_agent/resume_import.py` e suíte de testes Python (`tests/`) e Vitest (`frontend/src/ui/__tests__/`).
- Ativos de marca existentes em `frontend/public/brand/` (`favicon.svg` e 8 poses da capivara). Não há depoimentos comerciais, métricas públicas de usuários ou integrações de candidatura automática em portais fechados — nunca fabricá-los.

## Product Principles

1. **Clareza operacional antes de ornamento:** na triagem diária, ler requisitos, entender a nota e decidir o próximo passo deve levar segundos.
2. **Honestidade radical sobre IA e privacidade:** deixar sempre explícito o que foi calculado localmente, o que passou pelo Gemini e quando um documento sai da máquina.
3. **Zero perda silenciosa do trabalho do candidato:** anotações, curadoria de status e edições de perfil nunca são descartadas ou podadas sem consentimento ou possibilidade de desfazer.
4. **Paridade real entre mouse, teclado e toque:** cada fluxo crítico funciona integralmente via atalhos de teclado no desktop e com uma mão em telas de `390px`.

## Accessibility & Inclusion

Conformidade WCAG 2.1 AA em ambos os temas (contraste mínimo `4.5:1` para texto e `3:1` para controles/bordas), alvos de toque mínimos de `44×44px` no mobile (`>= 24×24px` em controles densos desktop), navegação integral por teclado com *focus trap* em overlays e respeito estrito a `prefers-reduced-motion` preservando feedback não-espacial de estado.
