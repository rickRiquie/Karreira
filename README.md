<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/readme/banner-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/readme/banner-light.svg" />
    <img alt="Karreira: vagas de tecnologia filtradas e avaliadas na sua máquina" src="./docs/readme/banner-dark.svg" width="100%" />
  </picture>
</p>

<p align="center">
  <strong>Agente local-first que busca, filtra e avalia vagas de tecnologia no Brasil e remotas no exterior</strong><br />
  do estágio à liderança, com análise opcional por IA (Gemini, Claude ou Codex) e um painel web que roda no seu computador.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.11%2B-181816?style=for-the-badge&logo=python&logoColor=C8B08A" alt="Python 3.11+" />
  <img src="https://img.shields.io/badge/depend%C3%AAncias%20Python-0-181816?style=for-the-badge" alt="Zero dependências Python" />
  <img src="https://img.shields.io/badge/React-19-181816?style=for-the-badge&logo=react&logoColor=C8B08A" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-181816?style=for-the-badge&logo=typescript&logoColor=C8B08A" alt="TypeScript" />
  <img src="https://img.shields.io/badge/SQLite-181816?style=for-the-badge&logo=sqlite&logoColor=C8B08A" alt="SQLite" />
</p>

<p align="center">
  <a href="https://github.com/rickRiquie/Karreira/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/rickRiquie/Karreira/ci.yml?branch=main&style=flat-square&label=CI&labelColor=181816" alt="Resultado do CI" /></a>
  <img src="https://img.shields.io/badge/testes-549%20Python%20%2B%20277%20front--end-C8B08A?style=flat-square&labelColor=181816" alt="Testes" />
  <img src="https://img.shields.io/badge/IA-opcional-C8B08A?style=flat-square&labelColor=181816" alt="IA opcional" />
  <img src="https://img.shields.io/badge/licen%C3%A7a-MIT-C8B08A?style=flat-square&labelColor=181816" alt="Licença MIT" />
</p>

<p align="center">
  <a href="#início-rápido">Início rápido</a> ·
  <a href="#funcionalidades">Funcionalidades</a> ·
  <a href="#decisões-de-projeto">Decisões de projeto</a> ·
  <a href="#segurança">Segurança</a> ·
  <a href="#desenvolvimento">Desenvolvimento</a>
</p>

---

### Por que o Karreira existe

Procurar vaga é abrir os mesmos portais todo dia, descartar dezenas de anúncios de outra área ou de outro nível e reescrever a mesma mensagem para recrutadores. O Karreira automatiza esse ciclo para qualquer área de tecnologia, sem cadastro e com o seu currículo guardado só na sua máquina. Se você ligar a IA, que é opcional, os dados usados na análise vão para o provedor que você escolher.

<table align="center">
  <tr>
    <td align="center" width="25%"><img src="./frontend/public/brand/capy-searching.webp" width="120" alt="Capivara com lupa" /></td>
    <td align="center" width="25%"><img src="./frontend/public/brand/capy-reading.webp" width="120" alt="Capivara lendo" /></td>
    <td align="center" width="25%"><img src="./frontend/public/brand/capy-approving.webp" width="120" alt="Capivara aprovando" /></td>
    <td align="center" width="25%"><img src="./frontend/public/brand/capy-excited.webp" width="120" alt="Capivara animada" /></td>
  </tr>
  <tr>
    <td align="center"><strong>1. Coleta</strong><br /><sub>vagas de 10 fontes e da colagem manual</sub></td>
    <td align="center"><strong>2. Filtra</strong><br /><sub>área, nível, anos exigidos, cidade, modalidade e idioma</sub></td>
    <td align="center"><strong>3. Avalia</strong><br /><sub>nota de 0 a 100, pontos fortes, lacunas e mensagem pronta</sub></td>
    <td align="center"><strong>4. Organiza</strong><br /><sub>funil de candidaturas num painel local</sub></td>
  </tr>
</table>

O back-end usa **só a biblioteca padrão do Python**: nada de `pip install`. Tudo o que é essencial funciona **100% offline**; a IA é um aprofundamento opcional.

---

### Início rápido

**Requisito:** Python 3.11 ou superior. O Node.js só é necessário para alterar o front-end, porque o build já vem incluído.

