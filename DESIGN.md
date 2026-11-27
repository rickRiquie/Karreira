---
name: Karreira
description: Sistema visual Pedra & Areia — Estúdio Orgânico Monocromático (Dark-First) com 1 único fio de areia/bronze e etapas orgânicas contidas para triagem local de vagas e acompanhamento de candidaturas com IA opcional e capivara ilustrada.
colors:
  stone-bg: "#111110"
  stone-rail: "#0d0d0c"
  stone-surface: "#181816"
  stone-raised: "#21211e"
  stone-hover: "#282824"
  paper-bg: "#f8f7f4"
  paper-rail: "#f1efea"
  paper-white: "#ffffff"
  paper-subtle: "#f2f0ea"
  paper-hover: "#eae7df"
  ink-dark: "#f4f3ef"
  ink-light: "#161614"
  ink-secondary-dark: "#b6b4ac"
  ink-secondary-light: "#4a4842"
  ink-muted-dark: "#94928a"
  ink-muted-light: "#646159"
  sand-dark: "#c8b08a"
  sand-light: "#785d32"
  stage-nova-dark: "#73b390"
  stage-nova-light: "#246a47"
  stage-salva-dark: "#b5b1a6"
  stage-salva-light: "#5e5a51"
  stage-aplicada-dark: "#c98b68"
  stage-aplicada-light: "#93512e"
  stage-entrevista-dark: "#d9bc7e"
  stage-entrevista-light: "#7b5c18"
  stage-ignorada-dark: "#83817a"
  stage-ignorada-light: "#646159"
  border-control-dark: "#6e6c64"
  border-control-light: "#7b7870"
  danger-dark: "#ea7d74"
  danger-light: "#b5362e"
typography:
  headline:
    fontFamily: "Figtree, system-ui, -apple-system, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Figtree, system-ui, -apple-system, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 700
    lineHeight: 1.35
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Figtree, system-ui, -apple-system, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.35
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.ink-dark}"
    textColor: "{colors.stone-bg}"
    rounded: "{rounded.pill}"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.paper-white}"
  button-secondary:
    backgroundColor: "{colors.stone-raised}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.pill}"
    padding: "8px 14px"
  card-dossier:
    backgroundColor: "{colors.stone-surface}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.lg}"
    padding: "24px"
  input-field:
    backgroundColor: "{colors.stone-raised}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
---

# Design System: Karreira

## Overview

**Creative North Star: "Pedra & Areia — Estúdio Orgânico Monocromático (Dark-First)"**

O Karreira é uma ferramenta operacional diária (`Operate` mode, prioridade no tema escuro) construída sobre neutros quentes de pedra (`#111110` / `#181816` / `#21211e` + `#f4f3ef` no escuro; papel quente `#f8f7f4` / `#ffffff` / `#f2f0ea` + `#161614` no claro), sem azulado frio nem preto `#000000` puro. Os botões primários são **100% monocromáticos de alto contraste**. A marca carrega **um único fio de areia/bronze** (`#c8b08a` no escuro / `#785d32` no claro) reservado para barra de seleção, notas `>= 85`, requisitos já atendidos no perfil e foco. As etapas do funil usam tons orgânicos contidos (`Nova`, `Salva`, `Aplicada`, `Entrevista` e `Ignorada`).

O sistema rejeita estética genérica de IA (preto `#000000`, azul/roxo neon, gradientes chamativos e vidro com blur) e fundos frios lavados.

**Key Characteristics:**
- WCAG 2.1 AA verificado em todos os textos (`>= 5.18:1`) e em bordas de controle (`>= 3.38:1`) em ambos os temas.
- Escala tipográfica ancorada em `16px` (`100%` até `1919px`) com degraus progressivos em `rem` para monitores largos/ultrawide (`1920px`: `106.25%` / `17px`, `2400px`: `112.5%` / `18px`, `3000px`: `118.75%` / `19px`), combinando `Figtree` e `JetBrains Mono`.
- Capivara ilustrada em 2D (flat, sem contorno), 8 poses em WebP transparente em `public/brand/capy-<pose>.webp`.
- Micro-interações rápidas (`140–230ms`), apenas `transform` e `opacity`, zero animação em `Ctrl K` (`CommandPalette`).

## Colors

Base pedra/papel quente 100% monocromática + 1 único fio de areia/bronze para sinais de seleção/match/foco + etapas orgânicas contidas (`CandidacyTrail`, `Stamp`, pontos de etapa e colunas do Kanban).

### Primary CTA & Chrome (Pure Monochrome)
- **Dark:** `{colors.ink-dark}` (`#f4f3ef`) com texto `{colors.stone-bg}` (`#111110`); superfícies `#111110`, `#181816`, `#21211e`, `#282824` e rail `#0d0d0c`.
- **Light:** `{colors.ink-light}` (`#161614`) com texto `{colors.paper-white}` (`#ffffff`); superfícies `#f8f7f4`, `#ffffff`, `#f2f0ea`, `#eae7df` e rail `#f1efea`.

