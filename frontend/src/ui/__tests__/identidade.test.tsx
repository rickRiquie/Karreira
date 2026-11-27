import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Job, SearchRun } from "../../types";
import { CapyGuide, pickCapyMood } from "../CapyGuide";
import { JobDetail } from "../JobDetail";
import { JobRow, JobsScreen } from "../JobsScreen";
import { Stamp } from "../Stamp";
import { job, makeKarreiraState, profile, tracks } from "./fixtures";

const NOW = new Date("2026-11-23T12:00:00Z").getTime();

function run(finishedAt: string): SearchRun {
  return {
    id: 1,
    started_at: finishedAt,
    finished_at: finishedAt,
    sources: ["linkedin"],
    status: "ok",
    total_fetched: 10,
    filtered_out: 2,
    new_jobs: 0,
    updated_jobs: 0,
    ai_analyzed: 0,
    errors: [],
  };
}

describe("capivara guia: escolha do estado", () => {
  const base = { searchRunning: false, jobs: [] as Job[], newCount: 0, runs: [run("2026-11-23T08:00:00Z")], now: NOW };

  it("buscando vence qualquer outro estado", () => {
    expect(pickCapyMood({ ...base, searchRunning: true, newCount: 3, jobs: [job] }).mood).toBe("running");
  });

  it("comemora quando há vaga nova com nota 85+", () => {
    const r = pickCapyMood({ ...base, newCount: 1, jobs: [{ ...job, match_score: 92 }] });
    expect(r.mood).toBe("celebrating");
    expect(r.job?.id).toBe(job.id);
  });

  it("avisa quando há vagas novas sem nota alta", () => {
    expect(pickCapyMood({ ...base, newCount: 3, jobs: [{ ...job, match_score: 60 }] }).mood).toBe("announcing");
  });

  it("cochila sem novidades e sem busca há 2 dias", () => {
    expect(pickCapyMood({ ...base, runs: [run("2026-11-20T08:00:00Z")] }).mood).toBe("sleeping");
    expect(pickCapyMood({ ...base, runs: [] }).mood).toBe("sleeping");
  });

  it("fica parada quando está tudo em dia", () => {
    expect(pickCapyMood(base).mood).toBe("idle");
  });

  it("assume postura calma em estados vazio e de erro", () => {
    expect(pickCapyMood({ ...base, totalJobs: 0 }).mood).toBe("empty");
    expect(pickCapyMood({ ...base, hasError: true }).mood).toBe("error");
  });
});

describe("capivara guia: tela", () => {
  it("cochilando: clicar acorda e busca vagas", () => {
    const k = makeKarreiraState({
      jobs: [{ ...job, status: "aplicada", match_score: 60 }],
      stats: { total: 1, high_match: 0, gemini_analyzed: 0, heuristic_only: 1, by_status: { nova: 0, salva: 0, aplicada: 1, entrevista: 0, ignorada: 0 } },
      runs: [],
    });
    render(<CapyGuide k={k} />);
    expect(screen.getByRole("img", { name: /cochilando/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /buscar vagas/i }));
    expect(k.handleStartSearch).toHaveBeenCalled();
  });

  it("comemorando: abre a vaga de nota alta e permite ocultar o aviso voltando para idle", () => {
    const k = makeKarreiraState({ jobs: [{ ...job, match_score: 92 }] });
    render(<CapyGuide k={k} />);
    const guide = screen.getByLabelText("Capivara guia");
    expect(guide).toHaveAttribute("data-mood", "celebrating");
    expect(screen.getByRole("img", { name: /comemorando/i })).toBeInTheDocument();
    expect(screen.getByText(/92/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /ver a vaga/i }));
    expect(k.handleSelectJob).toHaveBeenCalledWith(job.id);

    fireEvent.click(screen.getByRole("button", { name: "Ocultar aviso" }));
    expect(guide).toHaveAttribute("data-mood", "idle");
    expect(screen.getByText("Tudo em dia")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ocultar aviso" })).toBeNull();
  });

  it("avisando: mostra a contagem e filtra as novas", () => {
    const k = makeKarreiraState({
      jobs: [{ ...job, match_score: 60 }],
      stats: { total: 3, high_match: 0, gemini_analyzed: 0, heuristic_only: 3, by_status: { nova: 3, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 } },
    });
    render(<CapyGuide k={k} />);
    expect(screen.getByText("3 vagas novas!")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /ver as novas/i }));
    expect(k.setActiveStatus).toHaveBeenCalledWith("nova");
  });

  it("aparece no topo da lista de vagas", () => {
    render(<JobsScreen k={makeKarreiraState({ searchRunning: true })} profile={profile} tracks={tracks} />);
    expect(screen.getByRole("img", { name: /correndo/i })).toBeInTheDocument();
  });

  it("não duplica CapyGuide no estado vazio puro sem busca rodando nem erro", () => {
    const kEmpty = makeKarreiraState({
      jobs: [],
      stats: {
        total: 0,
        high_match: 0,
        gemini_analyzed: 0,
        heuristic_only: 0,
        by_status: { nova: 0, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 },
      },
      searchRunning: false,
      lastSearchError: "",
      runs: [],
    });
    render(<JobsScreen k={kEmpty} profile={profile} tracks={tracks} />);
    expect(screen.queryByLabelText("Capivara guia")).toBeNull();
    expect(screen.getByLabelText("Nenhuma vaga")).toBeInTheDocument();
    expect(screen.getAllByRole("img", { name: /capivara/i })).toHaveLength(1);
  });

  it("estado de erro orienta abrir o Radar", () => {
    const k = makeKarreiraState({ lastSearchError: "Timeout no LinkedIn" });
    render(<CapyGuide k={k} />);
    expect(screen.getByText("Houve um contratempo na coleta")).toBeInTheDocument();
    expect(screen.getByText("Timeout no LinkedIn")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Abrir Radar" }));
    expect(k.setActiveTab).toHaveBeenCalledWith("runs");
  });
});

