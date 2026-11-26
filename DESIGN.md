---
name: Karreira
description: Sistema visual operacional Obsidian Monocromático (cor exclusiva nas etapas da vaga) para triagem local de vagas e acompanhamento de candidaturas com IA opcional e capivara ilustrada.
colors:
  obsidian-bg: "#0b0c0e"
  obsidian-rail: "#08090b"
  obsidian-surface: "#121417"
  obsidian-raised: "#1a1d22"
  daylight-bg: "#fafafa"
  daylight-rail: "#f3f4f6"
  paper-white: "#ffffff"
  daylight-subtle: "#f2f3f5"
  ink-light: "#111214"
  ink-dark: "#f4f5f7"
  ink-secondary-light: "#464a54"
  ink-secondary-dark: "#b4b9c4"
  ink-muted-light: "#5f6470"
  ink-muted-dark: "#8c929f"
  stage-nova-dark: "#58b884"
  stage-nova-light: "#1d6f47"
  stage-salva-dark: "#c4bcb0"
  stage-salva-light: "#635c52"
  stage-aplicada-dark: "#c9825b"
  stage-aplicada-light: "#944e2b"
  stage-entrevista-dark: "#dfc47b"
  stage-entrevista-light: "#805f12"
  border-control-light: "#7a808c"
  border-control-dark: "#686e7a"
  danger-light: "#b8322c"
  danger-dark: "#f07b72"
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
  lg: "14px"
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
    textColor: "{colors.obsidian-bg}"
    rounded: "{rounded.pill}"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.paper-white}"
  button-secondary:
    backgroundColor: "{colors.obsidian-raised}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.pill}"
    padding: "8px 14px"
  card-dossier:
    backgroundColor: "{colors.obsidian-surface}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.lg}"
    padding: "16px 20px"
  input-field:
    backgroundColor: "{colors.obsidian-raised}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
---

# Design System: Karreira

## Overview

**Creative North Star: "Obsidian Monocromático — cor só onde a vaga avança"**

O Karreira é uma ferramenta operacional diária (`Operate` mode, prioridade no tema escuro) inspirada na nitidez minimalista da Vercel e do Linear. Toda a interface estrutural (navegação, botões, filtros, requisitos, notas e listas) é **100% monocromática de alto contraste** (Obsidian `#0B0C0E` + branco `#F4F5F7` no escuro; `#FAFAFA` + `#111214` no claro). A cor existe **exclusivamente nas etapas das vagas** (`Nova` esmeralda, `Salva` azul aço, `Aplicada` índigo suave, `Entrevista` ouro champanhe), transformando o avanço do funil no único código cromático da tela.

O sistema rejeita estética genérica de IA (preto `#000000`, neon, roxo/índigo no chrome geral, vidro com blur) e fundos lavados.

**Key Characteristics:**
- WCAG 2.1 AA verificado em todos os textos monocromáticos (`>= 5.41:1` no Escuro, `>= 4.89:1` no Claro) e em todas as 4 etapas coloridas (`>= 6.57:1` no Escuro, `>= 5.88:1` no Claro).
- Escala tipográfica ancorada em `16px`, `Figtree` para leitura e `JetBrains Mono` para notas e datas.
- Capivara ilustrada em 2D (flat, sem contorno), uma imagem WebP transparente por pose em `public/brand/capy-<pose>.webp`.
- Micro-interações rápidas (`140–230ms`), apenas `transform` e `opacity`, zero animação em `Ctrl K`.

## Colors

Chrome 100% monocromático de alto contraste + cor semântica reservada apenas às etapas da candidatura (`CandidacyTrail`, `Stamp`, pontos de etapa e colunas do Kanban).

### Primary CTA & Chrome (Pure Monochrome)
- **Dark:** `{colors.ink-dark}` (`#f4f5f7`) com texto `{colors.obsidian-bg}` (`#0b0c0e`); superfícies `#0b0c0e`, `#121417`, `#1a1d22`.
- **Light:** `{colors.ink-light}` (`#111214`) com texto `{colors.paper-white}` (`#ffffff`); superfícies `#fafafa`, `#ffffff`, `#f2f3f5`.

