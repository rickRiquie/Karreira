# Karreira

Agente autônomo em **Python** (100% biblioteca padrão, sem dependências externas) para buscar, filtrar, pontuar e gerenciar vagas de **Desenvolvedor Back-end Júnior (Node.js / TypeScript / APIs REST)**, com análise inteligente via **Gemini API** e **Painel Web Local**.

---

## Principais Recursos

- **Filtro rigoroso para o seu perfil:**
  - **Localização e Modalidade:** aceita apenas vagas **Remoto (Brasil)** ou **Híbrido / Presencial em Santos - SP** (com proteção contra falsos positivos como *Espírito Santo*, *Santo André*, *Santos Dumont* e rejeição de vagas híbridas em São Paulo capital ou exclusivas dos EUA/Europa).
  - **Senioridade e Stack:** prioriza Back-end Júnior/Pleno com Node.js, TypeScript, APIs REST, SQL/NoSQL, Docker, AWS e Segurança (OWASP), descartando estágio, vagas sênior exclusivas e áreas fora de desenvolvimento.
- **Coleta Multi-Fonte:**
  - **Gupy** (`portal.gupy.io/job-search`)
  - **GitHub Vagas BR** (`backend-br/vagas` e `nodejsdevbr/vagas`)
  - **Busca Web Gemini** (Google Search Grounding quando a chave está configurada)
  - **Cadastro Manual** no painel (cole qualquer vaga do LinkedIn/Indeed e receba análise imediata)
- **Análise Dupla (Gemini IA + Heurística):**
  - Sem chave configurada, o agente já funciona com pontuação heurística instantânea.
  - Com a `GEMINI_API_KEY`, gera **score de compatibilidade (0–100)**, **pontos fortes**, **gaps**, **dicas para adaptar o currículo** e uma **mensagem pronta para recrutador**.
- **Banco SQLite Local (`data/jobs.db`):**
  - Deduplicação automática por URL normalizada/assinatura, preservando status (`nova`, `salva`, `aplicada`, `entrevista`, `ignorada`), suas anotações e análises da IA.

---

## Como Configurar a Chave Gratuita do Gemini

1. Acesse o [Google AI Studio](https://aistudio.google.com/apikey) com sua conta Google e gere uma API Key gratuita.
2. Você pode configurar a chave de duas formas:
   - **Pelo Painel Web** (recomendado): vá na aba **Configurações**, cole a chave, clique em **Testar Conexão Gemini** e depois em **Salvar Configurações** (salva em `.env` com permissão `0600`).
   - **Pelo terminal:** copie `.env.example` para `.env` e preencha `GEMINI_API_KEY=...`.

---

## Como Executar

### 1. Verificar o ambiente (`doctor`)
```bash
python3 run.py doctor
```

### 2. Iniciar o Painel Web Local
```bash
python3 run.py web
```
Acesse `http://127.0.0.1:8765` no navegador (ou passe `--port 9000` / `--no-browser`).

### 3. Executar uma busca via terminal
```bash
python3 run.py search
# Ou apenas heurística sem chamar a IA:
python3 run.py search --no-ai --sources gupy,github
```

### 4. Exportar relatório em Markdown ou CSV
```bash
python3 run.py export --format markdown --output vagas.md
python3 run.py export --format csv --output vagas.csv
```

---

## Agendamento Automático no Linux (Cron)

Para buscar vagas automaticamente todo dia útil às 08h30, abra `crontab -e` e adicione:

```cron
30 8 * * 1-5 cd "/caminho/para/Karreira" && /usr/bin/python3 run.py search >> data/cron.log 2>&1
```

---

## Segurança

- Por padrão o painel escuta **somente em `127.0.0.1`** e valida `Host`, `Origin`, `Sec-Fetch-Site` e o header anti-CSRF `X-Karreira-Request`.
- `.env`, `data/jobs.db` e `data/profile.json` são gravados com permissão `0600` (pasta `data/` com `0700`) e ficam fora do Git.
- **Modo remoto** (`python3 run.py web --host 0.0.0.0 --allow-remote`): o painel passa a exigir um **token de acesso**, gerado a cada execução e exibido no terminal como `http://<IP>:8765/?token=...`. Ao abrir o link, o token vira um cookie `HttpOnly`/`SameSite=Strict` e sai da URL. Para fixar o token, defina `JOB_AGENT_ACCESS_TOKEN` (mínimo 32 caracteres) no `.env`. Hostnames (não IPs) precisam ser liberados com `--allowed-host meu-pc.lan` ou `JOB_AGENT_ALLOWED_HOSTS`. O tráfego é HTTP sem TLS: use apenas em rede confiável.

---

## Executar os Testes Automatizados

```bash
python3 -m unittest discover -s tests -v
```

---

## Personalizar o Front-end (React + TypeScript + Tailwind)

O código-fonte da interface fica em `frontend/` e é compilado diretamente para `job_agent/web/static/`.

```bash
cd frontend
npm install

# Modo desenvolvimento com hot-reload (mantenha `python3 run.py web` rodando para o proxy /api):
npm run dev

# Gerar build de produção servido pelo `python3 run.py web`:
npm run build
```
