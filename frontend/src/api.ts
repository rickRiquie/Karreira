import type {
  GeminiModelInfo,
  HealthResponse,
  Job,
  JobStatus,
  Profile,
  PublicSettings,
  ResumeImportResponse,
  AiProvidersResponse,
  AgyModelsResponse,
  ApplicationKit,
  AtsReport,
  KitGenerateResponse,
  AiProviderStatus,
  SettingsPayload,
  SearchRun,
  SearchStatusResponse,
  Stats,
  TrackInfo,
} from "./types";

interface FetchOptions extends RequestInit {
  timeoutMs?: number;
}

export const NETWORK_ERROR =
  "Sem conexão com o servidor local do Karreira. Confira se ele está aberto e tente de novo.";

/** Erro HTTP com status e corpo (ex.: 409 do pacote com edições, 429 de frequência). */
export class ApiError extends Error {
  status: number;
  body: Record<string, unknown>;
  constructor(message: string, status: number, body: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

export async function apiFetch<T>(url: string, options: FetchOptions = {}): Promise<T> {
  const { timeoutMs = 65000, headers = {}, ...rest } = options;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  let rawText: string;
  try {
    res = await fetch(url, {
      headers: {
        "Content-Type": "application/json",
        "X-Karreira-Request": "1",
        ...headers,
      },
      signal: controller.signal,
      ...rest,
    });
    rawText = await res.text();
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error("Tempo limite excedido ao aguardar resposta do servidor.");
    }
    // fetch sinaliza queda de rede com TypeError e texto em inglês do navegador ("Failed to fetch")
    if (err instanceof TypeError) throw new Error(NETWORK_ERROR);
    throw err;
  } finally {
    window.clearTimeout(timer);
  }

  let parsed: Record<string, unknown> = {};
  try {
    parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
  } catch {
    parsed = { error: rawText };
  }

  if (!res.ok) {
    const errMsg =
      typeof parsed.error === "string" && parsed.error
        ? parsed.error
        : `Erro HTTP ${res.status}`;
    throw new ApiError(errMsg, res.status, parsed);
  }
  return parsed as T;
}

export const api = {
  health: () => apiFetch<HealthResponse>("/api/health"),

  listJobs: (params: {
    status?: string;
    modality?: string;
    source?: string;
    minScore?: number;
    query?: string;
    sort?: string;
    track?: string;
    /** Oculta vagas com sinal de alerta forte (hide_flags=strong, o único valor aceito). */
    hideStrongFlags?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set("status", params.status);
    if (params.modality) qs.set("modality", params.modality);
    if (params.source) qs.set("source", params.source);
    if (params.minScore && params.minScore > 0) qs.set("min_score", String(params.minScore));
    if (params.query?.trim()) qs.set("q", params.query.trim());
    if (params.sort) qs.set("sort", params.sort);
    if (params.track) qs.set("track", params.track);
    if (params.hideStrongFlags) qs.set("hide_flags", "strong");
    return apiFetch<{ jobs: Job[]; stats: Stats; hidden_by_flags?: number }>(`/api/jobs?${qs.toString()}`);
  },

  getJob: (id: number) => apiFetch<{ job: Job }>(`/api/jobs/${id}`),

  patchJob: (id: number, payload: { status?: JobStatus; notes?: string }) =>
    apiFetch<{ job: Job; stats: Stats }>(`/api/jobs/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  reorderJobs: (payload: { job_id: number; status: JobStatus; ordered_ids: number[] }) =>
    apiFetch<{ job: Job; stats: Stats }>("/api/jobs/reorder", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deleteJob: (id: number) =>
    apiFetch<{ deleted: boolean; stats: Stats }>(`/api/jobs/${id}`, {
      method: "DELETE",
    }),

  pruneJobs: () =>
    apiFetch<{ checked: number; removed: number; kept: number; stats: Stats }>(
      "/api/jobs/prune",
      { method: "POST", body: "{}" }
    ),

  analyzeJob: (id: number) =>
    apiFetch<{ job: Job; stats: Stats }>(`/api/jobs/${id}/analyze`, {
      method: "POST",
      body: "{}",
      timeoutMs: 90000,
    }),

  addManualJob: (payload: {
    title: string;
    company: string;
    url: string;
    location: string;
    modality: string;
    seniority: string;
    description: string;
    run_ai: boolean;
  }) =>
    apiFetch<{ job: Job; ai_error: string; stats: Stats }>("/api/manual-job", {
      method: "POST",
      body: JSON.stringify(payload),
      timeoutMs: 90000,
    }),

  startSearch: (sources: string[], useAi: boolean) =>
    apiFetch<{ started: boolean; search: SearchStatusResponse["search"] }>("/api/search", {
      method: "POST",
      body: JSON.stringify({ sources, use_ai: useAi }),
    }),

  searchStatus: () => apiFetch<SearchStatusResponse>("/api/search/status"),

  /** Pede para parar a busca em andamento (202); 409 se ela já tinha acabado. */
  cancelSearch: () =>
    apiFetch<{ search: SearchStatusResponse["search"] }>("/api/search/cancel", {
      method: "POST",
      body: "{}",
    }),

  listTracks: () => apiFetch<{ tracks: TrackInfo[] }>("/api/tracks"),

  listRuns: () => apiFetch<{ runs: SearchRun[] }>("/api/runs"),

  getProfile: () => apiFetch<{ profile: Profile }>("/api/profile"),

  saveProfile: (profile: Profile) =>
    apiFetch<{ profile: Profile }>("/api/profile", {
      method: "PUT",
      body: JSON.stringify(profile),
    }),

  importResume: (body: { filename: string; content_base64: string; use_ai: boolean }) =>
    apiFetch<ResumeImportResponse>("/api/profile/import", {
      method: "POST",
      timeoutMs: 90000,
      body: JSON.stringify(body),
    }),

  getSettings: () => apiFetch<{ settings: PublicSettings }>("/api/settings"),

  /** Modelos do Gemini disponíveis na conta (agy CLI); o back-end cai no fallback se a CLI falhar. */
  getAgyModels: () =>
    apiFetch<AgyModelsResponse>("/api/ai/providers/agy_cli/models", { timeoutMs: 20000 }),

  saveSettings: (payload: SettingsPayload) =>
    apiFetch<{ settings: PublicSettings }>("/api/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  testGemini: (payload: { gemini_api_key: string; gemini_model: string }) =>
    apiFetch<{ ok: boolean; model: string; models: GeminiModelInfo[] }>(
      "/api/settings/test-gemini",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),

  /** Estado dos provedores de IA (instalado, logado, plano). Cache de 60 s no back-end. */
  getAiProviders: () => apiFetch<AiProvidersResponse>("/api/ai/providers"),

  /** Testa um provedor com uma chamada curta (consome um pouco da cota da assinatura). */
  testAiProvider: (provider: string) =>
    apiFetch<AiProviderStatus>("/api/ai/providers/test", {
      method: "POST",
      body: JSON.stringify({ provider }),
      timeoutMs: 90000,
    }),

  /* Pacote de candidatura: gerado só no clique, uma vaga por vez. Nada é enviado a lugar nenhum. */
  getKit: (jobId: number) => apiFetch<{ kit: ApplicationKit | null }>(`/api/jobs/${jobId}/kit`),

  createKit: (jobId: number, payload: { mode: "local" | "ai"; overwrite_edits: boolean }) =>
    apiFetch<KitGenerateResponse>(`/api/jobs/${jobId}/kit`, {
      method: "POST",
      body: JSON.stringify(payload),
      timeoutMs: 120000,
    }),

  updateKit: (jobId: number, kit: ApplicationKit) =>
    apiFetch<{ kit: ApplicationKit }>(`/api/jobs/${jobId}/kit`, {
      method: "PUT",
      body: JSON.stringify(kit),
    }),

  deleteKit: (jobId: number) =>
    apiFetch<Record<string, never>>(`/api/jobs/${jobId}/kit`, { method: "DELETE" }),

  kitMarkdownUrl: (jobId: number) => `/api/jobs/${jobId}/kit.md`,

  kitDocxUrl: (jobId: number) => `/api/jobs/${jobId}/kit.docx`,

  kitPdfUrl: (jobId: number) => `/api/jobs/${jobId}/kit.pdf`,

  profileDocxUrl: () => "/api/profile/cv.docx",

  profilePdfUrl: () => "/api/profile/cv.pdf",

  /** Termômetro ATS determinístico offline (Fase 2). */
  getJobAts: (jobId: number) => apiFetch<{ ats: AtsReport }>(`/api/jobs/${jobId}/ats`),

  /** Avalia rascunho de CV em memória sem gravar no banco (X-Karreira-Request: 1). */
  evaluateJobAts: (jobId: number, cv?: ApplicationKit["cv"]) =>
    apiFetch<{ ats: AtsReport }>(`/api/jobs/${jobId}/ats`, {
      method: "POST",
      body: JSON.stringify(cv ? { cv } : {}),
    }),

  resetAllData: () =>
    apiFetch<{
      ok: boolean;
      deleted: { jobs: number; kits: number; runs: number };
      profile: Profile;
    }>("/api/reset", {
      method: "POST",
      body: JSON.stringify({ confirm: true }),
    }),
};
