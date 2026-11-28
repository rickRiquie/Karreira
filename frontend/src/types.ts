export type JobStatus = "nova" | "salva" | "aplicada" | "entrevista" | "ignorada";

export type TabKey = "jobs" | "runs" | "profile" | "settings";

export type SalarySource = "reported" | "gemini" | "ai" | "local_radar" | "local_benchmark";
export type SalaryCurrency = "BRL" | "USD" | "EUR";
export type SalaryRegime = "clt" | "pj" | "estagio" | "nao_informado";

export interface SalaryInfo {
  source: SalarySource;
  source_label: string;
  is_estimate: boolean;
  currency: SalaryCurrency;
  period: "monthly";
  min: number | null;
  max: number | null;
  display: string;
  regime: SalaryRegime;
  regime_label: string;
  sample_size: number;
  explanation: string;
  /** Só quando source === "ai": qual provedor gerou a estimativa. */
  ai_provider?: AiProviderId;
}

export interface Job {
  id: number;
  fingerprint: string;
  source: string;
  title: string;
  company: string;
  url: string;
  location: string;
  modality: string;
  seniority: string;
  salary: string;
  salary_info?: SalaryInfo | null;
  description: string;
  tags: string[];
  match_score: number;
  analysis_source: string;
  /** "Heurística" | "Gemini" | "Claude" | "Codex"… calculado pelo back-end na leitura. */
  analysis_label?: string;
  ai_summary: string;
  ai_strengths: string[];
  ai_gaps: string[];
  ai_cv_tips: string[];
  ai_pitch: string;
  status: JobStatus;
  position?: number;
  notes: string;
  published_at: string;
  created_at: string;
  updated_at: string;
  track: string;
}

export interface TrackInfo {
  id: string;
  name: string;
  description: string;
}

export interface Stats {
  total: number;
  high_match: number;
  gemini_analyzed: number;
  heuristic_only: number;
  by_status: Record<JobStatus, number>;
}

export interface HealthResponse {
  ok: boolean;
  gemini_configured: boolean;
  gemini_model: string;
  ai_provider?: AiProviderId;
  ai_active?: boolean;
  ai_label?: string;
}

export interface SearchRun {
  id: number;
  started_at: string;
  finished_at: string;
  sources: string[];
  status: string;
  total_fetched: number;
  filtered_out: number;
  new_jobs: number;
  updated_jobs: number;
  ai_analyzed: number;
  errors: string[];
}

export interface SearchStatusResponse {
  search: {
    running: boolean;
    started_at: string;
    last_result: {
      run_id: number;
      status: string;
      sources: string[];
      total_fetched: number;
      filtered_out: number;
      new_jobs: number;
      updated_jobs: number;
      ai_analyzed: number;
      errors: string[];
    } | null;
    last_error: string;
  };
  last_run: SearchRun | null;
  stats: Stats;
}

export interface ProfilePreferences {
  allow_remote_brazil?: boolean;
  allowed_local_cities?: string[];
  allowed_local_states?: string[];
  accept_hybrid_in_allowed_cities?: boolean;
  accept_onsite_in_allowed_cities?: boolean;
  preferred_seniority?: string[];
  exclude_seniority?: string[];
  tracks?: string[];
  target_levels?: string[];
  allow_remote_international?: boolean;
  max_required_years?: number;
  search_queries?: string[];
  enabled_sources?: string[];
  min_keyword_score?: number;
}

export interface Profile {
  name: string;
  location: string;
  target_role: string;
  summary: string;
  core_skills: string[];
  differentials: string[];
  experience?: Array<{
    role: string;
    company: string;
    period: string;
    highlights: string[];
  }>;
  languages?: Record<string, string>;
  preferences: ProfilePreferences;
}

export interface ResumeProposal {
  name: string;
  target_role: string;
  location: string;
  summary: string;
  core_skills: string[];
  differentials: string[];
  languages: Record<string, string>;
  experience: NonNullable<Profile["experience"]>;
  tracks: string[];
  target_levels: string[];
}

export interface ResumeImportResponse {
  proposal: ResumeProposal;
  source: "gemini" | "local";
  warnings: string[];
}

export interface PublicSettings {
  gemini_configured: boolean;
  gemini_api_key_masked: string;
  gemini_model: string;
  github_configured: boolean;
  github_token_masked: string;
  host: string;
  port: number;
  max_ai_analyses_per_run: number;
  /* Multi-provedor (arquitetura-ia-multiprovedor.md §6): opcionais para funcionar com back-end antigo. */
  ai_provider?: AiProviderId;
  claude_model?: ClaudeModel | string;
  ai_cli_max_analyses_per_run?: number;
  ai_cli_min_local_score?: number;
}

export type AiProviderId = "local" | "gemini_api" | "claude_cli" | "codex_cli" | "gemini_cli";
export type ClaudeModel = "haiku" | "sonnet" | "opus";
export type AiProviderState =
  | "ready"
  | "not_installed"
  | "not_logged_in"
  | "needs_key"
  | "quota_exhausted"
  | "unavailable"
  | "unknown";

/** Estado de um provedor (GET /api/ai/providers e POST /api/ai/providers/test). Nunca traz e-mail/org. */
export interface AiProviderStatus {
  id: AiProviderId;
  label: string;
  kind: "api" | "cli";
  state: AiProviderState;
  installed?: boolean;
  version?: string;
  logged_in?: boolean;
  plan?: string;
  quota_blocked_until?: string | null;
  last_error?: string;
  checked_at?: string;
  capabilities?: string[];
  install_hint?: string;
  login_hint?: string;
}

export interface AiProvidersResponse {
  active: AiProviderId;
  providers: AiProviderStatus[];
}

export interface SettingsPayload {
  gemini_api_key?: string;
  gemini_model?: string;
  github_token?: string;
  max_ai_analyses_per_run?: number;
  clear_gemini_key?: boolean;
  ai_provider?: AiProviderId;
  claude_model?: string;
  ai_cli_max_analyses_per_run?: number;
  ai_cli_min_local_score?: number;
}

export interface GeminiModelInfo {
  name: string;
  display_name: string;
  description: string;
}

export interface ToastMessage {
  id: number;
  text: string;
  type: "info" | "success" | "error";
  action?: {
    label: string;
    onClick: () => void;
  };
}
