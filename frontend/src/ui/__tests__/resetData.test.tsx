import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api";
import { NoteDrafts } from "../../noteDrafts";
import type { PublicSettings } from "../../types";
import { useKarreira } from "../../useKarreira";
import { SettingsScreen } from "../SettingsScreen";
import { job, profile } from "./fixtures";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const settings: PublicSettings = {
  host: "127.0.0.1",
  port: 8765,
  gemini_configured: false,
  gemini_api_key_masked: "",
  gemini_model: "gemini-2.5-flash",
  github_configured: false,
  github_token_masked: "",
  max_ai_analyses_per_run: 12,
  ai_provider: "local",
  claude_model: "haiku",
  agy_model: "",
  codex_model: "",
  ai_cli_max_analyses_per_run: 5,
  ai_cli_min_local_score: 50,
};

const emptyProfile = {
  ...profile,
  name: "",
  core_skills: [],
  preferences: { ...profile.preferences, tracks: [] },
};

describe("SettingsScreen · Recomeçar do zero", () => {
  it("abre alertdialog e cancela pelo botão e por Esc devolvendo foco sem chamar onResetAllData", async () => {
    const onReset = vi.fn().mockResolvedValue(undefined);
    render(
      <SettingsScreen
        settings={settings}
        onSave={vi.fn().mockResolvedValue(undefined)}
        onTest={vi.fn().mockResolvedValue([])}
        onClearKey={vi.fn().mockResolvedValue(undefined)}
        onResetAllData={onReset}
      />
    );

    const openBtn = screen.getByRole("button", { name: "Apagar dados e recomeçar" });
    openBtn.focus();
    fireEvent.click(openBtn);

    const dialog = screen.getByRole("alertdialog", { name: "Apagar dados e recomeçar?" });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Esta ação não pode ser desfeita");

    // Cancelar pelo botão
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(openBtn);
    expect(onReset).not.toHaveBeenCalled();

    // Abrir novamente e cancelar por Esc
    fireEvent.click(openBtn);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(openBtn);
    expect(onReset).not.toHaveBeenCalled();
  });

  it("desabilita o botão quando há busca em andamento", () => {
    render(
      <SettingsScreen
        settings={settings}
        onSave={vi.fn().mockResolvedValue(undefined)}
        onTest={vi.fn().mockResolvedValue([])}
        onClearKey={vi.fn().mockResolvedValue(undefined)}
        onResetAllData={vi.fn().mockResolvedValue(undefined)}
        searchRunning
      />
    );

    const btn = screen.getByRole("button", { name: "Apagar dados e recomeçar" });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAccessibleDescription("Aguarde a busca terminar para apagar os dados.");
  });

  it("mostra 'Apagando…' durante a requisição e exibe erro 409 sem fechar o diálogo", async () => {
    let rejectReset!: (err: Error) => void;
    const onReset = vi.fn().mockImplementation(
      () =>
        new Promise<void>((_res, rej) => {
          rejectReset = rej;
        })
    );

    render(
      <SettingsScreen
        settings={settings}
        onSave={vi.fn().mockResolvedValue(undefined)}
        onTest={vi.fn().mockResolvedValue([])}
        onClearKey={vi.fn().mockResolvedValue(undefined)}
        onResetAllData={onReset}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Apagar dados e recomeçar" }));
    fireEvent.click(screen.getByRole("button", { name: "Sim, apagar dados" }));

    expect(screen.getByRole("button", { name: "Apagando…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    expect(onReset).toHaveBeenCalledTimes(1);

    await act(async () => {
      rejectReset(new Error("Há uma busca em andamento. Aguarde terminar para recomeçar."));
    });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Há uma busca em andamento");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });
});

describe("api.resetAllData e NoteDrafts.clearAll", () => {
  it("envia POST /api/reset com { confirm: true } e header X-Karreira-Request: 1", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({ ok: true, deleted: { jobs: 3, kits: 1, runs: 2 }, profile: emptyProfile }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const res = await api.resetAllData();
    expect(res.ok).toBe(true);
    expect(res.deleted.jobs).toBe(3);

    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/reset",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ confirm: true }),
      })
    );
    const headers = new Headers(fetchSpy.mock.calls[0][1]?.headers);
    expect(headers.get("X-Karreira-Request")).toBe("1");
  });

  it("NoteDrafts.clearAll descarta rascunhos pendentes e cancela timers", () => {
    vi.useFakeTimers();
    try {
      const save = vi.fn().mockResolvedValue(undefined);
      const drafts = new NoteDrafts(save);
      drafts.edit(7, "anotação pendente", "");
      expect(drafts.hasPending()).toBe(true);

      drafts.clearAll();
      expect(drafts.hasPending()).toBe(false);
      expect(drafts.get(7)).toBeUndefined();

      vi.advanceTimersByTime(2000);
      expect(save).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("useKarreira.handleResetAllData", () => {
  const zeroStats = {
    total: 0,
    high_match: 0,
    gemini_analyzed: 0,
    heuristic_only: 0,
    by_status: { nova: 0, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 },
  };
  const oneStats = {
    ...zeroStats,
    total: 1,
    high_match: 1,
    gemini_analyzed: 1,
    by_status: { nova: 1, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 },
  };

  const mockInitialApis = () => {
    vi.spyOn(api, "health").mockResolvedValue({
      ok: true,
      gemini_configured: false,
      gemini_model: "gemini-2.5-flash",
      ai_provider: "local",
    });
    vi.spyOn(api, "listJobs").mockResolvedValue({
      jobs: [job],
      hidden_by_flags: 0,
      stats: oneStats,
    });
    vi.spyOn(api, "getJob").mockResolvedValue({ job });
    vi.spyOn(api, "listTracks").mockResolvedValue({ tracks: [] });
    vi.spyOn(api, "listRuns").mockResolvedValue({ runs: [] });
    vi.spyOn(api, "getProfile").mockResolvedValue({ profile });
    vi.spyOn(api, "getSettings").mockResolvedValue({ settings });
    vi.spyOn(api, "getAiProviders").mockResolvedValue({ active: "local", providers: [] });
    vi.spyOn(api, "searchStatus").mockResolvedValue({
      search: { running: false, started_at: "", last_error: "", last_result: null },
      last_run: null,
      stats: oneStats,
    });
  };

  it("limpa vagas, seleção, rascunhos de anotações, atualiza perfil e exibe toast de sucesso", async () => {
    mockInitialApis();
    vi.spyOn(api, "resetAllData").mockResolvedValue({
      ok: true,
      deleted: { jobs: 1, kits: 0, runs: 0 },
      profile: emptyProfile,
    });

    const { result } = renderHook(() => useKarreira());
    await waitFor(() => expect(result.current.jobs).toHaveLength(1));

    act(() => {
      result.current.noteDrafts.edit(job.id, "rascunho não salvo", "");
    });
    expect(result.current.noteDrafts.hasPending()).toBe(true);

    // Após o reset, listJobs passa a devolver vazio
    vi.mocked(api.listJobs).mockResolvedValue({
      jobs: [],
      hidden_by_flags: 0,
      stats: zeroStats,
    });

    await act(async () => {
      await result.current.handleResetAllData();
    });

    expect(result.current.noteDrafts.hasPending()).toBe(false);
    expect(result.current.jobs).toHaveLength(0);
    expect(result.current.selectedJob).toBeNull();
    expect(result.current.profile?.name).toBe("");
    expect(result.current.toasts.some((t) => t.text.includes("Dados apagados"))).toBe(true);
  });

  it("mantém estado atual e exibe toast de erro quando POST /api/reset retorna 409", async () => {
    mockInitialApis();
    vi.spyOn(api, "resetAllData").mockRejectedValue(
      new Error("Há uma busca em andamento. Aguarde terminar.")
    );

    const { result } = renderHook(() => useKarreira());
    await waitFor(() => expect(result.current.jobs).toHaveLength(1));

    act(() => {
      result.current.noteDrafts.edit(job.id, "manter rascunho", "");
    });

    let caught: unknown = null;
    await act(async () => {
      try {
        await result.current.handleResetAllData();
      } catch (err) {
        caught = err;
      }
    });
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toContain("Há uma busca em andamento");

    expect(result.current.jobs).toHaveLength(1);
    expect(result.current.noteDrafts.hasPending()).toBe(true);
    expect(result.current.profile?.name).toBe(profile.name);
    expect(
      result.current.toasts.some((t) => t.type === "error" && t.text.includes("busca em andamento"))
    ).toBe(true);
  });
});