### Brand Thread (Single Sand/Bronze Accent)
- **Dark:** `{colors.sand-dark}` (`#c8b08a`), fundo suave `rgba(200, 176, 138, 0.11)`.
- **Light:** `{colors.sand-light}` (`#785d32`), fundo suave `rgba(120, 93, 50, 0.08)`.
- **Uso exclusivo:** barra interna de `2px` na vaga selecionada, nota `>= 85`, skills já presentes no perfil, borda de foco forte (`--k-border-strong`) e destaque do estado ativo na navegação.

### Stage Colors (Contained Organic Palette)
- **Nova:** `{colors.stage-nova-dark}` (`#73b390`) no escuro / `{colors.stage-nova-light}` (`#246a47`) no claro (verde folha suave).
- **Salva:** `{colors.stage-salva-dark}` (`#b5b1a6`) no escuro / `{colors.stage-salva-light}` (`#5e5a51`) no claro (pedra clara quente).
- **Aplicada:** `{colors.stage-aplicada-dark}` (`#c98b68`) no escuro / `{colors.stage-aplicada-light}` (`#93512e`) no claro (terracota suave).
- **Entrevista:** `{colors.stage-entrevista-dark}` (`#d9bc7e`) no escuro / `{colors.stage-entrevista-light}` (`#7b5c18`) no claro (ouro champanhe).
- **Ignorada:** `{colors.stage-ignorada-dark}` (`#83817a`) no escuro / `{colors.stage-ignorada-light}` (`#646159`) no claro (cinza pedra neutro).
- **Perigo (`Danger`):** `{colors.danger-dark}` (`#ea7d74`) no escuro / `{colors.danger-light}` (`#b5362e`) no claro.

### Named Rules
**The One Sand Thread Rule.** O chrome principal e os botões primários permanecem monocromáticos; o único acento de marca (`#c8b08a` / `#785d32`) aparece apenas em seleção, nota `>= 85`, requisitos atendidos e foco. Etapas da candidatura usam seus tons orgânicos contidos.

**The Single Primary Action Rule.** Por viewport, apenas uma ação principal carrega o preenchimento sólido monocromático de alto contraste (`#f4f3ef` no escuro / `#161614` no claro).

**The No Cascaded Opacity Rule.** Estados inativos usam tokens explícitos verificados, nunca opacidade sobre texto.

## Typography

**Display & Body Font:** `Figtree` (com fallback `system-ui, -apple-system, sans-serif`)
**Label & Numeric Font:** `JetBrains Mono` (com fallback `ui-monospace, monospace`)

**Character:** `Figtree` oferece abertura humanista e leitura limpa em listas densas em português, enquanto `JetBrains Mono` ancora notas `0–100`, datas de carimbo, contadores e atalhos de teclado com alinhamento tabular.

### Hierarchy
- **Headline** (`700`, `1.375rem` / `22px`, line-height `1.25`, tracking `-0.02em`): Cabeçalhos principais de tela e título protagonista do cargo na ficha aberta.
- **Title** (`700`, `1.0625rem` / `17px`, line-height `1.35`, tracking `-0.015em`): Títulos de painéis e diálogos modais.
- **Body** (`400–600`, `0.875rem` / `14px` desktop e `1rem` / `16px` inputs mobile, line-height `1.5`, medida máxima `65ch`): Títulos de vagas, descrições, resumos e formulários.
- **Label** (`600–700`, `0.75rem` / `12px`, line-height `1.35`, `tabular-nums`): Notas percentuais, carimbos datados, contadores, cronômetro de coleta e atalhos.

### Named Rules
**The 16px Mobile Input Floor Rule.** Todo `<input>`, `<select>` e `<textarea>` mantém `16px` (`1rem`) e conforto tátil (`>= 44px`) abaixo de `640px`.

**The No Eyebrow Rule.** Títulos de seção falam por si mesmos; nunca anteponha rótulos decorativos em caixa alta acima de um heading.

## Layout

- **Desktop (`>= 1024px`) e Ultrawide (`>= 1920px`):** Sidebar vertical fixa à esquerda (`15rem` aberta / `4.5rem` recolhida) sobre `--k-rail` + palco principal fluido progressivo (`max-w-[1440px]`, `2xl:max-w-[1680px]`, `min-[2400px]:max-w-[1960px]`), mantendo medida de leitura `max-w-[65ch]` na ficha. No modo **Lista + Ficha (`split`)**, a listagem (`minmax(320px, 38%)`, `2xl:minmax(380px, 36%)`) e a ficha (`1fr`) vivem em **dois painéis `.k-panel` separados** com respiro (`gap-3.5 lg:gap-4`) e altura escalável (`calc(100dvh - 9.5rem)`).
- **Mobile (`< 768px`):** Cabeçalho compacto (`56px`) + controles enxutos com alvos `>= 44×44px` + `BottomNav` fixa (`60px` + `safe-area-inset-bottom`). No modo **Funil (`kanban`)**, telas estreitas usam abas de coluna em largura total.

