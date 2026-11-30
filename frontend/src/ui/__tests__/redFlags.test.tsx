import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api";
import type { Job, RedFlagSummary } from "../../types";
import { CommandPalette } from "../CommandPalette";
import { JobDetail } from "../JobDetail";
import { JobRow, JobsScreen } from "../JobsScreen";
import { RedFlagBadge } from "../RedFlagBadge";
import { EvidenceText, RedFlagsSection } from "../RedFlagsSection";
import { flaggedJob, job, makeKarreiraState, profile, tracks } from "./fixtures";

const detailProps = {
  analyzing: false,
  feedback: null,
  onChangeStatus: vi.fn(),
  onSaveNotes: vi.fn(),
  onAnalyze: vi.fn(),
  onDelete: vi.fn(),
  open: true,
  onClose: vi.fn(),
};

const attentionOnly: RedFlagSummary = {
  version: 1,
  count: 1,
  strong_count: 0,
  level: "attention",
  items: [flaggedJob.red_flags!.items[1]],
};

describe("Sinais de alerta · selo da lista", () => {
  it("mostra contagem e severidade em texto (não só cor) e aria-label completo", () => {
    render(<JobRow job={flaggedJob} selected={false} onSelect={vi.fn()} />);
    const badge = screen.getByRole("img", { name: "2 sinais de alerta, 1 forte" });
    expect(badge).toHaveTextContent("2 · forte");
    expect(badge).toHaveAttribute("data-red-flag-badge", "strong");
  });

  it("só atenção: texto sem 'forte', singular correto", () => {
    render(<RedFlagBadge flags={attentionOnly} />);
    const badge = screen.getByRole("img", { name: "1 sinal de alerta" });
    expect(badge).toHaveTextContent("1");
    expect(badge.textContent).not.toContain("forte");
    expect(badge).toHaveAttribute("data-red-flag-badge", "attention");
  });

  it("sem sinais ou back-end antigo: nenhum selo (não existe '0')", () => {
    const { container, rerender } = render(<JobRow job={job} selected={false} onSelect={vi.fn()} />);
    expect(container.querySelector("[data-red-flag-badge]")).toBeNull();
    rerender(
      <JobRow
        job={{ ...job, red_flags: { version: 1, count: 0, strong_count: 0, level: "none", items: [] } }}
        selected={false}
        onSelect={vi.fn()}
      />
    );
    expect(container.querySelector("[data-red-flag-badge]")).toBeNull();
    rerender(<JobRow job={{ ...job, red_flags: null }} selected={false} onSelect={vi.fn()} />);
    expect(container.querySelector("[data-red-flag-badge]")).toBeNull();
  });
});

describe("Sinais de alerta · ficha", () => {
  it("seção com rótulo, severidade escrita, mensagem, trecho com <mark> e rodapé", () => {
    render(<JobDetail {...detailProps} job={flaggedJob} />);
    const section = screen.getByRole("region", { name: "Sinais de alerta" });
    const strong = section.querySelector('[data-red-flag="dados_sensiveis_antecipados"]') as HTMLElement;
    expect(within(strong).getByText("Menciona dados sensíveis na candidatura").tagName).toBe("STRONG");
    expect(within(strong).getByText("Forte")).toBeInTheDocument();
    expect(within(strong).getByText("A vaga menciona CPF e RG na candidatura. Leia o trecho antes de decidir.")).toBeInTheDocument();
    const quote = strong.querySelector("blockquote") as HTMLElement;
    expect(quote.textContent).toBe("Envie seu currículo junto com CPF e RG para análise.");
    expect(quote.querySelector("mark")?.textContent).toBe("CPF");
    const attention = section.querySelector('[data-red-flag="salario_a_combinar"]') as HTMLElement;
    expect(within(attention).getByText("Atenção")).toBeInTheDocument();
    expect(attention.querySelector("mark")?.textContent).toBe("a combinar");
    expect(
      within(section).getByText("Sinais calculados localmente a partir do texto da vaga. Confira antes de descartar.")
    ).toBeInTheDocument();
  });

  it("a ordem é forte primeiro e a seção some sem sinais ou no back-end antigo", () => {
    const { rerender } = render(<JobDetail {...detailProps} job={flaggedJob} />);
    const items = document.querySelectorAll("[data-red-flag]");
    expect(items[0].getAttribute("data-severity")).toBe("strong");
    rerender(<JobDetail {...detailProps} job={job} />);
    expect(screen.queryByRole("region", { name: "Sinais de alerta" })).toBeNull();
    rerender(
      <JobDetail
        {...detailProps}
        job={{ ...job, red_flags: { version: 1, count: 0, strong_count: 0, level: "none", items: [] } }}
      />
    );
    expect(screen.queryByRole("region", { name: "Sinais de alerta" })).toBeNull();
  });

  it("offsets inválidos mostram o trecho sem destaque e sem quebrar", () => {
    const text = "Envie CPF";
    const cases: Array<[number | null, number | null]> = [
      [null, null], [-1, 3], [5, 2], [3, 3], [0, 99], [1.5, 4], [Number.NaN, 4],
    ];
    for (const [s, e] of cases) {
      const { container, unmount } = render(
        <p>
          <EvidenceText text={text} start={s} end={e} />
        </p>
      );
      expect(container.textContent).toBe(text);
      expect(container.querySelector("mark")).toBeNull();
      unmount();
    }
  });

  it("trecho com HTML aparece como texto puro (sem injeção) e o acento não desloca o destaque", () => {
    const evil = '<img src=x onerror="alert(1)"> pagar taxa ção';
    const start = evil.indexOf("pagar");
    const flags: RedFlagSummary = {
      version: 1, count: 1, strong_count: 1, level: "strong",
      items: [{
        id: "pagamento_antecipado", severity: "strong", label: "Menciona pagamento do candidato",
        message: "A vaga menciona pagamento do candidato: 'pagar taxa'. Leia o trecho antes de decidir.",
        evidence: { field: "description", text: evil, match_start: start, match_end: start + 11 },
        origin: "local",
      }],
    };
    const { container } = render(<RedFlagsSection flags={flags} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("blockquote")?.textContent).toBe(evil);
    expect(container.querySelector("mark")?.textContent).toBe("pagar taxa ");
  });

  it("itens de origem IA (Fase B) não aparecem na Fase A", () => {
    const flags: RedFlagSummary = {
      ...attentionOnly,
      items: [{ ...attentionOnly.items[0], origin: "ai" }],
    };
    const { container } = render(<RedFlagsSection flags={flags} />);
    expect(container.querySelector("[data-red-flags-section]")).toBeNull();
  });
});

