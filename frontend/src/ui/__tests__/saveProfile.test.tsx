import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../../api";
import { useKarreira } from "../../useKarreira";
import { job, legacySettings, profile } from "./fixtures";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("salvar o perfil recarrega as vagas e atualiza os requisitos cobertos", async () => {
  const stats = {
    total: 1,
    high_match: 0,
    gemini_analyzed: 0,
    heuristic_only: 1,
    by_status: { nova: 1, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 },
  };
  const withTags = (profile_tags: string[]) => ({
    jobs: [{ ...job, tags: ["MySQL / SQL"], profile_tags }],
    hidden_by_flags: 0,
    stats,
  });
  const listJobs = vi.spyOn(api, "listJobs").mockResolvedValue(withTags([]));
  vi.spyOn(api, "getJob").mockResolvedValue({ job });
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
  vi.spyOn(api, "saveProfile").mockResolvedValue({ profile });

  const { result } = renderHook(() => useKarreira());
  await waitFor(() => expect(result.current.jobs[0]?.profile_tags).toEqual([]));

  listJobs.mockResolvedValue(withTags(["MySQL / SQL"]));
  await act(async () => {
    await result.current.handleSaveProfile({ ...profile, core_skills: ["MySQL"] });
  });
  await waitFor(() => expect(result.current.jobs[0]?.profile_tags).toEqual(["MySQL / SQL"]));
});
