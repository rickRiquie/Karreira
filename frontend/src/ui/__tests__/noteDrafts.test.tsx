import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, apiFetch, NETWORK_ERROR } from "../../api";
import { NoteDrafts } from "../../noteDrafts";
import type { Job } from "../../types";
import { useKarreira } from "../../useKarreira";
import { JobsScreen } from "../JobsScreen";
import { Toasts } from "../Toasts";
import { job, multiSettings, profile, providersWith, tracks } from "./fixtures";

const stats = {
  total: 2, high_match: 0, gemini_analyzed: 0, heuristic_only: 2,
  by_status: { nova: 2, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 },
};
let db: Job[];
/** Intercepta o PATCH de anotação: falhar, atrasar ou nada (grava direto). */
let onPatch: (id: number, notes: string) => Promise<void> | void;
let sent: Array<[number, string]>;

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
      <button type="button" onClick={() => k.setActiveTab("settings")}>ir Ajustes</button>
      <button type="button" onClick={() => k.setActiveTab("jobs")}>ir Vagas</button>
      {k.activeTab === "jobs" && <JobsScreen k={k} profile={profile} tracks={tracks} />}
      <Toasts toasts={k.toasts} />
    </>
  );
}

beforeEach(() => {
  localStorage.clear();
  setWidth(1440);
  db = [{ ...job, id: 1, title: "Vaga A" }, { ...job, id: 2, title: "Vaga B" }];
  onPatch = () => undefined;
  sent = [];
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
  vi.spyOn(api, "addManualJob");
  vi.spyOn(api, "patchJob").mockImplementation(async (id, payload) => {
    if (payload.notes !== undefined) {
      sent.push([id, payload.notes]);
      await onPatch(id, payload.notes);
    }
    const found = db.find((j) => j.id === id);
    if (!found) throw new Error("Vaga não encontrada");
    db = db.map((j) => (j.id === id ? { ...j, ...payload } : j));
    return { job: db.find((j) => j.id === id)!, stats };
  });
});
afterEach(async () => {
  cleanup();
  await act(async () => undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const row = (id: number) => document.querySelector(`[data-job-card="${id}"] button`) as HTMLButtonElement;
/** No celular o painel fixo oculto também está no DOM: a gaveta tem prioridade. */
const ficha = () => screen.queryByRole("dialog", { name: "Detalhe da vaga" }) ?? document.body;
const notas = () => within(ficha()).getByLabelText("Suas anotações") as HTMLTextAreaElement;
const open = async (id: number) => {
  await act(async () => {
    row(id).focus();
    fireEvent.click(row(id));
  });
  await settle();
};
const click = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getAllByRole("button", { name })[0]);
  });
  await settle();
};
const write = (text: string) => fireEvent.change(notas(), { target: { value: text } });
async function boot(id = 1) {
  render(<App />);
  await waitFor(() => expect(row(1)).not.toBeNull());
  await settle();
  await open(id);
}
const fail500 = () => {
  onPatch = async () => {
    throw new Error("Erro interno");
  };
};
const saved = (id: number) => db.find((j) => j.id === id)!.notes;

async function expectRecovered(id: number, text: string) {
  expect(notas()).toHaveValue(text);
  expect(within(ficha()).getByText("Anotação não salva")).toBeInTheDocument();
  onPatch = () => undefined;
  await act(async () => {
    fireEvent.click(within(ficha()).getByRole("button", { name: "Tentar de novo" }));
  });
  await settle();
  expect(saved(id)).toBe(text);
  expect(notas()).toHaveValue(text);
  expect(screen.queryByText("Anotação não salva")).toBeNull();
}