```bash
git clone https://github.com/rickRiquie/Karreira.git
cd Karreira
mkdir -p data && cp tests/fixtures/profile.json data/profile.json   # perfil de exemplo, fica fora do Git
python3 run.py doctor                                                # confere o ambiente
python3 run.py web                                                   # abre o painel
```

O painel abre em `http://127.0.0.1:8765`. Clique em **Buscar vagas**.

> [!TIP]
> Para ler qualquer PDF de currículo, inclusive escaneado, instale as ferramentas opcionais:
> `sudo apt install poppler-utils tesseract-ocr tesseract-ocr-por` (no macOS, `brew install poppler tesseract tesseract-lang`).

---

### Funcionalidades

<img align="right" width="140" src="./frontend/public/brand/capy-waving.webp" alt="Capivara acenando" />

**Coleta em várias fontes**

| Fonte | Como coleta |
| :--- | :--- |
| **LinkedIn** (desligado por padrão) | Busca pública de vagas (sem login), com descrição completa das mais promissoras |
| **Gupy** | Portal público `portal.gupy.io` |
| **ProgramaThor** | Listagem de vagas nos níveis escolhidos |
| **Vagas.com.br** | Listagens pelos termos das suas trilhas e pela sua cidade |
| **Catho, GeekHunter, 99jobs e Remotar** | Listagens públicas pelos termos das suas trilhas |
| **GitHub** | Issues abertas nos repositórios de vagas da comunidade, como [`backend-br/vagas`](https://github.com/backend-br/vagas), [`frontendbr/vagas`](https://github.com/frontendbr/vagas) e [`qa-brasil/vagas`](https://github.com/qa-brasil/vagas) |
| **Busca web com Gemini** | Google Search Grounding (opcional, exige chave) |
| **Cadastro manual** | Cole qualquer vaga no painel e receba a análise na hora |

> [!WARNING]
> **LinkedIn fica desligado por padrão.** A coleta usa a API pública de visitante do LinkedIn, que não é uma API oficial. Esse uso pode ir contra os termos de uso do LinkedIn, e a fonte quebra sem aviso quando o site muda. Se decidir usar mesmo assim, por sua conta, ligue o botão **LinkedIn** em **Radar → Fontes da próxima busca** (o painel lembra da escolha). Na linha de comando, rode `python3 run.py search --sources linkedin` ou inclua `"linkedin"` em `preferences.enabled_sources` no `data/profile.json`. Vagas do LinkedIn também podem entrar pelo **cadastro manual**.

As buscas são montadas a partir do seu perfil (trilhas, níveis e cidades), com limite de requisições por fonte em cada execução. Uma busca em andamento pode ser cancelada a qualquer momento, sem perder o que já foi coletado.

**Filtros que respeitam o seu perfil**

- **Área:** a vaga precisa pertencer a uma das trilhas escolhidas; "Desenvolvedor Java" não aparece para quem busca front-end.
- **Nível real:** aceita só os níveis escolhidos e descarta vagas que pedem mais anos de experiência do que o seu limite.
- **Local e modalidade:** remoto no Brasil e híbrido ou presencial nas cidades do perfil, sem confundir cidades parecidas (*Santos* × *Santo André* × *Santos Dumont - MG*).
- **Remoto internacional (opcional):** vagas de empresas do exterior que contratam no Brasil; anúncios "US only" ficam de fora.
- **Deduplicação:** a mesma vaga vinda de fontes diferentes vira um único registro.

**Análise de aderência**

- **Sem IA:** pontuação heurística instantânea e offline. Ponto forte é uma tecnologia que a vaga pede e você tem; lacuna é uma que a vaga pede e você ainda não tem.
- **Com IA (opcional):** nota de 0 a 100, resumo, pontos fortes, lacunas, dicas de currículo e uma mensagem para o recrutador. Funciona com:
  - a **Gemini API**, com a sua [chave do AI Studio](https://aistudio.google.com/apikey) (tem cota gratuita e é a única que faz busca web de vagas);
  - ou a **assinatura que você já paga**: Claude (Claude Code), Gemini (CLI `agy`) ou ChatGPT (Codex CLI). A CLI roda numa pasta temporária vazia, configurada para bloquear terminal, busca web e ferramentas externas, e cada busca limita quantas vagas vão para a IA para não gastar a sua cota.
- O modelo padrão é sempre o mais barato de cada provedor. Se a IA falhar ou a cota acabar, a vaga fica com a nota local e a busca termina normalmente.

**Currículo e candidatura**

- **Importar currículo (PDF ou Word) sem IA:** preenche perfil, experiências, formação, certificações, idiomas e trilhas sugeridas. Usa `pdftotext` e OCR com `tesseract` quando instalados; sem eles, um leitor em Python puro assume.
- **Currículo pronto para ATS:** exporta em Word e PDF, com análise de palavras-chave por vaga que nunca inventa competências que você não tem.
- **Pacote de candidatura por vaga:** currículo ajustado, mensagem, respostas e checklist. Com IA, o que ela escreve passa por um verificador de fatos e volta ao texto local se inventar algo.
- **Sinais de alerta e estimativa salarial:** trechos da vaga que merecem atenção, sempre com a citação literal, e uma faixa salarial com a fonte explicada.

**Painel web local**

React + TypeScript + Tailwind, com temas claro e escuro, busca e filtros, detalhes da vaga, anotações, histórico de execuções e funil por status: `nova` → `salva` → `aplicada` → `entrevista` (ou `ignorada`). Exporta relatórios em **Markdown** e **CSV**.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/readme/painel-lista-dark.webp" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/readme/painel-lista-light.webp" />
    <img alt="Painel do Karreira com a lista de vagas à esquerda e, à direita, a vaga aberta com nota, etapa da candidatura e requisitos" src="./docs/readme/painel-lista-light.webp" width="100%" />
  </picture>
  <br />
  <sub>Lista de vagas com a nota de aderência e os requisitos que já estão no perfil.</sub>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/readme/painel-ats-dark.webp" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/readme/painel-ats-light.webp" />
    <img alt="Termômetro ATS com as palavras-chave presentes no currículo, as lacunas da vaga e o checklist de estrutura" src="./docs/readme/painel-ats-light.webp" width="70%" />
  </picture>
  <br />
  <sub>Termômetro ATS: o que a vaga pede, o que o currículo já mostra e o que falta de verdade.</sub>
</p>

<p align="center"><sub>Vagas, empresas e perfil dos prints são fictícios.</sub></p>

---

### Como funciona

```mermaid
flowchart LR
    A[Fontes de vagas] --> B[Filtros<br/>área, nível, local,<br/>modalidade, idioma]
    B --> C[Pontuação<br/>heurística]
    C --> D[(SQLite<br/>deduplicação)]
    D --> E{IA ativa?}
    E -- sim --> F[Análise com IA<br/>nota, lacunas, mensagem]
    E -- não --> G[Painel web]
    F --> G
    G --> H[Exportação<br/>Markdown / CSV]
```

Cada execução respeita um limite de análises por IA e prioriza as vagas com melhor pontuação local.

<details>
<summary><strong>Trilhas: as 12 áreas cobertas</strong></summary>

<br />

Cada área é uma **trilha**: um JSON em [`job_agent/tracks/`](job_agent/tracks) com as tecnologias (e o peso de cada uma), os cargos aceitos e descartados, os termos de busca e os repositórios de vagas do GitHub. Você escolhe uma ou mais na aba **Perfil**; full-stack, por exemplo, é Back-end + Front-end.

| Trilha | Cobre |
| :--- | :--- |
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

**Criar uma trilha nova:** adicione `job_agent/tracks/<id>.json` seguindo o formato das existentes (o arquivo é validado ao carregar: regex, pesos de 1 a 30, pelo menos 8 tecnologias) e inclua um par de exemplos aceita/rejeita em `tests/test_tracks.py`. Não é preciso mexer em Python.

</details>

---

### Decisões de projeto

<img align="right" width="130" src="./frontend/public/brand/capy-portrait.webp" alt="Retrato da capivara" />

- **Zero dependências no Python.** O back-end usa só a biblioteca padrão (HTTP, SQLite, XML, zip). Quem clona não precisa de `pip install`, e não há pacote de terceiros para atualizar ou auditar.
- **Local-first.** Currículo, perfil e vagas ficam num SQLite na sua máquina. Não tem cadastro, servidor na nuvem nem telemetria.
- **IA como opcional, não como base.** Filtro, pontuação, leitura de currículo e pacote de candidatura funcionam sem IA. A IA aprofunda a análise e nunca bloqueia o fluxo.
- **Filtros determinísticos e declarativos.** Cada área é um JSON com tecnologias, pesos e cargos aceitos. O resultado é previsível e testável.
- **Segurança como requisito.** Mesmo rodando só no `localhost`, o painel se protege de CSRF, DNS rebinding e SSRF, e cada proteção tem teste automatizado.

<br clear="right" />

---

### Segurança

O Karreira lida com currículo e chaves de API, então cada proteção abaixo tem teste automatizado:

| Camada | Proteção |
| :--- | :--- |
| **Painel** | Só em `127.0.0.1` por padrão; validação de `Host` (DNS rebinding), `Origin` e `Sec-Fetch-Site`; header obrigatório contra CSRF; CSP restritiva, `X-Frame-Options` e `nosniff` |
| **Modo remoto** | `--host 0.0.0.0 --allow-remote` exige token gerado a cada execução, que vira cookie `HttpOnly` + `SameSite=Strict`. É HTTP sem TLS: use só em rede confiável ou atrás de um proxy HTTPS |
| **Segredos** | `.env`, banco e perfil gravados de forma atômica com permissão `0600`; chaves mascaradas na interface |
| **HTTP de saída** | Proteção contra SSRF, inclusive por DNS (verifica o IP realmente conectado), limite de tamanho e credenciais nunca reenviadas em redirects |
| **Dados externos** | SQL parametrizado, só URLs `http(s)`, proteção contra *prompt injection*, validação da resposta da IA e exportações sem fórmulas executáveis |

Encontrou uma vulnerabilidade? Veja como reportar em [SECURITY.md](SECURITY.md).

---

### Configuração

<details>
<summary><strong>Perfil (<code>data/profile.json</code>)</strong></summary>

<br />

Define quem você é e o que procura. Também pode ser editado na aba **Perfil** do painel.

| Campo | Para que serve |
| :--- | :--- |
| `name`, `location`, `target_role`, `summary` | Identificação e resumo usados na análise e na mensagem ao recrutador |
| `core_skills`, `differentials`, `experience` | Base da comparação com os requisitos da vaga |
| `preferences.tracks` | Trilhas buscadas, ex.: `["backend-node", "ia-aplicada"]` |
| `preferences.target_levels` | `estagio`, `junior`, `pleno`, `senior`, `lideranca` (vazio = todos) |
| `preferences.allowed_local_cities` / `allowed_local_states` | Onde você aceita vagas híbridas ou presenciais |
| `preferences.allow_remote_international` | Aceita vagas remotas de empresas do exterior (padrão: `false`) |
| `preferences.max_required_years` | Máximo de anos de experiência exigidos (0 = sem limite) |
| `preferences.search_queries` | Termos de busca extras, somados aos das trilhas |
| `preferences.enabled_sources` | Fontes usadas por padrão na linha de comando (no painel, a escolha fica na tela de busca) |
| `preferences.min_keyword_score` | Pontuação heurística mínima para salvar a vaga |

</details>

<details>
<summary><strong>Variáveis de ambiente (<code>.env</code>)</strong></summary>

<br />

O jeito mais simples é a aba **Ajustes** do painel, que testa a conexão e grava o `.env` com permissão `0600`. Pelo terminal: `cp .env.example .env`.

| Variável | Padrão | Descrição |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | (vazio) | Chave da Gemini API. Sem ela, só a análise local é usada |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Modelo usado; se estiver indisponível, outros são tentados |
| `GITHUB_TOKEN` | (vazio) | Opcional: aumenta o limite de requisições na API do GitHub |
| `MAX_AI_ANALYSES_PER_RUN` | `12` | Máximo de vagas analisadas pela Gemini API por execução |
| `AI_PROVIDER` | (vazio) | `local`, `gemini_api`, `agy_cli`, `claude_cli` ou `codex_cli`. Vazio: `gemini_api` se houver chave, senão `local` |
| `CLAUDE_MODEL` | `haiku` | `haiku`, `sonnet` ou `opus` |
| `AGY_MODEL` | `gemini-4-hydrogen-low` | Modelo do Gemini pela assinatura |
| `CODEX_MODEL` | `gpt-5.4-mini` | Modelo do Codex |
| `AI_CLI_MAX_ANALYSES_PER_RUN` | `5` | Máximo de vagas analisadas pela assinatura por busca (1 a 20) |
| `AI_CLI_MIN_LOCAL_SCORE` | `50` | Nota local mínima para a vaga ir para a IA da assinatura |
| `JOB_AGENT_HOST` / `JOB_AGENT_PORT` | `127.0.0.1` / `8765` | Endereço do painel |
| `JOB_AGENT_ACCESS_TOKEN` | (gerado) | Só no modo remoto: token fixo (mínimo 32 caracteres) |
| `JOB_AGENT_ALLOWED_HOSTS` | (vazio) | Só no modo remoto: hostnames extras, separados por vírgula |

</details>

<details>
<summary><strong>Linha de comando e busca automática</strong></summary>

<br />

| Comando | O que faz |
| :--- | :--- |
| `python3 run.py web` | Abre o painel (`--port 9000`, `--no-browser`) |
| `python3 run.py search` | Executa uma busca completa |
| `python3 run.py search --no-ai --sources gupy,github` | Busca só em algumas fontes, sem IA |
| `python3 run.py export --format csv -o vagas.csv` | Exporta as vagas (`markdown` ou `csv`, com `--status` e `--min-score`) |
| `python3 run.py prune` | Reaplica os filtros e remove vagas `nova` que não se encaixam mais |
| `python3 run.py doctor` | Diagnóstico de ambiente, perfil, banco e chaves (mascaradas) |

Para buscar vagas todo dia útil às 8h30, adicione ao `crontab -e`:

```cron
30 8 * * 1-5 cd "/caminho/para/Karreira" && /usr/bin/python3 run.py search >> data/cron.log 2>&1
```

</details>

---

### Desenvolvimento

```bash
python3 -m unittest discover -s tests -v       # 549 testes do back-end
cd frontend && npm install && npm test          # 277 testes do front-end (Vitest)
npm run dev                                     # front em modo dev (com python3 run.py web rodando)
npm run build                                   # gera o build em job_agent/web/static/
```

Os testes usam um perfil fictício e não acessam a internet. Um teste de guarda falha se dados do seu `data/profile.json` real aparecerem no código.

<details>
<summary><strong>Estrutura do projeto</strong></summary>

<br />

```text
Karreira/
├── run.py                  # atalho para a CLI
├── job_agent/
│   ├── cli.py              # comandos web, search, export, prune, doctor
│   ├── pipeline.py         # orquestra coleta → filtros → banco → IA
│   ├── filters.py          # área, nível, local, modalidade e idioma
│   ├── scorer.py           # pontuação heurística offline por trilha
│   ├── tracks/             # trilhas por área (JSON) e carregador
│   ├── search_plan.py      # termos e limites de busca derivados do perfil
│   ├── ai_providers/       # Gemini API e Gemini/Claude/Codex pela assinatura, com execução segura de CLI
│   ├── resume_import.py    # leitura local de currículo (DOCX, PDF, OCR)
│   ├── ats_analyzer.py     # análise ATS e currículo por vaga
│   ├── application_kit.py  # pacote de candidatura com verificador de fatos
│   ├── http_security.py    # HTTP de saída com proteção contra SSRF
│   ├── db.py               # SQLite (WAL) e deduplicação
│   ├── sources/            # LinkedIn, Gupy, ProgramaThor, Vagas.com, Catho, GeekHunter, 99jobs, Remotar, GitHub, Gemini
│   └── web/                # servidor HTTP e build do painel
├── frontend/               # código-fonte do painel (React + Vite)
├── tests/                  # testes unitários, de integração e de segurança
└── data/                   # banco e perfil locais (fora do Git)
```

</details>

---

### Aviso

O Karreira consulta apenas páginas e APIs públicas, com poucas requisições. Respeite os termos de uso de cada portal e use a ferramenta para fins pessoais. Alguns portais, como o LinkedIn, proíbem coleta automatizada: desligue as fontes que não quiser usar em **Radar → Fontes da próxima busca**. O projeto não tem vínculo com nenhum dos portais citados.

<p align="center">
  <img src="./frontend/public/brand/capy-sleeping.webp" width="110" alt="Capivara dormindo" /><br />
  <sub>Distribuído sob a licença MIT. Veja <a href="LICENSE">LICENSE</a>.<br />Feito por <a href="https://github.com/rickRiquie">Ricardo Almeida</a>.</sub>
</p>
