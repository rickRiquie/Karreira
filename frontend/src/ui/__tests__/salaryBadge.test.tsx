import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { JobDetail } from "../JobDetail";
import { JobRow } from "../JobsScreen";
import { KanbanBoard } from "../KanbanBoard";
import { SalaryBadge } from "../SalaryBadge";
import {
  geminiSalaryInfo,
  job,
  localBenchmarkSalaryInfo,
  localRadarSalaryInfo,
  reportedSalaryInfo,
} from "./fixtures";

const norm = (text?: string | null) => (text ?? "").replace(/\s+/g, " ");

describe("SalaryBadge (Modo Duplo: Informado vs. Estimativa)", () => {
  it("renderiza salário informado sem prefixo ~, sem border-dashed e com rótulo Informado na vaga", () => {
    const { rerender } = render(
      <SalaryBadge salaryInfo={reportedSalaryInfo} variant="compact" />
    );
    const compact = document.querySelector('[data-salary-badge="compact"]');
    expect(compact).not.toBeNull();
    expect(compact).toHaveAttribute("data-salary-source", "reported");
    expect(compact).toHaveAttribute("data-salary-estimate", "false");
    expect(compact).toHaveAttribute("title", "Informado na vaga");
    expect(compact?.className).not.toContain("border-dashed");
    expect(compact?.textContent).toContain("R$ 7.000 – R$ 9.000");
    expect(compact?.textContent).toContain("CLT");
    expect(compact?.textContent).not.toContain("~");

    rerender(<SalaryBadge salaryInfo={reportedSalaryInfo} variant="detailed" />);
    const detailed = document.querySelector('[data-salary-badge="detailed"]');
    expect(detailed).not.toBeNull();
    const chip = detailed!.querySelector("span");
    expect(chip?.className).not.toContain("border-dashed");
    expect(detailed?.textContent).toContain("R$ 7.000 – R$ 9.000");
    expect(detailed?.textContent).toContain("CLT");
    expect(detailed?.textContent).toContain("Informado na vaga");
    expect(detailed?.textContent).not.toContain("~");
  });

  it("renderiza local_radar e local_benchmark com ~, border-dashed, Est. local e explicação no detailed", () => {
    const { rerender } = render(
      <SalaryBadge salaryInfo={localRadarSalaryInfo} variant="detailed" />
    );
    const radar = document.querySelector('[data-salary-badge="detailed"]');
    expect(radar).not.toBeNull();
    expect(radar).toHaveAttribute("data-salary-source", "local_radar");
    expect(radar).toHaveAttribute("data-salary-estimate", "true");
    expect(radar!.querySelector("span")?.className).toContain("border-dashed");
    expect(radar?.textContent).toContain("~R$ 4.500 – R$ 6.500");
    expect(radar?.textContent).toContain("Est. local");
    expect(
      screen.getByText("Estimativa local baseada em 5 vagas similares no seu radar.")
    ).toBeInTheDocument();

    rerender(<SalaryBadge salaryInfo={localBenchmarkSalaryInfo} variant="detailed" />);
    const bench = document.querySelector('[data-salary-badge="detailed"]');
    expect(bench).not.toBeNull();
    expect(bench).toHaveAttribute("data-salary-source", "local_benchmark");
    expect(bench!.querySelector("span")?.className).toContain("border-dashed");
    expect(bench?.textContent).toContain("~R$ 4.000 – R$ 6.000");
    expect(bench?.textContent).toContain("Est. local");
    expect(
      screen.getByText("Faixa de referência de mercado para Back-end Node.js · Júnior.")
    ).toBeInTheDocument();
  });

  it("renderiza estimativa Gemini com ~, border-dashed, Est. Gemini e explicação no detailed", () => {
    render(<SalaryBadge salaryInfo={geminiSalaryInfo} variant="detailed" />);
    const badge = document.querySelector('[data-salary-badge="detailed"]');
    expect(badge).not.toBeNull();
    expect(badge).toHaveAttribute("data-salary-source", "gemini");
    expect(badge).toHaveAttribute("data-salary-estimate", "true");
    expect(badge!.querySelector("span")?.className).toContain("border-dashed");
    expect(badge?.textContent).toContain("~R$ 8.000 – R$ 11.000");
    expect(badge?.textContent).toContain("PJ");
    expect(badge?.textContent).toContain("Est. Gemini");
    expect(
      screen.getByText("Estimativa baseada no escopo de RAG, LLMs e senioridade Pleno.")
    ).toBeInTheDocument();
  });

  it("faz fallback retrocompatível para job.salary quando salary_info está ausente", () => {
    const { container, rerender } = render(
      <SalaryBadge salaryInfo={null} fallbackSalary="R$ 6.500 CLT" variant="compact" />
    );
    const badge = document.querySelector('[data-salary-badge="compact"]');
    expect(badge).not.toBeNull();
    expect(badge).toHaveAttribute("data-salary-source", "reported");
    expect(badge).toHaveAttribute("data-salary-estimate", "false");
    expect(badge?.className).not.toContain("border-dashed");
    expect(norm(badge?.querySelector("[data-salary-value]")?.textContent)).toBe("R$ 6.500 CLT");
    expect(badge?.querySelector("[data-salary-spoken]")?.textContent).toBe(
      "Informado na vaga: R$ 6.500 CLT."
    );

    rerender(<SalaryBadge salaryInfo={undefined} fallbackSalary="   " variant="compact" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("compact anuncia origem, faixa e regime para leitor de tela, sem a explicação longa", () => {
    const { rerender } = render(
      <SalaryBadge salaryInfo={localRadarSalaryInfo} variant="compact" />
    );
    const spoken = document.querySelector("[data-salary-spoken]");
    expect(spoken).not.toBeNull();
    expect(spoken?.className).toContain("sr-only");
    // A explicação entraria no nome acessível de cada linha/card; fica só na ficha (detailed).
    expect(spoken?.textContent).toBe("Estimativa local: cerca de R$ 4.500 – R$ 6.500, CLT.");
    // Partes visuais ficam fora da árvore de acessibilidade para não ler em dobro
    expect(document.querySelector("[data-salary-value]")).toHaveAttribute("aria-hidden", "true");
    // Origem por extenso não ocupa espaço no compacto (ícone + tracejado + ~ sinalizam estimativa)
    expect(screen.queryByText(/Est\. local/)).toBeNull();
    expect(
      document.querySelector('[data-salary-badge="compact"]')?.getAttribute("title")
    ).toContain("Estimativa local");
    expect(
      document.querySelector('[data-salary-badge="compact"]')?.querySelector("button, a, [tabindex]")
    ).toBeNull();

    rerender(<SalaryBadge salaryInfo={reportedSalaryInfo} variant="compact" />);
    expect(document.querySelector("[data-salary-spoken]")?.textContent).toBe(
      "Informado na vaga: R$ 7.000 – R$ 9.000, CLT."
    );
  });

  it("compact nunca trunca o valor: quebra linha entre valores, mantendo símbolo e número juntos", () => {
    const converted = {
      ...reportedSalaryInfo,
      min: 11600,
      max: 11600,
      display: "R$ 72,50/h (~R$ 11.600/mês)",
      regime: "pj" as const,
      regime_label: "PJ",
      explanation: "Valor por hora informado na vaga, convertido para base mensal (160h/mês).",
    };
    render(<SalaryBadge salaryInfo={converted} variant="compact" />);
    const badge = document.querySelector('[data-salary-badge="compact"]');
    expect(badge?.className).toContain("max-w-full");
    expect(badge?.className).toContain("min-w-0");
    const value = badge?.querySelector("[data-salary-value]");
    expect(value?.className).not.toContain("truncate");
    expect(value?.className).toContain("break-words");
    expect(value?.textContent).toBe("R$ 72,50/h (~R$ 11.600/mês)");
    expect(badge?.textContent).not.toMatch(/^~/);
    expect(badge?.querySelector("[data-salary-spoken]")?.textContent).toBe(
      "Informado na vaga: R$ 72,50/h (~R$ 11.600/mês), PJ."
    );
  });

  it("integra SalaryBadge em JobDetail, JobRow e KanbanBoard", () => {
    const { rerender } = render(
      <JobRow
        job={{ ...job, salary: "", salary_info: localBenchmarkSalaryInfo }}
        selected={false}
        onSelect={vi.fn()}
      />
    );
    expect(screen.getByText("~R$ 4.000 – R$ 6.000")).toBeInTheDocument();
    expect(screen.getByText(/^Estimativa local: cerca de/)).toBeInTheDocument();

    rerender(
      <JobDetail
        job={{ ...job, salary: "", salary_info: localRadarSalaryInfo }}
        analyzing={false}
        feedback={null}
        open
        onChangeStatus={vi.fn()}
        onSaveNotes={vi.fn()}
        onAnalyze={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText("~R$ 4.500 – R$ 6.500")).toBeInTheDocument();
    expect(
      screen.getByText("Estimativa local baseada em 5 vagas similares no seu radar.")
    ).toBeInTheDocument();

    rerender(
      <KanbanBoard
        jobs={[{ ...job, salary: "", salary_info: geminiSalaryInfo }]}
        isTabletOrUp
        onSelectJob={vi.fn()}
        onMoveStatus={vi.fn()}
        onReorderKanban={vi.fn()}
      />
    );
    expect(screen.getByText("~R$ 8.000 – R$ 11.000")).toBeInTheDocument();
    expect(screen.getByText(/^Estimativa Gemini: cerca de/)).toBeInTheDocument();
  });
});
