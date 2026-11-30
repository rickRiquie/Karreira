import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api";
import type { Job } from "../../types";
import { useKarreira } from "../../useKarreira";
import { CommandPalette } from "../CommandPalette";
import { JobsScreen } from "../JobsScreen";
import { job, multiSettings, profile, providersWith, tracks } from "./fixtures";

const jobA: Job = { ...job, id: 1, title: "Vaga A" };
const jobB: Job = { ...job, id: 2, title: "Vaga B" };
const stats = {
  total: 2, high_match: 0, gemini_analyzed: 0, heuristic_only: 2,
  by_status: { nova: 2, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 },
};
let db: Job[];

/** Simula a largura: só responde às media queries de min-width. */
function setWidth(width: number) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: width >= Number(/min-width:\s*(\d+)/.exec(query)?.[1] ?? Infinity),
    media: query, addEventListener: () => undefined, removeEventListener: () => undefined,
    addListener: () => undefined, removeListener: () => undefined,
  }));
}

function App() {
  const k = useKarreira();
  return (
    <>
      <input aria-label="Busca" />
      <JobsScreen k={k} profile={profile} tracks={tracks} />
      <CommandPalette
        open={k.cmdOpen}
        onClose={() => k.setCmdOpen(false)}
        jobs={k.jobs}
        query=""
        viewMode={k.viewMode}
        onApplyQuery={vi.fn()}
        onSelectJob={vi.fn()}
        onNavigate={vi.fn()}
        onChangeViewMode={vi.fn()}
        onToggleTheme={vi.fn()}
        onOpenManual={vi.fn()}
        onStartSearch={vi.fn()}
      />
    </>
  );
}

beforeEach(() => {
  localStorage.clear();
  db = [jobA, jobB];
  vi.spyOn(api, "health").mockResolvedValue({ ok: true, gemini_configured: false, gemini_model: "m" });
  vi.spyOn(api, "listRuns").mockResolvedValue({ runs: [] });
  vi.spyOn(api, "getProfile").mockResolvedValue({ profile });
  vi.spyOn(api, "getSettings").mockResolvedValue({ settings: multiSettings });
  vi.spyOn(api, "listTracks").mockResolvedValue({ tracks });
  vi.spyOn(api, "getAiProviders").mockResolvedValue(providersWith({}));
  vi.spyOn(api, "searchStatus").mockResolvedValue({
    search: { running: false, started_at: "", last_result: null, last_error: "" }, last_run: null, stats,
  });
  vi.spyOn(api, "listJobs").mockImplementation(async () => ({ jobs: db, stats }));
  vi.spyOn(api, "getJob").mockImplementation(async (id) => ({ job: db.find((j) => j.id === id)! }));
  vi.spyOn(api, "getKit").mockResolvedValue({ kit: null });
  vi.spyOn(api, "patchJob").mockImplementation(async (id, payload) => {
    db = db.map((j) => (j.id === id ? { ...j, ...payload } : j));
    return { job: db.find((j) => j.id === id)!, stats };
  });
});
afterEach(async () => {
  // Desmonta antes de restaurar os mocks: a ficha salva o rascunho ao desmontar
  cleanup();
  await act(async () => undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const row = (id: number) => document.querySelector(`[data-job-card="${id}"] button`) as HTMLButtonElement;
const detail = () => screen.queryByRole("region", { name: "Detalhe da vaga" });
const esc = async (el: Element = document.activeElement ?? document.body) => {
  await act(async () => {
    fireEvent.keyDown(el, { key: "Escape" });
  });
};
async function openB() {
  render(<App />);
  await waitFor(() => expect(row(2)).not.toBeNull());
  await act(async () => undefined); // deixa os efeitos da carga inicial assentarem antes do clique
  await act(async () => {
    row(2).focus();
    fireEvent.click(row(2));
  });
  await waitFor(() => expect(within(detail()!).getByRole("heading", { name: "Vaga B" })).toBeInTheDocument());
}

describe("Esc na ficha · desktop (1440 px)", () => {
  beforeEach(() => setWidth(1440));

  it("fecha, devolve o foco à vaga de origem e não reabre sozinha", async () => {
    await openB();
    within(detail()!).getByRole("button", { name: "Preparar candidatura" }).focus();
    await esc();
    expect(detail()).toBeNull();
    expect(row(2)).toHaveFocus();
    expect(screen.getByText(/Selecione uma vaga à esquerda/)).toBeInTheDocument();
    expect(document.querySelector('[data-selected="true"]')).toBeNull();
    // Recarregar a lista (filtro) mantém a ficha fechada
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Alto match/ }));
    });
    await waitFor(() => expect(vi.mocked(api.listJobs).mock.calls.length).toBeGreaterThan(1));
    expect(detail()).toBeNull();
    // Escolher de novo reabre
    await act(async () => {
      fireEvent.click(row(2));
    });
    expect(detail()).not.toBeNull();
  });

  it("as setas continuam a partir da vaga fechada", async () => {
    await openB();
    await esc();
    await act(async () => {
      fireEvent.keyDown(row(2), { key: "ArrowUp" });
    });
    expect(within(detail()!).getByRole("heading", { name: "Vaga A" })).toBeInTheDocument();
  });

  it("resposta atrasada da vaga não reabre a ficha", async () => {
    let resolve!: (v: { job: Job }) => void;
    vi.mocked(api.getJob).mockReturnValue(new Promise((r) => (resolve = r)));
    await openB();
    await esc();
    await act(async () => resolve({ job: jobB }));
    expect(detail()).toBeNull();
  });

  it("pacote de candidatura aberto: o 1º Esc fecha só o pacote, o 2º fecha a ficha", async () => {
    await openB();
    const btn = within(detail()!).getByRole("button", { name: "Preparar candidatura" });
    btn.focus();
    await act(async () => {
      fireEvent.click(btn);
    });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await esc(document.body);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(detail()).not.toBeNull();
    await esc();
    expect(detail()).toBeNull();
  });

  it("paleta de comandos aberta: o Esc fecha só a paleta", async () => {
    await openB();
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    });
    await esc(screen.getByRole("combobox", { expanded: true }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(detail()).not.toBeNull();
  });

  it("modal de limpeza aberto: o Esc fecha só o modal", async () => {
    await openB();
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: /Limpar fora do perfil/ })[0]);
    });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await esc(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(detail()).not.toBeNull();
  });

  it("confirmação de exclusão aberta: o Esc cancela só a confirmação", async () => {
    await openB();
    fireEvent.click(screen.getByRole("button", { name: "Excluir vaga" }));
    await esc(screen.getByRole("button", { name: "Confirmar exclusão" }));
    expect(screen.queryByRole("button", { name: "Confirmar exclusão" })).toBeNull();
    expect(detail()).not.toBeNull();
  });

  it("Esc em picklist aberto, busca ou anotações não fecha a ficha nem apaga o texto", async () => {
    await openB();
    const sortBtn = screen.getByRole("button", { name: "Ordenar vagas" });
    fireEvent.click(sortBtn);
    expect(sortBtn).toHaveAttribute("aria-expanded", "true");
    await esc(screen.getByRole("listbox", { name: "Ordenar vagas" }));
    expect(sortBtn).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(sortBtn);
    expect(detail()).not.toBeNull();

    const busca = screen.getByRole("textbox", { name: "Busca" }) as HTMLInputElement;
    fireEvent.change(busca, { target: { value: "python" } });
    await esc(busca);
    expect(busca.value).toBe("python");

    const notas = screen.getByRole("textbox", { name: /anotações/i }) as HTMLTextAreaElement;
    fireEvent.change(notas, { target: { value: "ligar amanhã" } });
    await esc(notas);
    expect(notas.value).toBe("ligar amanhã");
    expect(detail()).not.toBeNull();
  });

  it("anotação pendente é salva antes de fechar e continua lá ao reabrir", async () => {
    await openB();
    fireEvent.change(screen.getByRole("textbox", { name: /anotações/i }), { target: { value: "novo texto" } });
    await esc(document.body);
    await waitFor(() => expect(detail()).toBeNull());
    expect(api.patchJob).toHaveBeenCalledWith(2, { notes: "novo texto" });
    await act(async () => {
      fireEvent.click(row(2));
    });
    expect(screen.getByRole("textbox", { name: /anotações/i })).toHaveValue("novo texto");
  });

  it("se salvar a anotação falhar, a ficha fica aberta com o texto", async () => {
    vi.mocked(api.patchJob).mockRejectedValue(new Error("sem conexão"));
    await openB();
    const notas = screen.getByRole("textbox", { name: /anotações/i });
    fireEvent.change(notas, { target: { value: "não perder" } });
    await esc(document.body);
    expect(api.patchJob).toHaveBeenCalled();
    expect(detail()).not.toBeNull();
    expect(notas).toHaveValue("não perder");
  });
});

