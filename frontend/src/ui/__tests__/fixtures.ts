import { vi } from "vitest";
import { NoteDrafts } from "../../noteDrafts";
import type { KarreiraState } from "../../useKarreira";
import type { ApplicationKit, AiProviderStatus, AiProvidersResponse, Job, Profile, PublicSettings, SalaryInfo, TrackInfo } from "../../types";

export const job: Job = {
  id: 7, fingerprint: "f", source: "manual", title: "Engenheira de IA", company: "Kairo IA",
  url: "https://ex.com/7", location: "", modality: "remoto", seniority: "pleno", salary: "",
  description: "LLMs e RAG", tags: [], match_score: 86, analysis_source: "gemini", ai_summary: "Combina",
  ai_strengths: ["Python"], ai_gaps: [], ai_cv_tips: [], ai_pitch: "Olá, recrutador!", status: "nova",
  notes: "", published_at: "", created_at: "2026-11-22T10:00:00Z", updated_at: "2026-11-22T10:00:00Z",
  track: "ia-aplicada",
};


export const reportedSalaryInfo: SalaryInfo = {
  source: "reported",
  source_label: "Informado na vaga",
  is_estimate: false,
  currency: "BRL",
  period: "monthly",
  min: 7000,
  max: 9000,
  display: "R$ 7.000 – R$ 9.000",
  regime: "clt",
  regime_label: "CLT",
  sample_size: 1,
  explanation: "",
};

export const localRadarSalaryInfo: SalaryInfo = {
  source: "local_radar",
  source_label: "Estimativa local",
  is_estimate: true,
  currency: "BRL",
  period: "monthly",
  min: 4500,
  max: 6500,
  display: "R$ 4.500 – R$ 6.500",
  regime: "clt",
  regime_label: "CLT",
  sample_size: 5,
  explanation: "Estimativa local baseada em 5 vagas similares no seu radar.",
};

export const localBenchmarkSalaryInfo: SalaryInfo = {
  source: "local_benchmark",
  source_label: "Estimativa local",
  is_estimate: true,
  currency: "BRL",
  period: "monthly",
  min: 4000,
  max: 6000,
  display: "R$ 4.000 – R$ 6.000",
  regime: "nao_informado",
  regime_label: "",
  sample_size: 0,
  explanation: "Faixa de referência de mercado para Back-end Node.js · Júnior.",
};

export const geminiSalaryInfo: SalaryInfo = {
  source: "gemini",
  source_label: "Estimativa Gemini",
  is_estimate: true,
  currency: "BRL",
  period: "monthly",
  min: 8000,
  max: 11000,
  display: "R$ 8.000 – R$ 11.000",
  regime: "pj",
  regime_label: "PJ",
  sample_size: 0,
  explanation: "Estimativa baseada no escopo de RAG, LLMs e senioridade Pleno.",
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
    aiLabel: "Gemini",
    aiActive: true,
    aiUnavailableName: undefined,
    hideStrongFlags: false,
    setHideStrongFlags: vi.fn(),
    hiddenByFlags: 0,
    aiProviders: null,
    loadAiProviders: vi.fn().mockResolvedValue(undefined),
    handleTestAiProvider: vi.fn(),
    selectedJobId: job.id,
    selectedJob: job,
    detailOpen: false,
    setDetailOpen: vi.fn(),
    closeDetail: vi.fn(),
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
    clearFilters: vi.fn(),
    enabledSources: ["linkedin", "gupy"],
    toggleSource: vi.fn(),
    useAiOnSearch: true,
    setUseAiOnSearch: vi.fn(),
    searchRunning: false,
    searchCancelling: false,
    searchStartedAt: null,
    lastSearchError: "",
    analyzingJobId: null,
    detailFeedback: null,
    manualModalOpen: false,
    setManualModalOpen: vi.fn(),
    pruneDialogOpen: false,
    setPruneDialogOpen: vi.fn(),
    openPruneDialog: vi.fn(),
    importResumeSeq: 0,
    openResumeImport: vi.fn(),
    clearResumeImport: vi.fn(),
    toasts: [],
    dismissToast: vi.fn(),
    searchInputRef: { current: null },
    trackNames: { "ia-aplicada": "IA Aplicada", "backend-node": "Back-end Node.js / TypeScript" },
    trackOptions: tracks,
    loadRuns: vi.fn().mockResolvedValue(undefined),
    handleSelectJob: vi.fn().mockResolvedValue(undefined),
    handleStartSearch: vi.fn().mockResolvedValue(undefined),
    handleCancelSearch: vi.fn().mockResolvedValue(undefined),
    handleChangeJobStatus: vi.fn().mockResolvedValue(undefined),
    handleReorderKanban: vi.fn().mockResolvedValue(undefined),
    handleSaveNotes: vi.fn().mockResolvedValue(undefined),
    noteDrafts: new NoteDrafts(() => undefined),
    handleAnalyzeAi: vi.fn().mockResolvedValue(undefined),
    handleDeleteJob: vi.fn().mockResolvedValue(undefined),
    handlePruneJobs: vi.fn().mockResolvedValue(undefined),
    handleManualSubmit: vi.fn().mockResolvedValue(undefined),
    handleSaveProfile: vi.fn().mockResolvedValue(undefined),
    handleSaveProfileAndSearch: vi.fn().mockResolvedValue(undefined),
    handleSaveSettings: vi.fn().mockResolvedValue(undefined),
    handleMarkKitSent: vi.fn().mockResolvedValue(undefined),
    setJobHasKit: vi.fn(),
    handleClearGemini: vi.fn().mockResolvedValue(undefined),
    handleResetAllData: vi.fn().mockResolvedValue(undefined),
    pushToast: vi.fn(),
    ...overrides,
  };
}

