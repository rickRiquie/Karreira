import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Job } from "../../types";
import { JobBentoCard } from "../JobBentoCard";

const base: Job = {
  id: 1, fingerprint: "f", source: "manual", title: "Desenvolvedor Node.js Jr", company: "Atlas",
  url: "", location: "", modality: "remoto", seniority: "junior", salary: "", description: "",
  tags: [], match_score: 82, analysis_source: "heuristic", ai_summary: "", ai_strengths: [],
  ai_gaps: [], ai_cv_tips: [], ai_pitch: "", status: "nova", notes: "", published_at: "",
  created_at: "2026-11-22T10:00:00Z", updated_at: "2026-11-22T10:00:00Z", track: "backend-node",
};

function renderCard(job: Partial<Job> = {}) {
  render(<JobBentoCard job={{ ...base, ...job }} index={0} selected={false} onSelect={vi.fn()} onToggleSave={vi.fn()} />);
}

describe("card de vaga", () => {
  it("mostra a nota com rótulo acessível em linguagem simples", () => {
    renderCard();
    expect(screen.getByRole("img", { name: "Nota 82 de 100" })).toBeInTheDocument();
  });

  it("não mostra etiqueta de salário vazia nem texto técnico", () => {
    renderCard({ salary: "" });
    expect(screen.queryByText(/R\$/)).toBeNull();
    expect(screen.queryByText(/inspetor|Gemini IA/)).toBeNull();
    expect(screen.getByText("Abra a vaga para ver se combina com você.")).toBeInTheDocument();
  });

  it("marca vaga nova", () => {
    renderCard({ status: "nova" });
    expect(screen.getByText(/nova/i)).toBeInTheDocument();
  });
});
