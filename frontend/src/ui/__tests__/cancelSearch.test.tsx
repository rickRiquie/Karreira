import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api";
import type { SearchStatusResponse, Stats } from "../../types";
import { formatSearchCancelledToast, useKarreira } from "../../useKarreira";
import { CommandPalette } from "../CommandPalette";
import { SearchScreen } from "../SearchScreen";
import { job, legacySettings, profile } from "./fixtures";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Radar · botão Cancelar busca", () => {
  const base = { sources: ["gupy"], runs: [], onBack: vi.fn(), onRefresh: vi.fn(), onStartSearch: vi.fn() };

  it("só aparece durante a busca", () => {
    const onCancel = vi.fn();
    const { rerender } = render(<SearchScreen {...base} running={false} onCancelSearch={onCancel} />);
    expect(screen.queryByRole("button", { name: /Cancelar busca/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Buscar agora/ })).toBeInTheDocument();

    rerender(<SearchScreen {...base} running onCancelSearch={onCancel} />);
    const btn = screen.getByRole("button", { name: "Cancelar busca" });
    expect(btn).toBeEnabled();
    fireEvent.click(btn);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("'Cancelando…' fica desabilitado e anunciado em aria-live", () => {
    const onCancel = vi.fn();
    render(<SearchScreen {...base} running cancelling onCancelSearch={onCancel} />);
    const btn = screen.getByRole("button", { name: /Cancelando…/ });
    expect(btn).toBeDisabled();
    fireEvent.click(btn);
    expect(onCancel).not.toHaveBeenCalled();
    const live = screen.getByRole("status");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).toHaveTextContent("Cancelando a busca. As vagas já coletadas ficam salvas.");
  });
});

describe("Paleta de comandos", () => {
  const paletteProps = {
    open: true,
    onClose: vi.fn(),
    jobs: [],
    query: "",
    viewMode: "split" as const,
    onApplyQuery: vi.fn(),
    onSelectJob: vi.fn(),
    onNavigate: vi.fn(),
    onChangeViewMode: vi.fn(),
    onToggleTheme: vi.fn(),
    onOpenManual: vi.fn(),
    onStartSearch: vi.fn(),
  };

  it("durante a busca troca 'Buscar' por 'Cancelar busca em andamento'", () => {
    const onCancel = vi.fn();
    const { rerender } = render(<CommandPalette {...paletteProps} onCancelSearch={onCancel} />);
    expect(screen.getByText(/Buscar novas vagas agora/)).toBeInTheDocument();
    expect(screen.queryByText("Cancelar busca em andamento")).toBeNull();

    rerender(<CommandPalette {...paletteProps} searchRunning onCancelSearch={onCancel} />);
    expect(screen.queryByText(/Buscar novas vagas agora/)).toBeNull();
    fireEvent.click(screen.getByText("Cancelar busca em andamento"));
    expect(onCancel).toHaveBeenCalledTimes(1);

    rerender(<CommandPalette {...paletteProps} searchRunning searchCancelling onCancelSearch={onCancel} />);
    expect(screen.queryByText("Cancelar busca em andamento")).toBeNull();
  });
});