describe("Sinais de alerta · filtro", () => {
  afterEach(() => vi.restoreAllMocks());

  it("chip com aria-pressed liga o filtro e conta como filtro ativo", () => {
    const setHideStrongFlags = vi.fn();
    const k = makeKarreiraState({ hideStrongFlags: false, setHideStrongFlags });
    const { rerender } = render(<JobsScreen k={k} profile={profile} tracks={tracks} />);
    const chip = screen.getByRole("button", { name: "Ocultar alerta forte" });
    expect(chip).toHaveAttribute("aria-pressed", "false");
    expect(chip.className).toContain("min-h-11");
    fireEvent.click(chip);
    expect(setHideStrongFlags).toHaveBeenCalledWith(true);

    const clearFilters = vi.fn();
    rerender(
      <JobsScreen
        k={makeKarreiraState({ hideStrongFlags: true, setHideStrongFlags, hiddenByFlags: 3, clearFilters })}
        profile={profile}
        tracks={tracks}
      />
    );
    expect(screen.getByRole("button", { name: "Ocultar alerta forte" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("3 vagas ocultas por alerta forte.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(clearFilters).toHaveBeenCalled();
  });

  it("aviso no singular e nada com o filtro desligado", () => {
    const { rerender } = render(
      <JobsScreen k={makeKarreiraState({ hideStrongFlags: true, hiddenByFlags: 1 })} profile={profile} tracks={tracks} />
    );
    expect(screen.getByText("1 vaga oculta por alerta forte.")).toBeInTheDocument();
    rerender(
      <JobsScreen k={makeKarreiraState({ hideStrongFlags: false, hiddenByFlags: 4 })} profile={profile} tracks={tracks} />
    );
    expect(screen.queryByText(/ocultas? por alerta forte/)).toBeNull();
  });

  it("api.listJobs manda hide_flags=strong só quando ligado", async () => {
    const fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(JSON.stringify({ jobs: [], stats: {}, hidden_by_flags: 2 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    const res = await api.listJobs({ hideStrongFlags: true });
    expect(String(fetchMock.mock.calls[0][0])).toContain("hide_flags=strong");
    expect(res.hidden_by_flags).toBe(2);
    await api.listJobs({});
    expect(String(fetchMock.mock.calls[1][0])).not.toContain("hide_flags");
    vi.unstubAllGlobals();
  });

  it("paleta de comandos alterna o filtro", () => {
    const onToggle = vi.fn();
    const onNavigate = vi.fn();
    render(
      <CommandPalette
        open
        onClose={vi.fn()}
        jobs={[] as Job[]}
        query=""
        viewMode="split"
        onApplyQuery={vi.fn()}
        onSelectJob={vi.fn()}
        onNavigate={onNavigate}
        onChangeViewMode={vi.fn()}
        onToggleTheme={vi.fn()}
        onOpenManual={vi.fn()}
        onStartSearch={vi.fn()}
        hideStrongFlags={false}
        onToggleHideStrongFlags={onToggle}
      />
    );
    fireEvent.click(screen.getByRole("option", { name: /Ocultar vagas com alerta forte/ }));
    expect(onToggle).toHaveBeenCalled();
    expect(onNavigate).toHaveBeenCalledWith("jobs");
  });
});

describe("Ajustes da revisão da Robin", () => {
  it("botões de IA da ficha têm 44 px no celular (min-h-11)", () => {
    const local = { ...job, analysis_source: "heuristic", analysis_label: "Heurística", ai_summary: "", ai_strengths: [], ai_gaps: [], ai_cv_tips: [], ai_pitch: "" };
    const { rerender } = render(
      <JobDetail {...detailProps} job={job} geminiConfigured aiLabel="Codex" onOpenSettings={vi.fn()} />
    );
    expect(screen.getByRole("button", { name: "Reanalisar com Codex" }).className).toMatch(/(^|\s)min-h-11(\s|$)/);
    rerender(<JobDetail {...detailProps} job={local} geminiConfigured={false} aiLabel="Local" onOpenSettings={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Configurar IA" }).className).toMatch(/(^|\s)min-h-11(\s|$)/);
    rerender(
      <JobDetail {...detailProps} job={local} geminiConfigured={false} aiLabel="Local" aiChosenName="Codex" onOpenSettings={vi.fn()} />
    );
    for (const name of ["Analisar com Codex", "Configurar IA"]) {
      expect(screen.getByRole("button", { name }).className).toMatch(/(^|\s)min-h-11(\s|$)/);
    }
  });
});

describe("Correções da rodada QA (Robin/Elliot)", () => {
  it("botões de IA da ficha ocupam a largura e quebram linha no celular, sem truncar o provedor", () => {
    const local = { ...job, analysis_source: "heuristic", analysis_label: "Heurística", ai_summary: "", ai_strengths: [], ai_gaps: [], ai_cv_tips: [], ai_pitch: "" };
    const check = (el: HTMLElement) => {
      for (const c of ["w-full", "sm:w-auto", "max-w-full", "min-w-0", "whitespace-normal", "break-words", "min-h-11"]) {
        expect(el.className.split(/\s+/)).toContain(c);
      }
      expect(el.className).not.toMatch(/(^|\s)(truncate|whitespace-nowrap|shrink-0)(\s|$)/);
    };
    const { rerender } = render(
      <JobDetail {...detailProps} job={{ ...job, analysis_source: "agy_cli" }} geminiConfigured aiLabel="Gemini (assinatura)" />
    );
    const re = screen.getByRole("button", { name: "Reanalisar com Gemini (assinatura)" });
    expect(re).toHaveTextContent("Reanalisar com Gemini (assinatura)");
    check(re);
    // O contêiner da nota empilha no celular (coluna, itens esticados)
    const col = re.parentElement as HTMLElement;
    expect(col.className.split(/\s+/)).toEqual(expect.arrayContaining(["flex-col", "items-stretch", "min-w-0"]));

    rerender(<JobDetail {...detailProps} job={local} geminiConfigured aiLabel="Gemini (assinatura)" />);
    check(screen.getByRole("button", { name: "Analisar com Gemini (assinatura)" }));

    rerender(
      <JobDetail {...detailProps} job={{ ...job, analysis_source: "agy_cli" }} geminiConfigured={false} aiLabel="Local"
        aiChosenName="Gemini (assinatura)" onOpenSettings={vi.fn()} />
    );
    check(screen.getByRole("button", { name: "Reanalisar com Gemini (assinatura)" }));
    check(screen.getByRole("button", { name: "Configurar IA" }));
  });

  it("offsets em code points: emoji antes do trecho não desloca o <mark>", () => {
    const text = "🚀🔥🎯 Envie seu CPF para seguir";
    // Offsets como o Python calcula (code points)
    const start = Array.from(text).join("").indexOf("CPF") - 3; // 3 emoji = 3 code points, 6 unidades UTF-16
    expect(Array.from(text).slice(start, start + 3).join("")).toBe("CPF");
    const { container } = render(
      <p>
        <EvidenceText text={text} start={start} end={start + 3} />
      </p>
    );
    expect(container.querySelector("mark")?.textContent).toBe("CPF");
    expect(container.textContent).toBe(text);
    // limite em code points: end = tamanho em code points é válido; além disso, sem destaque
    const n = Array.from(text).length;
    const { container: c2 } = render(<p><EvidenceText text={text} start={n - 6} end={n} /></p>);
    expect(c2.querySelector("mark")?.textContent).toBe("seguir");
    const { container: c3 } = render(<p><EvidenceText text={text} start={0} end={n + 1} /></p>);
    expect(c3.querySelector("mark")).toBeNull();
  });

  it("ícone do alerta forte é preenchido; atenção só contorno; texto e aria-label mantidos", () => {
    const { container, rerender } = render(<RedFlagBadge flags={flaggedJob.red_flags} />);
    const badge = screen.getByRole("img", { name: "2 sinais de alerta, 1 forte" });
    expect(badge).toHaveTextContent("2 · forte");
    const svg = container.querySelector("svg") as SVGElement;
    expect(svg.getAttribute("data-icon-fill")).toBe("filled");
    expect(svg.getAttribute("fill")).toBe("currentColor");
    rerender(<RedFlagBadge flags={attentionOnly} />);
    const svg2 = container.querySelector("svg") as SVGElement;
    expect(svg2.getAttribute("data-icon-fill")).toBe("outline");
    expect(svg2.getAttribute("fill")).toBe("none");
  });
});
