---
name: Karreira
description: Sistema visual operacional Sálvia Quieta para triagem local de vagas e acompanhamento de candidaturas com IA opcional e capivara ilustrada.
colors:
  salvia: "#4a6f5f"
  salvia-deep: "#3f6253"
  salvia-dark: "#4f7565"
  salvia-mist: "#a3c4b4"
  stone-night: "#181a19"
  stone-rail: "#151716"
  stone-surface: "#1e2120"
  stone-surface-raised: "#242826"
  linen-paper: "#f7f7f5"
  linen-rail: "#f2f2ef"
  paper-white: "#ffffff"
  linen-subtle: "#f2f3f0"
  ink-light: "#1f2221"
  ink-dark: "#e6e7e5"
  ink-secondary-light: "#4a4f4c"
  ink-secondary-dark: "#b4b8b5"
  ink-muted-light: "#5f6461"
  ink-muted-dark: "#959a97"
  border-control-light: "#848986"
  border-control-dark: "#707572"
  danger-light: "#9a3e38"
  danger-dark: "#e0a49e"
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
    backgroundColor: "{colors.salvia}"
    textColor: "{colors.paper-white}"
    rounded: "{rounded.pill}"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.salvia-deep}"
  button-secondary:
    backgroundColor: "{colors.linen-subtle}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.pill}"
    padding: "8px 14px"
  card-dossier:
    backgroundColor: "{colors.paper-white}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.lg}"
    padding: "16px 20px"
  input-field:
    backgroundColor: "{colors.linen-subtle}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
---

# Design System: Karreira

## Overview

**Creative North Star: "Sálvia Quieta — a mesa limpa"**

O Karreira é uma ferramenta operacional diária (`Operate` mode) usada por horas seguidas. A linguagem **Sálvia Quieta** é quase monocromática: pedra neutra à noite, linho de dia e **um único acento sálvia**. A cor é um sinal raro e por isso significa algo: ação principal, item ativo e vaga com match `>= 85`. Todo o resto é tipografia, espaço e cinzas calibrados. A capivara ilustrada de pelagem caramelo é o único elemento com calor visual na tela.

O sistema rejeita estética genérica de IA (preto `#000000`, neon, roxo/índigo, vidro com blur) e também o "arco-íris de status": chips coloridos, avatares coloridos e carimbos coloridos foram removidos.

**Key Characteristics:**
- WCAG 2.1 AA verificado: texto mínimo `4.82:1` no Escuro e `5.12:1` no Claro (26 pares por tema); bordas de controle `>= 3.0:1`.
- Escala tipográfica ancorada em `16px`, `Figtree` para leitura e `JetBrains Mono` para notas e datas.
- Capivara ilustrada em 2D (flat, sem contorno, terno sálvia), uma imagem WebP por pose, sem dependência de WebGL.
- Micro-interações rápidas (`140–230ms`), apenas `transform` e `opacity`, zero animação em `Ctrl K`.

## Colors

Neutros quase sem matiz + um acento. Sem cor secundária ou terciária decorativa.

### Primary
- **Sálvia** (`{colors.salvia}` no claro / `{colors.salvia-dark}` no escuro): preenchimento do CTA principal, indicador do item ativo (barra lateral de 2px, sublinhado de aba) e contador de vagas novas.
- **Sálvia Névoa** (`{colors.salvia-mist}`): texto de acento sobre o fundo escuro, usado só na nota `>= 85`, no rótulo "nova" e em requisitos atendidos.

### Neutral
- **Pedra** (`{colors.stone-night}`, `{colors.stone-rail}`, `{colors.stone-surface}`, `{colors.stone-surface-raised}`): hierarquia noturna.
- **Linho** (`{colors.linen-paper}`, `{colors.linen-rail}`, `{colors.paper-white}`, `{colors.linen-subtle}`): hierarquia diurna.
- **Tinta** (`ink`, `ink-secondary`, `ink-muted`): três níveis de texto; etapas, salário, trilha e origem da nota usam esses tons, nunca cor.
- **Danger** (`{colors.danger-light}` / `{colors.danger-dark}`): exclusivo para erro e ação destrutiva.

### Named Rules
**The One Accent Rule.** Só existe uma cor de acento. Ela aparece em no máximo três papéis: ação principal, item ativo e match `>= 85`. Se algo novo "precisa de cor", use peso tipográfico ou posição.

**The Single Primary Action Rule.** Por viewport, apenas uma ação tem preenchimento sólido sálvia.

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
**The 16px Mobile Input Floor Rule.** Todo `<input>`, `<select>` e `<textarea>` renderiza a `1rem` (`16px`) abaixo de `640px` para impedir o auto-zoom forçado do iOS Safari.

**The No Eyebrow Rule.** Títulos de seção falam por si mesmos; nunca anteponha rótulos decorativos em caixa alta acima de um heading.

## Layout