## Elevation & Depth

Superfícies em repouso são planas, separadas por degraus tonais quentes e bordas sólidas de `1px` (`--k-border-subtle`). Sombras existem exclusivamente em camadas flutuantes (`ModalDialog`, `SlideDrawer`, popovers e `Toasts`), sem `backdrop-filter`.

### Shadow Vocabulary
- **Overlay Drawer** (`box-shadow: -20px 0 48px rgba(10, 10, 9, 0.64)`): Separa a ficha deslizante sobre listas.
- **Floating Dialog & Popover** (`box-shadow: 0 20px 48px rgba(10, 10, 9, 0.62)`): Eleva diálogos modais, Command Palette e menus de etapa.

### Named Rules
**The Border-Or-Shadow Rule.** Contêineres em repouso usam apenas borda de `1px`; sombras pertencem apenas a camadas flutuantes.

## Shapes

- **Painéis principais (`16px` radius / `rounded-2xl`):** Cantos macios de estúdio para listas, fichas, colunas do funil e modais.
- **Cards, campos e popovers (`12px` radius / `rounded-xl`):** Curvatura concêntrica interna para `.k-input`, `.k-select` e cards do Kanban.
- **Ações e Chips (`9999px` pill):** Diferenciação imediata de controles clicáveis.
- **Etiqueta de etapa (`Stamp`, `6px` radius, borda `1px` no tom da etapa):** Rótulo discreto em caixa alta mono acompanhando o avanço da candidatura.

## Components

### Buttons
- **Shape:** Pílula (`9999px`), altura mínima `36px–40px` no desktop e `44px` (`min-h-11`) no mobile.
- **Primary:** Fundo `--k-primary` (`#f4f3ef` no escuro / `#161614` no claro) com texto `--k-on-primary`; `:active` aplica `transform: scale(0.97)` em `140ms var(--ease-out)`.

### Chips & Stage Tabs
- **Stage Tabs:** Selecionam a etapa do funil sem resetar filtros ortogonais ativos.
- **Filter Chips:** Combinam `Alto match 75%+`, modalidade, trilha e fonte livremente, com acesso ao `"Limpar fora do perfil"` em todas as larguras (e via `CommandPalette`).

### Cards / Job Rows & Decision Dossier
- **CapyGuide:** Faixa enxuta no topo (`px-3.5 py-2`, avatar `48px–56px`), ocultada no estado vazio puro para evitar duplicidade e com dispensa em `celebrating`, `sleeping` e `announcing`.
- **JobRow:** Três linhas limpas com respiro (`px-4 py-3.5`): título (até 2 linhas), `empresa · local · fonte` em tom muted e `etapa · data`. À direita, nota mono (fio areia/bronze apenas se `>= 85`) e origem (`IA` ou `Local`). Botão rápido de salvar oculto em vagas `aplicada`/`entrevista`.
- **Selecionado:** Superfície `--k-surface-2` + barra interna esquerda de `2px` em `--k-primary-bright` (`#c8b08a` / `#785d32`).
- **JobDetail:** Hierarquia de decisão em 5 segundos — cabeçalho protagonista (`22px`), `CandidacyTrail` integrada em `--k-surface-2`, matriz de requisitos com match em areia/bronze, leitura explícita Local vs. Gemini e bloco de descrição (`max-w-[65ch]`) + anotações com auto-save.

### Signature Component: Capivara ilustrada (`CapyMascot`)
- **Arte:** Ilustração 2D flat e macia, sem contorno preto, com fundo transparente e sombra translúcida, legível nos temas escuro e claro.
- **Arquivos:** 8 poses em `public/brand/capy-<pose>.webp` (`waving`, `searching`, `excited`, `sleeping`, `calm`, `reading`, `approving` e `portrait`). `capyPoses.ts` liga cada estado do app à imagem certa; `CapyMascot` renderiza o `<img>` dimensionado.

## Do's and Don'ts

### Do:
- **Do** exibir explicitamente a origem da pontuação e da análise (`Análise local` vs `Análise do Gemini`).
- **Do** manter abas de etapa independentes dos filtros combináveis e encerrar todos os overlays em `<ModalDialog>` / `<SlideDrawer>` com *focus trap*.
- **Do** abrir e fechar a `CommandPalette` (`Ctrl K` / `/`) instantaneamente (`0ms`) com navegação por setas.

### Don't:
- **Don't** usar preto puro `#000000`, azulado frio, roxos/neon de IA ou opacidades cascateadas sobre textos.
- **Don't** multiplicar acentos além do fio areia/bronze e das etapas da candidatura; **don't** disparar `setState` dentro de `requestAnimationFrame` / `pointermove`.
- **Don't** animar propriedades de layout (`width`, `height`, `top`, `left`) em drawers ou listas.
