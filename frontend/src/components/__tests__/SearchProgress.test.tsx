import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { SearchRun } from "../../types";
import { SearchProgress } from "../SearchProgress";

const run: SearchRun = {
  id: 3, started_at: "2026-11-22T10:00:00Z", finished_at: "2026-11-22T10:02:00Z",
  sources: ["linkedin", "gupy"], status: "completed", total_fetched: 63, filtered_out: 41,
  new_jobs: 9, updated_jobs: 2, ai_analyzed: 4, errors: [],
};

describe("busca em andamento", () => {
  it("mostra a capivara buscando e as fontes escolhidas", () => {
    render(<SearchProgress running sources={["linkedin", "gupy"]} lastRun={null} onBack={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "A capivara saiu para buscar vagas" })).toBeInTheDocument();
    expect(screen.getByText("LinkedIn")).toBeInTheDocument();
    expect(screen.getByText("Gupy")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Capivara correndo/ })).toBeInTheDocument();
  });

  it("ao terminar mostra o resumo da última busca", () => {
    render(<SearchProgress running={false} sources={[]} lastRun={run} onBack={vi.fn()} />);
    expect(screen.getByText(/9 novas para você/)).toBeInTheDocument();
    expect(screen.getByText(/63 vagas lidas/)).toBeInTheDocument();
  });

  it("volta às vagas", () => {
    const onBack = vi.fn();
    render(<SearchProgress running sources={[]} lastRun={null} onBack={onBack} />);
    fireEvent.click(screen.getByRole("button", { name: /Voltar às vagas/ }));
    expect(onBack).toHaveBeenCalled();
  });
});

describe("busca sem histórico", () => {
  it("não mostra quadro vazio quando não há busca rodando nem anterior", () => {
    const { container } = render(<SearchProgress running={false} sources={[]} lastRun={null} onBack={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