### Stage Colors (Only Color in the App — Organic, Zero AI Blue/Purple)
- **Nova:** `{colors.stage-nova-dark}` (`#58b884`) no escuro / `{colors.stage-nova-light}` (`#1d6f47`) no claro (verde folha natural).
- **Salva:** `{colors.stage-salva-dark}` (`#c4bcb0`) no escuro / `{colors.stage-salva-light}` (`#635c52`) no claro (areia quente).
- **Aplicada:** `{colors.stage-aplicada-dark}` (`#c9825b`) no escuro / `{colors.stage-aplicada-light}` (`#944e2b`) no claro (terracota suave).
- **Entrevista:** `{colors.stage-entrevista-dark}` (`#dfc47b`) no escuro / `{colors.stage-entrevista-light}` (`#805f12`) no claro (ouro champanhe).
- **Ignorada:** Cinza neutro muted (`#7f8592` / `#5f6470`).

### Named Rules
**The Stages-Only Color Rule.** Botões, sidebar, requisitos, notas e cabeçalhos permanecem estritamente monocromáticos; a cor existe apenas para identificar e acompanhar a etapa de cada vaga (e erros destrutivos em `Danger`).

**The Single Primary Action Rule.** Por viewport, apenas uma ação principal carrega o preenchimento sólido monocromático de alto contraste (`#f4f5f7` no escuro / `#111214` no claro).

**The No Cascaded Opacity Rule.** Estados inativos usam tokens explícitos verificados, nunca opacidade sobre texto.

## Typography

**Display & Body Font:** `Figtree` (com fallback `system-ui, -apple-system, sans-serif`)
**Label & Numeric Font:** `JetBrains Mono` (com fallback `ui-monospace, monospace`)

**Character:** `Figtree` oferece abertura humanista e leitura limpa em listas densas em português, enquanto `JetBrains Mono` ancora notas `0–100`, datas de carimbo, contadores e atalhos de teclado com alinhamento tabular.

### Hierarchy
- **Headline** (`700`, `1.375rem` / `22px`, line-height `1.25`, tracking `-0.02em`): Cabeçalhos principais de tela e título do cargo na ficha aberta.
- **Title** (`700`, `1.0625rem` / `17px`, line-height `1.35`, tracking `-0.015em`): Títulos de painéis e diálogos modais.
- **Body** (`400–600`, `0.875rem` / `14px` desktop e `1rem` / `16px` inputs mobile, line-height `1.5`, medida máxima `68ch`): Títulos de vagas, descrições, resumos da IA e formulários.
- **Label** (`600–700`, `0.75rem` / `12px`, line-height `1.35`, `tabular-nums`): Notas percentuais, carimbos datados, contadores, cronômetro de coleta e atalhos.

### Named Rules
**The 16px Mobile Input Floor Rule.** Todo `<input>`, `<select>` e `<textarea>` mantém legibilidade e conforto tátil abaixo de `640px`.

**The No Eyebrow Rule.** Títulos de seção falam por si mesmos; nunca anteponha rótulos decorativos em caixa alta acima de um heading.

## Layout

- **Desktop (`>= 1024px`):** Sidebar vertical fixa à esquerda (`232px` aberta / `68px` recolhida) sobre `--k-rail` + palco principal fluido (`max-w-[1400px]`). No modo **Lista + Ficha (`split`)**, listagem (`42%`) e ficha (`58%`) dividem um painel de altura calculada (`calc(100dvh - 10.5rem)`).
- **Mobile (`< 768px`):** Cabeçalho compacto (`56px`) + abas horizontais enxutas + `BottomNav` fixa (`60px` + `safe-area-inset-bottom`). No modo **Funil (`kanban`)**, telas estreitas usam abas de coluna em largura total.