describe("useKarreira · cancelar busca (fetch mockado)", () => {
  const stats: Stats = {
    total: 1,
    high_match: 0,
    gemini_analyzed: 0,
    heuristic_only: 1,
    by_status: { nova: 1, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 },
  };

  type Search = SearchStatusResponse["search"];
  const running = (over: Partial<Search> = {}): Search => ({
    running: true,
    started_at: new Date().toISOString(),
    last_error: "",
    last_result: null,
    ...over,
  });
  const result = (over: Partial<NonNullable<Search["last_result"]>> = {}) => ({
    run_id: 7,
    status: "done",
    sources: ["gupy"],
    total_fetched: 40,
    filtered_out: 30,
    new_jobs: 3,
    updated_jobs: 1,
    ai_analyzed: 0,
    errors: [],
    ...over,
  });

  function mockLoaders() {
    vi.spyOn(api, "health").mockResolvedValue({ ok: true, gemini_configured: false, gemini_model: "", ai_provider: "local" });
    const listJobs = vi.spyOn(api, "listJobs").mockResolvedValue({ jobs: [job], hidden_by_flags: 0, stats });
    vi.spyOn(api, "getJob").mockResolvedValue({ job });
    vi.spyOn(api, "listTracks").mockResolvedValue({ tracks: [] });
    const listRuns = vi.spyOn(api, "listRuns").mockResolvedValue({ runs: [] });
    vi.spyOn(api, "getProfile").mockResolvedValue({ profile });
    vi.spyOn(api, "getSettings").mockResolvedValue({ settings: legacySettings });
    vi.spyOn(api, "getAiProviders").mockResolvedValue({ active: "local", providers: [] });
    return { listJobs, listRuns };
  }

  /** fetch real do apiFetch, respondendo /api/search/status e /api/search/cancel. */
  function mockFetch(opts: { statuses: Search[]; cancel: { status: number; body: unknown } }) {
    const queue = [...opts.statuses];
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === "/api/search/status") {
        const search = queue.length > 1 ? queue.shift()! : queue[0];
        return new Response(JSON.stringify({ search, last_run: null, stats }), { status: 200 });
      }
      if (url === "/api/search/cancel") {
        return new Response(JSON.stringify(opts.cancel.body), { status: opts.cancel.status });
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  const cancelCalls = (f: ReturnType<typeof mockFetch>) => f.mock.calls.filter(([u]) => u === "/api/search/cancel");

  it("clica → POST com header → 'Cancelando…' → fim cancelado com toast neutro e recarga", async () => {
    const { listJobs, listRuns } = mockLoaders();
    const fetchMock = mockFetch({
      statuses: [running(), running({ cancelling: true }), { ...running(), running: false, last_result: result({ cancelled: true }) }],
      cancel: { status: 202, body: { search: running({ cancelling: true }) } },
    });
    const { result: hook } = renderHook(() => useKarreira());
    await waitFor(() => expect(hook.current.searchRunning).toBe(true));
    expect(hook.current.searchCancelling).toBe(false);
    const jobsBefore = listJobs.mock.calls.length;
    const runsBefore = listRuns.mock.calls.length;

    await act(async () => {
      await hook.current.handleCancelSearch();
    });
    expect(hook.current.searchCancelling).toBe(true);
    const calls = cancelCalls(fetchMock);
    expect(calls).toHaveLength(1);
    const init = calls[0][1] as RequestInit;
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["X-Karreira-Request"]).toBe("1");

    await waitFor(() => expect(hook.current.searchRunning).toBe(false), { timeout: 5000 });
    expect(hook.current.searchCancelling).toBe(false);
    expect(hook.current.toasts.map((t) => [t.type, t.text])).toContainEqual([
      "info",
      "Busca cancelada. 3 vagas novas salvas.",
    ]);
    expect(hook.current.toasts.some((t) => t.type === "error")).toBe(false);
    expect(hook.current.lastSearchError).toBe("");
    await waitFor(() => {
      expect(listJobs.mock.calls.length).toBeGreaterThan(jobsBefore);
      expect(listRuns.mock.calls.length).toBeGreaterThan(runsBefore);
    });
  }, 10000);

  it("409 (busca já tinha acabado): sem erro, segue o fluxo normal de concluída", async () => {
    mockLoaders();
    mockFetch({
      statuses: [running(), { ...running(), running: false, last_result: result({ new_jobs: 2 }) }],
      cancel: { status: 409, body: { error: "Nenhuma busca em andamento." } },
    });
    const { result: hook } = renderHook(() => useKarreira());
    await waitFor(() => expect(hook.current.searchRunning).toBe(true));
    await act(async () => {
      await hook.current.handleCancelSearch();
    });
    await waitFor(() => expect(hook.current.searchRunning).toBe(false), { timeout: 5000 });
    const toasts = hook.current.toasts;
    expect(toasts.some((t) => t.type === "error")).toBe(false);
    expect(toasts.some((t) => t.text.includes("Nenhuma busca em andamento"))).toBe(false);
    expect(toasts.some((t) => t.type === "success" && t.text.startsWith("Busca concluída: 2 novas"))).toBe(true);
    expect(hook.current.searchCancelling).toBe(false);
  }, 10000);

  it("após recarregar com cancelling=true no status: já começa em 'Cancelando…' e não reenvia", async () => {
    mockLoaders();
    const fetchMock = mockFetch({
      statuses: [running({ cancelling: true })],
      cancel: { status: 202, body: {} },
    });
    const { result: hook } = renderHook(() => useKarreira());
    await waitFor(() => expect(hook.current.searchRunning).toBe(true));
    expect(hook.current.searchCancelling).toBe(true);
    await act(async () => {
      await hook.current.handleCancelSearch();
    });
    expect(cancelCalls(fetchMock)).toHaveLength(0);
  });

  it("texto do toast cancelado", () => {
    expect(formatSearchCancelledToast({ new_jobs: 0 })).toBe("Busca cancelada. Nenhuma vaga nova foi salva.");
    expect(formatSearchCancelledToast({ new_jobs: 1 })).toBe("Busca cancelada. 1 vaga nova salva.");
    expect(formatSearchCancelledToast({ new_jobs: 12 })).toBe("Busca cancelada. 12 vagas novas salvas.");
  });
});