describe("Ficha reaberta com salvamento em andamento", () => {
  it("adota a anotação que chega do servidor em vez de regravar a antiga", async () => {
    const { JobDetail } = await import("../JobDetail");
    vi.useFakeTimers();
    const onSaveNotes = vi.fn();
    const base = {
      analyzing: false, feedback: null, onChangeStatus: vi.fn(), onSaveNotes, onAnalyze: vi.fn(),
      onDelete: vi.fn(), onClose: vi.fn(), open: true,
    };
    const { rerender } = render(<JobDetail {...base} job={{ ...jobB, notes: "" }} />);
    rerender(<JobDetail {...base} job={{ ...jobB, notes: "salva" }} />);
    act(() => void vi.advanceTimersByTime(2000));
    vi.useRealTimers();
    expect(screen.getByRole("textbox", { name: /anotações/i })).toHaveValue("salva");
    expect(onSaveNotes).not.toHaveBeenCalled();
  });
});

describe("Esc na ficha · celular (390 px)", () => {
  it("continua fechando a gaveta e devolvendo o foco à vaga, sem mexer na seleção", async () => {
    setWidth(390);
    await openBMobile();
    await esc(document.body);
    expect(screen.queryByRole("dialog", { name: "Detalhe da vaga" })).toBeNull();
    expect(row(2)).toHaveFocus();
    expect(document.querySelector('[data-selected="true"]')).toHaveAttribute("data-job-card", "2");
  });

  async function openBMobile() {
    render(<App />);
    await waitFor(() => expect(row(2)).not.toBeNull());
  await act(async () => undefined); // deixa os efeitos da carga inicial assentarem antes do clique
    await act(async () => {
      row(2).focus();
      fireEvent.click(row(2));
    });
    expect(await screen.findByRole("dialog", { name: "Detalhe da vaga" })).toBeInTheDocument();
  }
});