describe("carimbos", () => {
  it("não carimba vaga nova e traduz os status", () => {
    const { container, rerender } = render(<Stamp status="nova" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<Stamp status="ignorada" />);
    expect(screen.getByText("Ignorada")).toBeInTheDocument();
    rerender(<Stamp status="aplicada" date="2026-11-22T10:00:00Z" />);
    expect(screen.getByText("Aplicada")).toBeInTheDocument();
    expect(screen.getByText("22 nov 2026")).toBeInTheDocument();
  });

  it("card da lista mostra o carimbo pequeno do andamento inclusive para Nova", () => {
    const { rerender } = render(
      <JobRow job={{ ...job, status: "nova" }} selected={false} index={0} onSelect={vi.fn()} />
    );
    const novaStamp = screen.getByLabelText("Carimbo: Nova");
    expect(novaStamp).toHaveClass("k-stamp", "k-stamp-sm");
    expect(novaStamp).toHaveAttribute("data-status", "nova");
    expect(within(novaStamp).getByText("Nova")).toBeInTheDocument();

    rerender(<JobRow job={{ ...job, status: "entrevista" }} selected={false} index={0} onSelect={vi.fn()} />);
    expect(screen.getByText("Entrevista")).toBeInTheDocument();
  });
});

describe("trilha da candidatura", () => {
  function renderDetail(status: Job["status"]) {
    const onChangeStatus = vi.fn();
    render(
      <JobDetail
        job={{ ...job, status }}
        analyzing={false}
        feedback={null}
        open
        onChangeStatus={onChangeStatus}
        onSaveNotes={vi.fn()}
        onAnalyze={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />
    );
    return onChangeStatus;
  }

  it("marca a etapa atual com a capivara e carimba a ficha", () => {
    renderDetail("aplicada");
    const trail = screen.getByRole("list", { name: "Etapa da candidatura" });
    const current = within(trail).getByRole("button", { name: /Aplicada/ });
    expect(current).toHaveAttribute("aria-current", "step");
    expect(within(current).getByRole("img", { name: /capivara/i })).toBeInTheDocument();
    expect(screen.getByLabelText("Carimbo: Aplicada")).toBeInTheDocument();
  });

  it("pegadas: trechos percorridos ficam marcados", () => {
    renderDetail("aplicada");
    const walked = document.querySelectorAll('[data-trail-segment="done"]');
    const pending = document.querySelectorAll('[data-trail-segment="todo"]');
    expect(walked).toHaveLength(2);
    expect(pending).toHaveLength(1);
  });

  it("continua sendo botão para mudar a etapa", () => {
    const onChange = renderDetail("nova");
    fireEvent.click(within(screen.getByRole("list", { name: "Etapa da candidatura" })).getByRole("button", { name: /Entrevista/ }));
    expect(onChange).toHaveBeenCalledWith(job.id, "entrevista");
  });
});

describe("seleção de card no funil", () => {
  it("cards do Kanban abrem o detalhe da vaga ao clicar", () => {
    const k = makeKarreiraState({ viewMode: "kanban", detailOpen: false });
    render(<JobsScreen k={k} profile={profile} tracks={tracks} />);
    const card = document.querySelector(`[data-job-card="${job.id}"] button`);
    expect(card).not.toBeNull();
    fireEvent.click(card!);
    expect(k.handleSelectJob).toHaveBeenCalledWith(job.id);
  });
});