## Elevation & Depth

Superfícies em repouso são planas, separadas por degraus tonais precisos e bordas sólidas de `1px` (`--k-border-subtle`). Sombras existem exclusivamente em camadas flutuantes (`ModalDialog`, `SlideDrawer`, popovers e `Toasts`), sem `backdrop-filter` sobre fundos opacos.

### Shadow Vocabulary
- **Overlay Drawer** (`box-shadow: -20px 0 48px rgba(0, 0, 0, 0.64)`): Separa a ficha deslizante sobre listas.
- **Floating Dialog & Popover** (`box-shadow: 0 20px 48px rgba(0, 0, 0, 0.62)`): Eleva diálogos modais, Command Palette e menus de etapa.

### Named Rules
**The Border-Or-Shadow Rule.** Contêineres em repouso usam apenas borda de `1px`; sombras pertencem apenas a camadas flutuantes.

## Shapes

- **Painéis e Fichas (`14px` radius):** Cantos firmes para listas, fichas e colunas de funil.
- **Campos e Popovers (`10px–12px` radius):** Curvatura concêntrica interna.
- **Ações e Chips (`9999px` pill):** Diferenciação imediata de controles clicáveis.
- **Etiqueta de etapa (`Stamp`, `6px` radius, borda `1px` neutra):** Rótulo discreto em caixa alta mono, sem inclinação nem cor (exceto `Entrevista` em âmbar).

## Components

### Buttons
- **Shape:** Pílula (`9999px`), altura mínima `36px` no desktop e `44px` em alvos primários mobile.
- **Primary:** Fundo `--k-primary` (`#f4f5f7` no escuro / `#111214` no claro) com texto `--k-on-primary`; `:active` aplica `transform: scale(0.97)` em `140ms var(--ease-out)`.

### Chips & Stage Tabs
- **Stage Tabs:** Selecionam a etapa do funil sem resetar filtros ortogonais ativos.
- **Filter Chips:** Combinam `Alto match 75%+`, modalidade, trilha e fonte livremente.

### Cards / Job Rows
- **JobRow:** três linhas limpas: título (até 2 linhas), `empresa · local · fonte` em tom muted e `etapa · data`. À direita, a nota como número mono (âmbar apenas se `>= 85`) e a origem (`✦ IA` ou `Local`) em texto muted. Sem avatar colorido e sem excesso de chips.
- **Selecionado:** superfície `--k-surface-2` + barra interna de `2px` em âmbar (`--k-primary-bright`).

### Signature Component: Capivara ilustrada (`CapyMascot`)
- **Arte:** ilustração 2D flat e macia, sem contorno preto, com fundo transparente e sombra translúcida, legível nos temas escuro e claro.
- **Arquivos:** `public/brand/capy-<pose>.webp` (384px). `capyPoses.ts` liga cada estado do app à imagem certa; `CapyMascot` renderiza o `<img>` dimensionado.
- **Uma pose por parte do app:** `waving`, `searching`, `excited`, `sleeping`, `calm`, `reading`, `approving` e `portrait`.

## Do's and Don'ts

### Do:
- **Do** exibir explicitamente a origem da pontuação (`IA` vs `Local`).
- **Do** manter abas de etapa independentes dos filtros combináveis e encerrar todos os overlays em `<ModalDialog>` / `<SlideDrawer>` com *focus trap*.
- **Do** abrir e fechar a `CommandPalette` (`Ctrl K` / `/`) instantaneamente (`0ms`) com navegação por setas.

### Don't:
- **Don't** usar preto puro `#000000`, roxos/neon de IA ou opacidades cascateadas sobre textos.
- **Don't** colorir chips, avatares ou múltiplos status ao mesmo tempo; **don't** disparar `setState` dentro de `requestAnimationFrame` / `pointermove`.
- **Don't** animar propriedades de layout (`width`, `height`, `top`, `left`) em drawers ou listas.