/* ---------- IA multi-provedor (arquitetura-ia-multiprovedor.md §6) ---------- */

export const legacySettings: PublicSettings = {
  gemini_configured: false,
  gemini_api_key_masked: "",
  gemini_model: "gemini-2.5-flash",
  github_configured: false,
  github_token_masked: "",
  host: "127.0.0.1",
  port: 8765,
  max_ai_analyses_per_run: 12,
};

export const multiSettings: PublicSettings = {
  ...legacySettings,
  ai_provider: "local",
  claude_model: "haiku",
  agy_model: "",
  codex_model: "",
  ai_cli_max_analyses_per_run: 5,
  ai_cli_min_local_score: 50,
};

export const claudeReady: AiProviderStatus = {
  id: "claude_cli", label: "Claude", kind: "cli", state: "ready", installed: true,
  version: "2.1.329", logged_in: true, plan: "pro", quota_blocked_until: null, last_error: "",
  capabilities: ["evaluate_job", "extract_profile"],
  install_hint: "npm install -g @anthropic-ai/claude-code", login_hint: "claude auth login",
};

export const agyReady: AiProviderStatus = {
  id: "agy_cli", label: "Gemini", kind: "cli", state: "ready", installed: true,
  version: "1.5.20", logged_in: true, plan: "", quota_blocked_until: null, last_error: "",
  capabilities: ["evaluate_job", "extract_profile"],
  install_hint: "Instale a CLI (agy) em antigravity.google/docs/install",
  login_hint: "agy",
};

export const codexReady: AiProviderStatus = {
  id: "codex_cli", label: "Codex", kind: "cli", state: "ready", installed: true,
  version: "0.42.0", logged_in: true, plan: "plus", quota_blocked_until: null, last_error: "",
  capabilities: ["evaluate_job", "extract_profile"],
  install_hint: "npm install -g @openai/codex",
  login_hint: "codex login",
};

export function providersWith(
  claude: Partial<AiProviderStatus>,
  gemini: Partial<AiProviderStatus> = {},
  agy: Partial<AiProviderStatus> = {},
  codex: Partial<AiProviderStatus> = {}
): AiProvidersResponse {
  return {
    active: "local",
    providers: [
      { id: "gemini_api", label: "Gemini", kind: "api", state: "ready", ...gemini },
      { ...claudeReady, ...claude },
      { ...agyReady, ...agy },
      { ...codexReady, ...codex },
    ],
  };
}

export const aiSalaryInfo: SalaryInfo = {
  source: "ai",
  ai_provider: "claude_cli",
  source_label: "Estimativa Claude",
  is_estimate: true,
  currency: "BRL",
  period: "monthly",
  min: 6000,
  max: 8000,
  display: "R$ 6.000 – R$ 8.000",
  regime: "clt",
  regime_label: "CLT",
  sample_size: 0,
  explanation: "Faixa estimada pelo Claude a partir do texto da vaga.",
};