describe("A1 · salvamento falha e a pessoa sai da ficha", () => {
  it("(a) trocar de vaga e voltar mantém o texto e permite tentar de novo", async () => {
    fail500();
    await boot();
    write("não perder");
    await open(2);
    expect(notas()).toHaveValue("");
    await open(1);
    await expectRecovered(1, "não perder");
  });

  it("(b) ir ao Kanban e voltar", async () => {
    fail500();
    await boot();
    write("não perder");
    await click("Kanban");
    await click("Lista");
    await open(1);
    await expectRecovered(1, "não perder");
  });

  it("(c) ir a Ajustes e voltar", async () => {
    fail500();
    await boot();
    write("não perder");
    await click("ir Ajustes");
    await click("ir Vagas");
    await open(1);
    await expectRecovered(1, "não perder");
  });

  it("(d) celular: Esc na anotação não fecha a gaveta; fechar e reabrir mantém o texto", async () => {
    setWidth(390);
    fail500();
    await boot();
    write("não perder");
    await act(async () => {
      fireEvent.keyDown(notas(), { key: "Escape" });
    });
    expect(screen.getByRole("dialog", { name: "Detalhe da vaga" })).toBeInTheDocument();
    expect(notas()).toHaveValue("não perder");
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "Escape" });
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    await settle();
    await open(1);
    await expectRecovered(1, "não perder");
  });

  it("duas vagas com rascunho ao mesmo tempo não se misturam", async () => {
    fail500();
    await boot();
    write("nota A");
    await open(2);
    write("nota B");
    await open(1);
    expect(notas()).toHaveValue("nota A");
    await open(2);
    await expectRecovered(2, "nota B");
    expect(saved(1)).toBe("");
    await open(1);
    await expectRecovered(1, "nota A");
    expect(saved(2)).toBe("nota B");
  });

  it("beforeunload avisa só enquanto há rascunho", async () => {
    const leave = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    fail500();
    await boot();
    expect(leave()).toBe(false);
    write("pendente");
    await open(2);
    expect(leave()).toBe(true);
    await open(1);
    await expectRecovered(1, "pendente");
    expect(leave()).toBe(false);
  });

  it("não usa localStorage nem sessionStorage para o texto", async () => {
    fail500();
    await boot();
    write("segredo-xyz");
    await open(2);
    expect(JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })).not.toContain("segredo-xyz");
  });
});

describe("A2 · salvamento atrasado", () => {
  it("voltar antes da resposta mostra o texto em andamento; o novo é salvo depois, em ordem", async () => {
    const release: Array<() => void> = [];
    onPatch = () => new Promise<void>((r) => release.push(r));
    await boot();
    write("ANTIGO");
    await open(2);
    await open(1);
    expect(notas()).toHaveValue("ANTIGO");
    write(notas().value + " NOVO");
    fireEvent.blur(notas());
    await settle();
    expect(sent).toEqual([[1, "ANTIGO"]]); // um por vez
    await act(async () => release[0]());
    await settle();
    expect(notas()).toHaveValue("ANTIGO NOVO"); // resposta antiga não limpa o rascunho novo
    expect(sent).toEqual([[1, "ANTIGO"], [1, "ANTIGO NOVO"]]);
    await act(async () => release[1]());
    await settle();
    expect(saved(1)).toBe("ANTIGO NOVO");
    expect(notas()).toHaveValue("ANTIGO NOVO");
  });

  it("getJob respondido com a anotação antiga não apaga a que acabou de ser salva", async () => {
    await boot();
    let late!: (v: { job: Job }) => void;
    vi.mocked(api.getJob).mockReturnValueOnce(new Promise((r) => (late = r)));
    const old = db[0];
    await open(1);
    write("recém-salva");
    fireEvent.blur(notas());
    await settle();
    expect(saved(1)).toBe("recém-salva");
    await act(async () => late({ job: old }));
    expect(notas()).toHaveValue("recém-salva");
  });

  it("lista atrasada, pedida antes de salvar, é ignorada", async () => {
    await boot();
    let late!: (v: { jobs: Job[]; stats: typeof stats }) => void;
    vi.mocked(api.listJobs).mockReturnValueOnce(new Promise((r) => (late = r)));
    const old = db;
    await click(/Alto match/);
    write("recém-salva");
    fireEvent.blur(notas());
    await settle();
    await act(async () => late({ jobs: old, stats }));
    expect(notas()).toHaveValue("recém-salva");
  });
});