- **Desktop (`>= 1024px`):** Sidebar vertical fixa à esquerda (`232px` aberta / `68px` recolhida) sobre `--k-rail` + palco principal fluido (`max-w-[1400px]`). No modo **Lista + Ficha (`split`)**, listagem (`42%`) e ficha (`58%`) dividem um painel de altura calculada (`calc(100dvh - 10.5rem)`).
- **Mobile (`< 768px`):** Cabeçalho compacto (`56px`) + abas horizontais enxutas + `BottomNav` fixa (`60px` + `safe-area-inset-bottom`). No modo **Funil (`kanban`)**, telas estreitas usam abas de coluna em largura total.

## Elevation & Depth

Superfícies em repouso são planas, separadas por degraus tonais e bordas sólidas de `1px` (`--k-border-subtle`). Sombras existem exclusivamente em camadas flutuantes (`ModalDialog`, `SlideDrawer`, popovers e `Toasts`), sem `backdrop-filter` sobre fundos opacos.

### Shadow Vocabulary
- **Overlay Drawer** (`box-shadow: -16px 0 40px rgba(6, 10, 12, 0.46)`): Separa a ficha deslizante sobre listas.
- **Floating Dialog & Popover** (`box-shadow: 0 16px 40px rgba(6, 10, 12, 0.42)`): Eleva diálogos modais, Command Palette e menus de etapa.

### Named Rules
**The Border-Or-Shadow Rule.** Contêineres em repouso usam apenas borda de `1px`; sombras pertencem apenas a camadas flutuantes.

## Shapes

- **Painéis e Fichas (`14px` radius):** Cantos firmes para listas, fichas e colunas de funil.
- **Campos e Popovers (`10px–12px` radius):** Curvatura concêntrica interna.
- **Ações e Chips (`9999px` pill):** Diferenciação imediata de controles clicáveis.
- **Etiqueta de etapa (`Stamp`, `6px` radius, borda `1px` neutra):** Rótulo discreto em caixa alta mono, sem inclinação nem cor.

## Components

### Buttons
- **Shape:** Pílula (`9999px`), altura mínima `36px` no desktop e `44px` em alvos primários mobile.
- **Primary:** Fundo `--k-primary` com texto `--k-on-primary`; `:active` aplica `transform: scale(0.97)` em `140ms var(--ease-out)`.

### Chips & Stage Tabs
- **Stage Tabs:** Selecionam a etapa do funil sem resetar filtros ortogonais ativos.
- **Filter Chips:** Combinam `Alto match 75%+`, modalidade, trilha e fonte livremente.

### Cards / Job Rows
- **JobRow:** só três linhas: título (até 2 linhas), `empresa · local · fonte` em tom muted e `etapa · data`. À direita, a nota como número mono (sálvia apenas se `>= 85`) e a origem (`✦ IA` ou `Local`) em texto muted. Sem avatar, sem chips de trilha, nível ou salário: esses dados ficam na ficha da vaga.
- **Selecionado:** superfície elevada + barra interna de `2px` em sálvia.

### Signature Component: Capivara ilustrada (`CapyMascot`)
- **Arte:** ilustração 2D flat e macia, sem contorno preto: pelagem caramelo, focinho claro, terno sálvia, camisa off-white e gravata grafite. Fundo transparente e sombra de chão translúcida, legível nos temas claro e escuro.
- **Arquivos:** `public/brand/capy-<pose>.webp` (384px, ~20 KB cada). `capyPoses.ts` liga cada estado do app à imagem certa; `CapyMascot` é só um `<img>` dimensionado.
- **Uma pose por parte do app:**
  - Guia das vagas (`CapyGuide`): `waving` (tudo em dia, vagas novas, lista vazia), `searching` (busca rodando), `excited` (match `>= 85`), `sleeping` (muito tempo sem busca), `calm` (erro na coleta).
  - Lista de vagas vazia: `sleeping`, ou `searching` durante a busca.
  - Radar com busca rodando: `searching` (com lupa). Histórico vazio: `waving`.
  - Importação de currículo: `reading` (segurando uma folha).
  - Perfil salvo: `approving` (pata erguida e selo ✓ sálvia).
  - Trilha da candidatura: `portrait` (cabeça e ombros no passo atual).

## Do's and Don'ts

### Do:
- **Do** exibir explicitamente a origem da pontuação (`IA` vs `Local`).
- **Do** manter abas de etapa independentes dos filtros combináveis e encerrar todos os overlays em `<ModalDialog>` / `<SlideDrawer>` com *focus trap*.
- **Do** abrir e fechar a `CommandPalette` (`Ctrl K` / `/`) instantaneamente (`0ms`) com navegação por setas.

### Don't:
- **Don't** usar preto puro `#000000`, roxos/neon de IA ou opacidades cascateadas sobre textos.
- **Don't** colorir chips, avatares, etapas ou salário; **don't** disparar `setState` dentro de `requestAnimationFrame` / `pointermove`.
- **Don't** animar propriedades de layout (`width`, `height`, `top`, `left`) em drawers ou listas.