/* ---------- Pacote de candidatura (arquitetura-pacote-candidatura.md §3.4) ---------- */

export function makeKit(overrides: Partial<ApplicationKit> = {}): ApplicationKit {
  const summaryText = "Liderei a migração de APIs em Python com foco em RAG.";
  return {
    schema_version: 1,
    job_id: job.id,
    source: "ai",
    ai_provider: "claude_cli",
    ai_label: "Claude",
    generated_at: "2026-11-27T10:00:00Z",
    updated_at: "2026-11-27T10:00:00Z",
    cv: {
      headline: { text: "Engenheira de IA", origin: "profile", edited: false, flags: [], original: "Engenheira de IA" },
      summary: {
        text: summaryText,
        origin: "ai",
        edited: false,
        original: "Desenvolvo APIs em Python.",
        flags: [{ field_path: "cv.summary", start: 0, end: 7, term: "liderei", message: "verifique se é verdade" }],
      },
      skills: ["Python", "RAG", "SQL"],
      skills_original_order: [2, 0, 1],
      experience: [
        {
          role: "Dev Python",
          company: "Acme",
          period: "2022 – atual",
          highlights: [
            {
              text: "Fui referência técnica do time.",
              origin: "ai",
              edited: false,
              original: "Mantive serviços em Python.",
              flags: [{ field_path: "cv.experience[0].highlights[0]", start: 4, end: 20, term: "referência técnica", message: "verifique se é verdade" }],
            },
          ],
        },
      ],
      education: [{ course: "Ciência da Computação", institution: "UFX" }],
      certifications: [],
      languages: { "Inglês": "intermediário" },
    },
    recruiter_message: { text: "Olá! Tenho interesse na vaga.", origin: "local", edited: false, flags: [], original: null },
    answers: [
      { id: "about_you", question: "Fale sobre você", answer: { text: "Sou dev Python.", origin: "ai", edited: false, flags: [], original: null }, needs_input: false },
      { id: "availability", question: "Disponibilidade para início", answer: { text: "[preencha: data de início]", origin: "local", edited: false, flags: [], original: null }, needs_input: true },
      { id: "salary", question: "Pretensão salarial", answer: { text: "R$ 6.000 – R$ 8.000 (CLT) [confirme o valor]", origin: "local", edited: false, flags: [], original: null }, needs_input: true },
    ],
    salary_suggestion: {
      text: "R$ 6.000 – R$ 8.000 (CLT)", min: 6000, max: 8000, currency: "BRL", regime: "clt",
      source: "local_radar", source_label: "Estimativa local", requires_confirmation: true,
    },
    checklist: [
      { requirement: "Python", status: "met", evidence: "core_skills: Python", origin: "local" },
      { requirement: "Kubernetes", status: "gap", evidence: "", origin: "local" },
      { requirement: "Inglês avançado", status: "check", evidence: "", origin: "ai" },
    ],
    warnings: [],
    ...overrides,
  };
}

/** Vaga com sinais de alerta (contrato red_flags da Fase A). */
export const flaggedJob: Job = {
  ...job,
  id: 21,
  title: "Desenvolvedor Júnior",
  red_flags: {
    version: 1,
    count: 2,
    strong_count: 1,
    level: "strong",
    items: [
      {
        id: "dados_sensiveis_antecipados",
        severity: "strong",
        label: "Menciona dados sensíveis na candidatura",
        message: "A vaga menciona CPF e RG na candidatura. Leia o trecho antes de decidir.",
        evidence: {
          field: "description",
          text: "Envie seu currículo junto com CPF e RG para análise.",
          match_start: 30,
          match_end: 33,
        },
        origin: "local",
      },
      {
        id: "salario_a_combinar",
        severity: "attention",
        label: "Salário a combinar",
        message: "A vaga não informa salário e diz 'a combinar'.",
        evidence: { field: "salary", text: "Salário: a combinar", match_start: 9, match_end: 19 },
        origin: "local",
      },
    ],
  },
  ai_red_flags: [],
};
