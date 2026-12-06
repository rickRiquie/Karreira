<div align="center">

# Karreira

**Agente que busca, filtra e avalia vagas de tecnologia por você, do estágio ao sênior, com análise de aderência por IA opcional (Gemini, Claude ou Codex) e um painel web local.**

![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)
![Dependências](https://img.shields.io/badge/depend%C3%AAncias%20Python-0-success)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![IA](https://img.shields.io/badge/IA-opcional-8E75B2)
![Testes](https://img.shields.io/badge/testes-517%20Python%20%2B%20270%20front--end-brightgreen)
![Licença](https://img.shields.io/badge/licen%C3%A7a-MIT-blue)

</div>

---

Procurar vaga significa abrir os mesmos portais todos os dias, descartar dezenas de anúncios de outra área ou de outro nível e reescrever a mesma mensagem para recrutadores. O **Karreira** automatiza esse ciclo para **qualquer área de tecnologia**, do estágio ao sênior:

1. **Coleta** vagas de vários portais e repositórios da comunidade.
2. **Filtra** o que não combina com o seu perfil (área, nível, local e modalidade).
3. **Pontua** cada vaga de 0 a 100, aponta pontos fortes, lacunas, dicas de currículo e escreve uma mensagem pronta para o recrutador.
4. **Organiza** tudo num painel local para você acompanhar as candidaturas.

O back-end é escrito **só com a biblioteca padrão do Python**: nada de `pip install`. Tudo o que é essencial funciona **100% offline**; a IA é só um aprofundamento opcional.

## Sumário

- [Funcionalidades](#funcionalidades)
- [Trilhas](#trilhas)
- [Como funciona](#como-funciona)
- [Decisões de projeto](#decisões-de-projeto)
- [Início rápido](#início-rápido)
- [Configuração](#configuração)
- [Uso pela linha de comando](#uso-pela-linha-de-comando)
- [Segurança](#segurança)
- [Desenvolvimento](#desenvolvimento)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Licença](#licença)

## Funcionalidades

### Coleta em várias fontes

| Fonte | Como coleta |
| --- | --- |
| **LinkedIn** | Busca pública de vagas (sem login), com descrição completa das mais promissoras |
| **Gupy** | Portal público `portal.gupy.io` |
| **ProgramaThor** | Listagem de vagas nos níveis escolhidos |
| **Vagas.com.br** | Listagens pelos termos das suas trilhas e pela sua cidade |
| **Catho, GeekHunter, 99jobs e Remotar** | Listagens públicas pelos termos das suas trilhas |
| **GitHub** | Issues abertas nos repositórios de vagas da comunidade de cada trilha (ex.: [`backend-br/vagas`](https://github.com/backend-br/vagas), [`frontendbr/vagas`](https://github.com/frontendbr/vagas), [`qa-brasil/vagas`](https://github.com/qa-brasil/vagas)) |
| **Busca web com Gemini** | Google Search Grounding (opcional, exige chave) |
| **Cadastro manual** | Cole no painel qualquer vaga (LinkedIn, Indeed...) e receba a análise na hora |

As buscas são montadas a partir do seu perfil (trilhas, níveis e cidades), com um limite de requisições por fonte em cada execução.

### Filtros que respeitam o seu perfil

- **Área:** a vaga precisa pertencer a uma das trilhas escolhidas; um anúncio de "Desenvolvedor Java" não aparece para quem busca front-end.
- **Nível real:** aceita só os níveis escolhidos (estágio, júnior, pleno, sênior, liderança) e descarta vagas que exigem mais anos de experiência do que o seu limite.
- **Local e modalidade:** aceita vagas **remotas no Brasil** e **híbridas/presenciais nas cidades do perfil**, sem confundir cidades parecidas (*Santos* × *Santo André* × *Santos Dumont - MG*).
- **Remoto internacional (opcional):** vagas em inglês de empresas do exterior que contratam no Brasil. Anúncios "US only" continuam fora, e a nota considera o seu nível de inglês.
- **Idioma:** descarta vagas só para a América Latina em espanhol.
- **Deduplicação:** a mesma vaga vinda de fontes diferentes vira um único registro (URL normalizada, sem parâmetros de rastreamento).

### Análise de aderência

- **Sem chave de API:** pontuação heurística instantânea e offline. Ponto forte é uma tecnologia que a vaga pede e que está no seu perfil; lacuna é uma que a vaga pede e você ainda não tem.
- **Com IA (opcional):** nota de 0 a 100, resumo, pontos fortes, lacunas, dicas de currículo e uma mensagem para o recrutador. Dá para usar:
  - a **Gemini API**, com a sua [chave do AI Studio](https://aistudio.google.com/apikey) (tem cota gratuita e é a única que faz busca web de vagas);
  - ou a **assinatura que você já paga**: Claude (Claude Code), Gemini (CLI `agy`) ou ChatGPT (Codex CLI). O Karreira chama a CLI sem ferramentas, numa pasta temporária vazia, e limita quantas vagas vão para a IA em cada busca para não gastar a sua cota.
- O modelo padrão é sempre o mais barato de cada provedor. Se a IA falhar ou a cota acabar, a vaga fica com a nota local e a busca termina normalmente.
- O texto da vaga é tratado como dado não confiável (proteção contra *prompt injection*).

### Currículo e candidatura

- **Importar currículo (PDF ou Word) sem IA:** lê o texto localmente e preenche perfil, experiências, formação, certificações, idiomas e trilhas sugeridas. PDFs digitais usam o `pdftotext` (Poppler) quando instalado; PDFs escaneados usam OCR offline com `tesseract`. Sem essas ferramentas, um leitor em Python puro assume.
- **Currículo pronto para ATS:** exporta em Word e PDF, com análise de palavras-chave por vaga que nunca inventa competências que você não tem.
- **Pacote de candidatura por vaga:** currículo ajustado, mensagem, respostas e checklist. Funciona offline; com IA, tudo o que ela escreve passa por um verificador de fatos e volta ao texto local se inventar algo.
- **Sinais de alerta e estimativa salarial:** trechos da vaga que merecem atenção (sempre com a citação literal) e uma faixa salarial com a fonte explicada.

### Painel web local

Painel em React + TypeScript + Tailwind com busca e filtros, detalhes da vaga, análise com IA sob demanda, anotações, histórico de execuções e acompanhamento por status: `nova` → `salva` → `aplicada` → `entrevista` (ou `ignorada`). Uma busca em andamento pode ser cancelada a qualquer momento, sem perder o que já foi coletado. Exporta relatórios em **Markdown** e **CSV**.

## Trilhas

Cada área de tecnologia é uma **trilha**: um arquivo JSON em [`job_agent/tracks/`](job_agent/tracks) com as tecnologias da área (e o peso de cada uma), os cargos aceitos e descartados, os termos de busca e os repositórios de vagas do GitHub. Você escolhe uma ou mais na aba **Perfil**; full-stack, por exemplo, é Back-end + Front-end.

| Trilha | Cobre |
| --- | --- |
| `backend-node` | Back-end Node.js / TypeScript |
| `backend-java` | Back-end Java / Kotlin (Spring) |
| `backend-python` | Back-end Python (Django, FastAPI, Flask) |
| `backend-dotnet` | Back-end .NET / C# |
| `frontend` | React, Angular, Vue, TypeScript, CSS |
| `mobile` | Android, iOS, Flutter, React Native |
| `dados` | Engenharia, análise e ciência de dados, BI, machine learning |
| `ia-aplicada` | Produtos sobre LLMs: RAG, embeddings, agentes, APIs de modelos |
| `qa` | Testes manuais e automatizados, qualidade |
| `devops-cloud` | DevOps, SRE, Kubernetes, Terraform, nuvem |
| `seguranca` | AppSec, pentest, SOC, cloud security |
| `ux-ui` | Product design, UX research, UI |

**Criar uma trilha nova:** adicione `job_agent/tracks/<id>.json` seguindo o formato das existentes (o arquivo é validado ao carregar: regex, pesos de 1 a 30, pelo menos 8 tecnologias) e inclua um par de exemplos aceita/rejeita em `tests/test_tracks.py`. Não é preciso mexer em código Python.

## Como funciona

```mermaid
flowchart LR
    A[Fontes de vagas] --> B[Filtros<br/>local, modalidade,<br/>senioridade, stack]
    B --> C[Pontuação<br/>heurística]
    C --> D[(SQLite<br/>deduplicação)]
    D --> E{Provedor de IA?}
    E -- sim --> F[Análise com IA<br/>score, gaps, pitch]
    E -- não --> G[Painel web]
    F --> G
    G --> H[Exportação<br/>Markdown / CSV]
```

Cada execução respeita o limite `MAX_AI_ANALYSES_PER_RUN` (Gemini API) ou `AI_CLI_MAX_ANALYSES_PER_RUN` (assinatura) para não estourar a cota, e prioriza as vagas com melhor pontuação heurística.

## Decisões de projeto

- **Zero dependências no Python.** O back-end usa só a biblioteca padrão (HTTP, SQLite, XML, zip). Quem clona não precisa de `pip install`, e não existe dependência de terceiros para atualizar ou auditar.
- **Local-first.** Currículo, perfil e vagas ficam num SQLite na sua máquina. Não tem cadastro, servidor na nuvem nem telemetria.
- **IA como opcional, não como base.** Filtro, pontuação, leitura de currículo e pacote de candidatura funcionam sem IA. A IA aprofunda a análise e nunca bloqueia o fluxo; no pacote de candidatura, o que ela escreve passa por um verificador de fatos.
- **Filtros determinísticos e declarativos.** Cada área é um JSON com tecnologias, pesos e cargos aceitos. Dá para criar uma área nova sem mexer em Python, e o resultado é previsível e testável.
- **Segurança tratada como requisito.** Mesmo rodando só no `localhost`, o painel se protege de CSRF, DNS rebinding e SSRF, e cada proteção tem teste automatizado.

## Início rápido

**Requisito:** Python 3.11 ou superior. O Node.js só é necessário se você quiser alterar o front-end, porque o build já vem incluído.

**Opcional, para ler qualquer PDF de currículo:** `sudo apt install poppler-utils tesseract-ocr tesseract-ocr-por` (no macOS, `brew install poppler tesseract tesseract-lang`).

```bash
git clone https://github.com/rickRiquie/Karreira.git
cd Karreira
```

Crie o seu perfil a partir do modelo e edite com os seus dados (ele fica fora do Git):

```bash
mkdir -p data && cp tests/fixtures/profile.json data/profile.json
```

Confira o ambiente e abra o painel:

```bash
python3 run.py doctor
```

```bash
python3 run.py web
```

O painel abre em `http://127.0.0.1:8765`. Clique em **Buscar vagas**.

## Configuração

### Perfil (`data/profile.json`)

Define quem você é e o que procura. Também pode ser editado na aba **Perfil** do painel.

| Campo | Para que serve |
| --- | --- |
| `name`, `location`, `target_role`, `summary` | Identificação e resumo usados na análise e na mensagem ao recrutador |
| `core_skills`, `differentials`, `experience` | Base da comparação com os requisitos da vaga |
| `preferences.tracks` | Trilhas (áreas) buscadas, ex.: `["backend-node", "ia-aplicada"]` |
| `preferences.target_levels` | Níveis buscados: `estagio`, `junior`, `pleno`, `senior`, `lideranca` (vazio = todos) |
| `preferences.allowed_local_cities` / `allowed_local_states` | Onde você aceita vagas híbridas ou presenciais |
| `preferences.allow_remote_international` | Aceita vagas remotas de empresas do exterior que contratam no Brasil (padrão: `false`) |
| `preferences.max_required_years` | Máximo de anos de experiência exigidos (0 = sem limite; padrão conforme o nível) |
| `preferences.search_queries` | Termos de busca extras, somados aos termos das trilhas |
| `preferences.enabled_sources` | Fontes usadas por padrão |
| `preferences.min_keyword_score` | Pontuação heurística mínima para salvar a vaga |

### Variáveis de ambiente (`.env`)

A forma mais simples é usar a aba **Ajustes** do painel, que testa a conexão e grava o `.env` com permissão `0600`. Pelo terminal:

```bash
cp .env.example .env
```

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `GEMINI_API_KEY` | (vazio) | Chave da Gemini API. Sem ela, só a análise heurística é usada |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Modelo usado. Se ele estiver indisponível, outros são tentados automaticamente |
| `GITHUB_TOKEN` | (vazio) | Opcional: aumenta o limite de requisições na API do GitHub |
| `MAX_AI_ANALYSES_PER_RUN` | `12` | Máximo de vagas analisadas pela Gemini API por execução |
| `AI_PROVIDER` | (vazio) | `local`, `gemini_api`, `agy_cli` (Gemini pela assinatura), `claude_cli` ou `codex_cli`. Vazio: `gemini_api` se houver chave, senão `local` |
| `CLAUDE_MODEL` | `haiku` | Modelo do Claude: `haiku`, `sonnet` ou `opus` |
| `AGY_MODEL` | `gemini-4-hydrogen-low` | Modelo do Gemini pela assinatura (a lista da sua conta aparece em **Ajustes**) |
| `CODEX_MODEL` | `gpt-5.4-mini` | Modelo do Codex |
| `AI_CLI_MAX_ANALYSES_PER_RUN` | `5` | Máximo de vagas analisadas pela assinatura por busca (1 a 20) |
| `AI_CLI_MIN_LOCAL_SCORE` | `50` | Nota local mínima para a vaga ir para a IA da assinatura |
| `JOB_AGENT_HOST` / `JOB_AGENT_PORT` | `127.0.0.1` / `8765` | Endereço do painel |
| `JOB_AGENT_ACCESS_TOKEN` | (gerado) | Só no modo remoto: token fixo de acesso (mínimo 32 caracteres) |
| `JOB_AGENT_ALLOWED_HOSTS` | (vazio) | Só no modo remoto: hostnames extras aceitos, separados por vírgula |

## Uso pela linha de comando

| Comando | O que faz |
| --- | --- |
| `python3 run.py web` | Abre o painel (`--port 9000`, `--no-browser`) |
| `python3 run.py search` | Executa uma busca completa |
| `python3 run.py search --no-ai --sources gupy,github` | Busca só em algumas fontes, sem IA |
| `python3 run.py export --format csv -o vagas.csv` | Exporta as vagas (`markdown` ou `csv`, filtros `--status` e `--min-score`) |
| `python3 run.py prune` | Reaplica os filtros atuais e remove vagas `nova` que não se encaixam mais |
| `python3 run.py doctor` | Mostra o diagnóstico de ambiente, perfil, banco e chaves (mascaradas) |

### Busca automática diária (cron)

Para buscar vagas todo dia útil às 8h30, adicione ao `crontab -e`:

```cron
30 8 * * 1-5 cd "/caminho/para/Karreira" && /usr/bin/python3 run.py search >> data/cron.log 2>&1
```

## Segurança

O Karreira lida com o seu currículo e com chaves de API, então a segurança foi tratada como requisito, com testes automatizados para cada proteção:

- **Painel só local por padrão** (`127.0.0.1`), com validação de `Host` contra DNS rebinding e de `Origin` e `Sec-Fetch-Site`, além de um header obrigatório contra CSRF. Os headers de segurança incluem CSP restritiva, `X-Frame-Options` e `nosniff`.
- **Modo remoto protegido** (`--host 0.0.0.0 --allow-remote`): exige um token de acesso gerado a cada execução e exibido no terminal. Ao abrir o link, o token vira um cookie `HttpOnly` + `SameSite=Strict` e sai da URL. O tráfego é HTTP sem TLS, então use apenas em rede confiável ou atrás de um proxy HTTPS.
- **Segredos protegidos:** `.env`, banco e perfil são gravados de forma atômica com permissão `0600`. Na interface, as chaves aparecem mascaradas, e valores com quebras de linha ou caracteres invisíveis são rejeitados.
- **HTTP de saída seguro:** proteção contra SSRF, inclusive por DNS (verifica o IP realmente conectado), limite de tamanho de resposta e credenciais nunca reenviadas em redirects para outro host.
- **Dados externos tratados como não confiáveis:** SQL parametrizado, apenas URLs `http(s)`, proteção contra *prompt injection* e validação da resposta da IA. As exportações também são protegidas: o Markdown sai escapado e o CSV, sem fórmulas executáveis.

Encontrou uma vulnerabilidade? Veja como reportar em [SECURITY.md](SECURITY.md).

## Desenvolvimento

### Testes

```bash
python3 -m unittest discover -s tests -v
```

Os testes usam um perfil fictício (`tests/fixtures/profile.json`) e não acessam a internet (as chamadas externas são simuladas). Um teste de guarda falha se dados do seu `data/profile.json` real aparecerem no código.

### Front-end (React + TypeScript + Tailwind)

O código fica em `frontend/` e o build vai direto para `job_agent/web/static/`.

```bash
cd frontend && npm install
```

Com `python3 run.py web` rodando (o Vite encaminha `/api` para ele), inicie o modo de desenvolvimento:

```bash
npm run dev
```

Para gerar o build servido pelo painel:

```bash
npm run build
```

## Estrutura do projeto

```text
Karreira/
├── run.py                  # atalho para a CLI
├── job_agent/
│   ├── cli.py              # comandos web, search, export, prune, doctor
│   ├── pipeline.py         # orquestra coleta → filtros → banco → IA
│   ├── filters.py          # área, nível, local, modalidade e idioma
│   ├── scorer.py           # pontuação heurística offline por trilha
│   ├── tracks/             # trilhas por área (JSON) e carregador
│   ├── profile_prefs.py    # preferências do perfil com padrões e migração
│   ├── search_plan.py      # termos e limites de busca derivados do perfil
│   ├── gemini_client.py    # cliente REST da Gemini API
│   ├── ai_providers/       # provedores de IA (Gemini API, Gemini/Claude/Codex pela assinatura) e execução segura de CLI
│   ├── resume_import.py    # leitura local de currículo (DOCX, PDF, OCR)
│   ├── ats_analyzer.py     # análise ATS e currículo por vaga
│   ├── application_kit.py  # pacote de candidatura com verificador de fatos
│   ├── http_security.py    # HTTP de saída com proteção contra SSRF
│   ├── db.py               # SQLite (WAL) e deduplicação
│   ├── exporter.py         # Markdown e CSV
│   ├── config.py           # .env, perfil e validações
│   ├── sources/            # LinkedIn, Gupy, ProgramaThor, Vagas.com, Catho, GeekHunter, 99jobs, Remotar, GitHub, Gemini
│   └── web/                # servidor HTTP e build do painel
├── frontend/               # código-fonte do painel (React + Vite)
├── tests/                  # testes unitários, de integração e de segurança
└── data/                   # banco e perfil locais (fora do Git)
```

## Aviso

O Karreira consulta apenas páginas e APIs públicas, com um volume pequeno de requisições. Respeite os termos de uso de cada portal e use a ferramenta para fins pessoais e em baixo volume. Alguns portais, como o LinkedIn, proíbem coleta automatizada nos termos de uso: desligue as fontes que não quiser usar em **Radar → Fontes da próxima busca**. O projeto não tem vínculo com nenhum dos portais citados.

## Licença

Distribuído sob a licença MIT. Veja [LICENSE](LICENSE).