describe("Exclusão da vaga", () => {
  it("descarta o rascunho dela, sem novo PATCH, sem recriar e sem aviso ao sair", async () => {
    fail500();
    vi.spyOn(api, "deleteJob").mockImplementation(async (id) => {
      db = db.filter((j) => j.id !== id);
      return { deleted: true, stats };
    });
    await boot();
    write("some junto");
    fireEvent.blur(notas());
    await settle();
    await click(/Excluir vaga/);
    const before = sent.length;
    await click("Confirmar exclusão");
    await act(async () => void (await new Promise((r) => setTimeout(r, 800))));
    expect(sent.length).toBe(before);
    expect(api.addManualJob).not.toHaveBeenCalled();
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });

  it("PATCH em andamento que volta 404 depois da exclusão não avisa nada", async () => {
    let reject!: (e: Error) => void;
    onPatch = () => new Promise<void>((_, r) => (reject = r));
    vi.spyOn(api, "deleteJob").mockImplementation(async (id) => {
      db = db.filter((j) => j.id !== id);
      return { deleted: true, stats };
    });
    await boot();
    write("x");
    fireEvent.blur(notas());
    await click(/Excluir vaga/);
    await click("Confirmar exclusão");
    await act(async () => reject(new Error("Vaga não encontrada")));
    await settle();
    expect(screen.queryByText(/Anotação não salva/)).toBeNull();
  });

  it("se a exclusão falhar, o rascunho continua e é salvo", async () => {
    vi.spyOn(api, "deleteJob").mockRejectedValue(new Error("falhou"));
    await boot();
    write("fica");
    await click(/Excluir vaga/);
    await click("Confirmar exclusão");
    expect(saved(1)).toBe("fica");
    expect(notas()).toHaveValue("fica");
  });

  it("B4: cancelar com Esc devolve o foco ao botão de excluir", async () => {
    await boot();
    await click(/Excluir vaga/);
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "Escape" });
    });
    expect(screen.getByRole("button", { name: /Excluir vaga/ })).toHaveFocus();
  });
});

describe("B1 · erro de rede", () => {
  it("falhas repetidas mostram um único aviso", async () => {
    onPatch = async () => {
      throw new Error(NETWORK_ERROR);
    };
    await boot();
    write("1");
    fireEvent.blur(notas());
    await settle();
    write("12");
    fireEvent.blur(notas());
    await settle();
    await open(2);
    expect(sent.length).toBeGreaterThan(1);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent(`Anotação não salva. ${NETWORK_ERROR}`);
  });

  it("apiFetch traduz a queda de rede", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(apiFetch("/api/health")).rejects.toThrow(NETWORK_ERROR);
  });
});

describe("NoteDrafts", () => {
  it("voltar ao texto salvo antes de qualquer envio não deixa rascunho", async () => {
    const save = vi.fn();
    const d = new NoteDrafts(save);
    d.edit(1, "a", "");
    d.edit(1, "", "");
    expect(d.hasPending()).toBe(false);
    expect(await d.flush(1)).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it("depois de um envio que falhou, voltar ao texto original também é enviado", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("timeout")).mockResolvedValue(undefined);
    const d = new NoteDrafts(save);
    d.edit(1, "a", "");
    expect(await d.flush(1)).toBe(false);
    expect(d.get(1)).toEqual({ text: "a", state: "error" });
    d.edit(1, "", "");
    expect(await d.flush(1)).toBe(true);
    expect(save.mock.calls.map((c) => c[1])).toEqual(["a", ""]);
  });

  it("falha do envio antigo não impede o envio do texto mais novo já pedido", async () => {
    let reject!: (e: Error) => void;
    const save = vi.fn().mockReturnValueOnce(new Promise((_, r) => (reject = r))).mockResolvedValue(undefined);
    const d = new NoteDrafts(save);
    d.edit(1, "a", "");
    void d.flush(1);
    d.edit(1, "ab", "");
    const second = d.flush(1);
    reject(new Error("500"));
    expect(await second).toBe(true);
    expect(save.mock.calls.map((c) => c[1])).toEqual(["a", "ab"]);
    expect(d.hasPending()).toBe(false);
  });
});
