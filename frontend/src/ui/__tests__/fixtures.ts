import { vi } from "vitest";
import type { KarreiraState } from "../../useKarreira";
import type { Job, Profile, TrackInfo } from "../../types";

export const job: Job = {
  id: 7, fingerprint: "f", source: "manual", title: "Engenheira de IA", company: "Kairo IA",
  url: "https://ex.com/7", location: "", modality: "remoto", seniority: "pleno", salary: "",
  description: "LLMs e RAG", tags: [], match_score: 86, analysis_source: "gemini", ai_summary: "Combina",
  ai_strengths: ["Python"], ai_gaps: [], ai_cv_tips: [], ai_pitch: "Olá, recrutador!", status: "nova",
  notes: "", published_at: "", created_at: "2026-11-22T10:00:00Z", updated_at: "2026-11-22T10:00:00Z",
  track: "ia-aplicada",
};

export const profile: Profile = {
  name: "Candidato Teste", location: "Santos - SP", target_role: "Dev Back-end", summary: "",
  core_skills: ["Node.js"], differentials: [],
  preferences: { tracks: ["backend-node"], target_levels: ["junior"], max_required_years: 2 },
};

export const tracks: TrackInfo[] = [
  { id: "backend-node", name: "Back-end Node.js / TypeScript", description: "APIs em Node" },
  { id: "frontend", name: "Front-end", description: "React" },
];

export function makeKarreiraState(overrides: Partial<KarreiraState> = {}): KarreiraState {
  return {
    activeTab: "jobs",
    setActiveTab: vi.fn(),
    viewMode: "split",
    setViewMode: vi.fn(),
    cmdOpen: false,
    setCmdOpen: vi.fn(),
    health: { ok: true, gemini_configured: true, gemini_model: "gemini-2.5-flash" },
    jobs: [job],
    stats: {
      total: 1,
      high_match: 1,
      gemini_analyzed: 1,
      heuristic_only: 0,
      by_status: { nova: 1, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 },
    },
    runs: [],
    profile,
    settings: null,
    selectedJobId: job.id,
    selectedJob: job,
    detailOpen: false,
    setDetailOpen: vi.fn(),
    activeStatus: "",
    setActiveStatus: vi.fn(),
    query: "",
    setQuery: vi.fn(),
    modality: "",
    setModality: vi.fn(),
    source: "",
    setSource: vi.fn(),
    track: "",
    setTrack: vi.fn(),
    tracks,
    minScore: 0,
    setMinScore: vi.fn(),
    sort: "score",
    setSort: vi.fn(),
    enabledSources: ["linkedin", "gupy"],
    toggleSource: vi.fn(),
    useAiOnSearch: true,
    setUseAiOnSearch: vi.fn(),
    searchRunning: false,
    searchStartedAt: null,
    analyzingJobId: null,
    detailFeedback: null,
    manualModalOpen: false,
    setManualModalOpen: vi.fn(),
    toasts: [],
    searchInputRef: { current: null },
    trackNames: { "ia-aplicada": "IA Aplicada", "backend-node": "Back-end Node.js / TypeScript" },
    trackOptions: tracks,
    loadRuns: vi.fn().mockResolvedValue(undefined),
    handleSelectJob: vi.fn().mockResolvedValue(undefined),
    handleStartSearch: vi.fn().mockResolvedValue(undefined),
    handleChangeJobStatus: vi.fn().mockResolvedValue(undefined),
    handleSaveNotes: vi.fn().mockResolvedValue(undefined),
    handleAnalyzeAi: vi.fn().mockResolvedValue(undefined),
    handleDeleteJob: vi.fn().mockResolvedValue(undefined),
    handlePruneJobs: vi.fn().mockResolvedValue(undefined),
    handleManualSubmit: vi.fn().mockResolvedValue(undefined),
    handleSaveProfile: vi.fn().mockResolvedValue(undefined),
    handleSaveSettings: vi.fn().mockResolvedValue(undefined),
    handleClearGemini: vi.fn().mockResolvedValue(undefined),
    pushToast: vi.fn(),
    ...overrides,
  };
}
