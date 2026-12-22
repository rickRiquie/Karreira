import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api";
import { useKarreira } from "../../useKarreira";
import { applySourceChoices, DEFAULT_SEARCH_SOURCES } from "../../utils";
import { legacySettings, profile } from "./fixtures";

const STORAGE_KEY = "karreira_source_choices";

const stats = {
  total: 0,
  high_match: 0,
  gemini_analyzed: 0,
  heuristic_only: 0,
  by_status: { nova: 0, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 },
};

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(api, "listJobs").mockResolvedValue({ jobs: [], hidden_by_flags: 0, stats });
  vi.spyOn(api, "listTracks").mockResolvedValue({ tracks: [] });
  vi.spyOn(api, "listRuns").mockResolvedValue({ runs: [] });
  vi.spyOn(api, "getProfile").mockResolvedValue({ profile });
  vi.spyOn(api, "getSettings").mockResolvedValue({ settings: legacySettings });
  vi.spyOn(api, "getAiProviders").mockResolvedValue({ active: "local", providers: [] });
  vi.spyOn(api, "searchStatus").mockResolvedValue({
    search: { running: false, started_at: "", last_error: "", last_result: null },
    last_run: null,
    stats,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

/** Abre o painel do zero e espera o /api/health, que redefine as fontes da busca. */
async function openPanel() {
  const health = vi
    .spyOn(api, "health")
    .mockResolvedValue({ gemini_configured: false } as Awaited<ReturnType<typeof api.health>>);
  health.mockClear();
  const view = renderHook(() => useKarreira());
  await waitFor(() => expect(view.result.current.health).not.toBeNull());
  return view;
}

describe("fontes escolhidas na tela de busca", () => {
  it("lembra do LinkedIn ligado e de uma fonte desligada ao reabrir o painel", async () => {
    const first = await openPanel();
    expect(first.result.current.enabledSources).toEqual(DEFAULT_SEARCH_SOURCES);
    act(() => first.result.current.toggleSource("linkedin"));
    act(() => first.result.current.toggleSource("catho"));
    first.unmount();

    const second = await openPanel();
    expect(second.result.current.enabledSources).toContain("linkedin");
    expect(second.result.current.enabledSources).not.toContain("catho");
    expect(second.result.current.enabledSources).toContain("gupy");

    act(() => second.result.current.toggleSource("linkedin"));
    second.unmount();
    const third = await openPanel();
    expect(third.result.current.enabledSources).not.toContain("linkedin");
  });

  it("usa o padrão quando o valor salvo está corrompido", async () => {
    localStorage.setItem(STORAGE_KEY, "{quebrado");
    const { result } = await openPanel();
    expect(result.current.enabledSources).toEqual(DEFAULT_SEARCH_SOURCES);
  });

  it("não liga a busca web com IA sem a chave, mesmo se foi ligada antes", () => {
    const choices = { gemini_search: true, fonte_removida: true };
    expect(applySourceChoices(DEFAULT_SEARCH_SOURCES, choices)).toEqual(DEFAULT_SEARCH_SOURCES);
    const withKey = [...DEFAULT_SEARCH_SOURCES, "gemini_search"];
    expect(applySourceChoices(withKey, {})).toEqual(withKey);
    expect(applySourceChoices(withKey, { gemini_search: false })).toEqual(DEFAULT_SEARCH_SOURCES);
  });
});
