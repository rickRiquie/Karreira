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

export type RedFlagSeverity = "attention" | "strong";
export type RedFlagEvidenceField = "description" | "title" | "salary" | "published_at" | "tags" | "history";
export interface RedFlagEvidence {
  field: RedFlagEvidenceField;
  text: string;
  match_start: number | null;
  match_end: number | null;
}
export interface RedFlag {
  id: string;
  severity: RedFlagSeverity;
  label: string;
  message: string;
  evidence: RedFlagEvidence;
  origin: "local" | "ai";
  ai_provider?: AiProviderId;
}
export interface RedFlagSummary {
  version: 1;
  count: number;
  strong_count: number;
  level: "none" | RedFlagSeverity;
  items: RedFlag[];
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
  /** Subconjunto de `tags` que o perfil cobre, calculado pelo back-end com a mesma regra da nota. */
  profile_tags?: string[];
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
  /** Vaga já tem pacote de candidatura salvo (botão "Abrir pacote"). */
  has_kit?: boolean;
  /** Sinais de alerta locais (Fase A). Ausente/nulo (back-end antigo ou falha): a UI não mostra nada. */
  red_flags?: RedFlagSummary | null;
  /** Fase B (fora deste ciclo): sempre [] na Fase A. */
  ai_red_flags?: RedFlag[];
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
    /** Cancelamento pedido e ainda em curso (back-end novo; ausente em versões antigas). */
    cancelling?: boolean;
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
      /** A busca terminou porque a pessoa cancelou. */
      cancelled?: boolean;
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

export interface ProfileContact {
  email?: string;
  phone?: string;
  linkedin?: string;
  github?: string;
  portfolio?: string;
  [key: string]: string | undefined;
}

export interface ProfileEducationItem {
  course: string;
  institution: string;
  period: string;
  status?: string;
}

export interface ProfileCertificationItem {
  name: string;
  issuer: string;
  year: string;
}

export type ProfileEducationEntry = ProfileEducationItem | string | Record<string, unknown>;
export type ProfileCertificationEntry = ProfileCertificationItem | string | Record<string, unknown>;

export interface Profile {
  name: string;
  location: string;
  target_role: string;
  summary: string;
  core_skills: string[];
  differentials: string[];
  contact?: ProfileContact;
  experience?: Array<{
    role: string;
    company: string;
    period: string;
    highlights: string[];
  }>;
  education?: ProfileEducationEntry[];
  certifications?: ProfileCertificationEntry[];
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
  /** Formação lida do currículo (back-end novo; ausente em versões antigas). */
  education?: ProfileEducationItem[];
  /** Certificações lidas do currículo (back-end novo; ausente em versões antigas). */
  certifications?: ProfileCertificationItem[];
  tracks: string[];
  target_levels: string[];
}

export interface AgyModelOption {
  id: string;
  label: string;
}

export interface AgyModelsResponse {
  models: AgyModelOption[];
  source: "cli" | "fallback";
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
  /* Multi-provedor (arquitetura-ia-multiprovedor.md §6 e arquitetura-provedores-ia-cli.md §4): opcionais para back-end antigo. */
  ai_provider?: AiProviderId;
  claude_model?: ClaudeModel | string;
  agy_model?: string;
  codex_model?: string;
  ai_cli_max_analyses_per_run?: number;
  ai_cli_min_local_score?: number;
}

export type AiProviderId = "local" | "gemini_api" | "claude_cli" | "agy_cli" | "codex_cli";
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
  notice?: string;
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
  agy_model?: string;
  codex_model?: string;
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

/* ---------- Pacote de candidatura (arquitetura-pacote-candidatura.md §3.4, §4.1, §4.2) ---------- */

export type KitOrigin = "profile" | "local" | "ai" | "user";

/** Trecho que a IA escreveu e o perfil não confirma (não bloqueia; o usuário revisa). */
export interface KitFlag {
  field_path: string;
  start: number;
  end: number;
  term: string;
  /** Grupo do termo (ex.: "lideranca"), informativo. */
  group?: string;
  message: string;
}

export interface KitField {
  text: string;
  origin: KitOrigin;
  edited: boolean;
  flags?: KitFlag[];
  /** Texto do perfil substituído; null quando é texto novo (mensagem, respostas). */
  original?: string | null;
  /** Índice do item no perfil (destaques). */
  profile_index?: number;
}

export interface KitExperience {
  profile_index?: number;
  role: string;
  company: string;
  period: string;
  highlights: KitField[];
}

export type KitAnswerId = "about_you" | "why_company" | "why_role" | "availability" | "salary" | "english";

export interface KitAnswer {
  id: KitAnswerId | string;
  question: string;
  answer: KitField;
  needs_input: boolean;
}

export interface KitSalarySuggestion {
  text: string;
  min: number | null;
  max: number | null;
  currency: string;
  regime: string;
  source: string;
  source_label: string;
  requires_confirmation: boolean;
}

export interface KitChecklistItem {
  requirement: string;
  status: "met" | "gap" | "check";
  evidence: string;
  origin: "local" | "ai";
}

export interface ApplicationKit {
  schema_version: number;
  job_id: number;
  source: "local" | "ai";
  ai_provider: string;
  ai_label: string;
  generated_at: string;
  updated_at: string;
  cv: {
    headline: KitField;
    summary: KitField;
    skills: string[];
    skills_original_order?: number[];
    experience: KitExperience[];
    experience_original_order?: number[];
    education: unknown[];
    certifications: unknown[];
    languages: Record<string, string>;
  };
  recruiter_message: KitField;
  answers: KitAnswer[];
  salary_suggestion: KitSalarySuggestion | null;
  checklist: KitChecklistItem[];
  warnings: string[];
  /** Aviso fixo vindo do back-end ("Revise antes de enviar: a IA pode exagerar."). */
  review_notice?: string;
}

export interface KitGenerateResponse {
  kit: ApplicationKit;
  warnings?: string[];
  ai_error_kind?: string;
}

/* ---------- Termômetro ATS determinístico (arquitetura-curriculo-ats.md §5.5) ---------- */

export type AtsKeywordDensity = "ideal" | "low" | "excessive";
export type AtsCheckStatus = "pass" | "warn" | "fail";

export interface AtsKeywordPresent {
  label: string;
  weight: number;
  in_title: boolean;
  job_occurrences: number;
  cv_count: number;
  density: AtsKeywordDensity;
}

export interface AtsKeywordMissingInProfile {
  label: string;
  weight: number;
  in_title: boolean;
  job_occurrences: number;
  profile_evidence: string;
  add_value: string;
}

export interface AtsKeywordGap {
  label: string;
  weight: number;
  in_title: boolean;
  job_occurrences: number;
}

export interface AtsCheckItem {
  id: string;
  label: string;
  status: AtsCheckStatus;
  detail: string;
}

export interface AtsReport {
  schema_version: number;
  cv_source: "kit" | "profile" | "draft" | string;
  score: number;
  score_basis: "full" | "structure_only";
  breakdown: {
    keyword_points: number | null;
    keyword_max: number;
    structure_points: number;
    structure_max: number;
  };
  stats: {
    word_count: number;
    estimated_pages: number;
    total_keywords: number;
    present_count: number;
    missing_in_profile_count: number;
    gap_count: number;
  };
  keywords: {
    present: AtsKeywordPresent[];
    missing_from_cv_in_profile: AtsKeywordMissingInProfile[];
    profile_gaps: AtsKeywordGap[];
  };
  checklist: AtsCheckItem[];
  recommended_metadata_keywords: string[];
}
