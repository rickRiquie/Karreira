<div align="center">

# Karreira

**Agente que busca, filtra e avalia vagas de Back-end Júnior por você, com análise de aderência via Gemini e um painel web local.**

![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)
![Dependências](https://img.shields.io/badge/depend%C3%AAncias%20Python-0-success)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Gemini](https://img.shields.io/badge/Gemini%20API-opcional-8E75B2?logo=googlegemini&logoColor=white)
![Testes](https://img.shields.io/badge/testes-72%20passando-brightgreen)

</div>

---

Procurar a primeira vaga júnior significa abrir os mesmos portais todos os dias, descartar dezenas de vagas "júnior" que pedem 3 anos de experiência e reescrever a mesma mensagem para recrutadores. O **Karreira** automatiza esse ciclo:

1. **Coleta** vagas de vários portais e repositórios da comunidade.
2. **Filtra** o que não combina com o seu perfil (local, modalidade, senioridade, stack).
3. **Pontua** cada vaga de 0 a 100, aponta pontos fortes, lacunas, dicas de currículo e escreve uma mensagem pronta para o recrutador.
4. **Organiza** tudo num painel local para você acompanhar as candidaturas.

O back-end é escrito **só com a biblioteca padrão do Python**: nada de `pip install`.

## Sumário

- [Funcionalidades](#funcionalidades)
- [Como funciona](#como-funciona)
- [Início rápido](#início-rápido)
- [Configuração](#configuração)
- [Uso pela linha de comando](#uso-pela-linha-de-comando)
- [Segurança](#segurança)
- [Desenvolvimento](#desenvolvimento)
- [Estrutura do projeto](#estrutura-do-projeto)

## Funcionalidades

### Coleta em várias fontes

| Fonte | Como coleta |
| --- | --- |
| **LinkedIn** | Busca pública de vagas (sem login), com descrição completa das mais promissoras |
| **Gupy** | Portal público `portal.gupy.io` |
| **ProgramaThor** | Listagem de vagas júnior |
| **Vagas.com.br** | Listagens de Node.js, TypeScript e back-end júnior |
| **GitHub** | Issues abertas em [`backend-br/vagas`](https://github.com/backend-br/vagas) e [`nodejsdevbr/vagas`](https://github.com/nodejsdevbr/vagas) |
| **Busca web com Gemini** | Google Search Grounding (opcional, exige chave) |
| **Cadastro manual** | Cole no painel qualquer vaga (LinkedIn, Indeed...) e receba a análise na hora |

### Filtros pensados para quem está começando

- **Local e modalidade:** aceita vagas **remotas no Brasil** e **híbridas/presenciais nas cidades permitidas** do seu perfil. O classificador local foi calibrado para Santos/SP e evita falsos positivos como *Espírito Santo*, *Santo André* e *Santos Dumont*.
- **Senioridade real:** descarta vagas Pleno/Sênior/Staff e "júnior" que exigem mais anos de experiência do que você definiu.
- **Relevância técnica:** ignora vagas fora de desenvolvimento e vagas só para a América Latina em espanhol.
- **Deduplicação:** a mesma vaga vinda de fontes diferentes vira um único registro (URL normalizada, sem parâmetros de rastreamento).

### Análise de aderência

- **Sem chave de API:** pontuação heurística instantânea e offline, com base nas tecnologias da vaga.
- **Com a [Gemini API](https://aistudio.google.com/apikey)** (há cota gratuita): score de 0 a 100 com rubrica rigorosa, **resumo**, **pontos fortes**, **lacunas**, **dicas para adaptar o currículo** e **mensagem para o recrutador**.
- A descrição da vaga é tratada como dado não confiável, com proteção contra *prompt injection*.

### Painel web local

Painel em React + TypeScript + Tailwind com busca e filtros, detalhes da vaga, análise com IA sob demanda, anotações, histórico de execuções e acompanhamento por status: `nova` → `salva` → `aplicada` → `entrevista` (ou `ignorada`). Exporta relatórios em **Markdown** e **CSV**.

## Como funciona

```mermaid
flowchart LR
    A[Fontes de vagas] --> B[Filtros<br/>local, modalidade,<br/>senioridade, stack]
    B --> C[Pontuação<br/>heurística]
    C --> D[(SQLite<br/>deduplicação)]
    D --> E{Chave Gemini?}
    E -- sim --> F[Análise com IA<br/>score, gaps, pitch]
    E -- não --> G[Painel web]
    F --> G
    G --> H[Exportação<br/>Markdown / CSV]
```

Cada execução respeita o limite `MAX_AI_ANALYSES_PER_RUN` para não estourar a cota gratuita do Gemini, e prioriza as vagas com melhor pontuação heurística.

## Início rápido

**Requisito:** Python 3.11 ou superior. O Node.js só é necessário se você quiser alterar o front-end, porque o build já vem incluído.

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
| `preferences.allowed_local_cities` / `allowed_local_states` | Onde você aceita vagas híbridas ou presenciais |
| `preferences.max_required_years` | Máximo de anos de experiência exigidos |
| `preferences.exclude_seniority` | Níveis descartados (ex.: `pleno`, `senior`) |
| `preferences.search_queries` | Termos de busca usados nas fontes |
| `preferences.enabled_sources` | Fontes usadas por padrão |
| `preferences.min_keyword_score` | Pontuação heurística mínima para salvar a vaga |

### Variáveis de ambiente (`.env`)

A forma mais simples é usar a aba **Configurações** do painel, que testa a conexão e grava o `.env` com permissão `0600`. Pelo terminal:

```bash
cp .env.example .env
```

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `GEMINI_API_KEY` | (vazio) | Chave da Gemini API. Sem ela, só a análise heurística é usada |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Modelo usado. Se ele estiver indisponível, outros são tentados automaticamente |
| `GITHUB_TOKEN` | (vazio) | Opcional: aumenta o limite de requisições na API do GitHub |
| `MAX_AI_ANALYSES_PER_RUN` | `12` | Máximo de vagas analisadas pela IA por execução |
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
- **Modo remoto protegido** (`--host 0.0.0.0 --allow-remote`): exige um token de acesso gerado a cada execução e exibido no terminal. Ao abrir o link, o token vira um cookie `HttpOnly` + `SameSite=Strict` e sai da URL. O tráfego é HTTP sem TLS, então use apenas em rede confiável.
- **Segredos protegidos:** `.env`, banco e perfil são gravados de forma atômica com permissão `0600`. Na interface, as chaves aparecem mascaradas, e valores com quebras de linha ou caracteres invisíveis são rejeitados.
- **HTTP de saída seguro:** proteção contra SSRF, inclusive por DNS (verifica o IP realmente conectado), limite de tamanho de resposta e credenciais nunca reenviadas em redirects para outro host.
- **Dados externos tratados como não confiáveis:** SQL parametrizado, apenas URLs `http(s)`, proteção contra *prompt injection* e validação da resposta da IA. As exportações também são protegidas: o Markdown sai escapado e o CSV, sem fórmulas executáveis.

Encontrou uma vulnerabilidade? Abra uma issue sem detalhes de exploração e peça um contato privado.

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
│   ├── filters.py          # local, modalidade, senioridade e relevância
│   ├── scorer.py           # pontuação heurística offline
│   ├── gemini_client.py    # cliente REST da Gemini API
│   ├── http_security.py    # HTTP de saída com proteção contra SSRF
│   ├── db.py               # SQLite (WAL) e deduplicação
│   ├── exporter.py         # Markdown e CSV
│   ├── config.py           # .env, perfil e validações
│   ├── sources/            # LinkedIn, Gupy, ProgramaThor, Vagas.com, GitHub, Gemini
│   └── web/                # servidor HTTP e build do painel
├── frontend/               # código-fonte do painel (React + Vite)
├── tests/                  # testes unitários, de integração e de segurança
└── data/                   # banco e perfil locais (fora do Git)
```

## Aviso

O Karreira consulta apenas páginas e APIs públicas, com um volume pequeno de requisições. Respeite os termos de uso de cada portal e use a ferramenta para fins pessoais.
