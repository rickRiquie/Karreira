import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Job } from "../../types";
import { JobInspector } from "../JobInspector";

const job: Job = {
  id: 7, fingerprint: "f", source: "manual", title: "Engenheira de IA", company: "Kairo IA",
  url: "https://ex.com/7", location: "Remoto (Brasil)", modality: "remoto", seniority: "pleno",
  salary: "", description: "LLMs e RAG", tags: [], match_score: 86, analysis_source: "gemini",
  ai_summary: "Combina", ai_strengths: ["Python"], ai_gaps: [], ai_cv_tips: [], ai_pitch: "Olá, recrutador!",
  status: "nova", notes: "", published_at: "", created_at: "2026-11-22T10:00:00Z",
  updated_at: "2026-11-22T10:00:00Z", track: "ia-aplicada",
};

function renderInspector(extra: Partial<Parameters<typeof JobInspector>[0]> = {}) {
  const props = {
    job, mode: "docked" as const, open: false, onClose: vi.fn(), hasPrev: false, hasNext: false,
    onPrev: vi.fn(), onNext: vi.fn(), onChangeStatus: vi.fn().mockResolvedValue(undefined),
    onSaveNotes: vi.fn().mockResolvedValue(undefined), onAnalyzeAi: vi.fn().mockResolvedValue(undefined),
    onDelete: vi.fn().mockResolvedValue(undefined), analyzing: false, feedback: null, ...extra,
  };
  render(<JobInspector {...props} />);
  return props;
}

describe("detalhe da vaga", () => {
  it("muda a etapa com um clique", () => {
    const props = renderInspector();
    fireEvent.click(within(screen.getByRole("group", { name: "Etapa da candidatura" })).getByRole("button", { name: /Aplicada/ }));
    expect(props.onChangeStatus).toHaveBeenCalledWith(7, "aplicada");
  });

  it("usa linguagem simples e esconde seção vazia", () => {
    renderInspector();
    expect(screen.getByText("Você já tem")).toBeInTheDocument();
    expect(screen.queryByText("Vale estudar")).toBeNull();
    expect(screen.getByText("Combina muito com você")).toBeInTheDocument();
    expect(screen.queryByText(/Match Excelente|Pontos de atenção/)).toBeNull();
  });

  it("copia a mensagem pronta", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderInspector();
    fireEvent.click(screen.getByRole("tab", { name: /Mensagem/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Copiar/ }));
    expect(writeText).toHaveBeenCalledWith("Olá, recrutador!");
  });

  it("no modo gaveta (celular) fecha pelo botão Fechar", () => {
    const props = renderInspector({ mode: "drawer", open: true });
    fireEvent.click(screen.getAllByRole("button", { name: "Fechar" })[0]);
    expect(props.onClose).toHaveBeenCalled();
  });
});
