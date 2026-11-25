export type JobStatus = "nova" | "salva" | "aplicada" | "entrevista" | "ignorada";

export type TabKey = "jobs" | "runs" | "profile" | "settings";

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
  description: string;
  tags: string[];
  match_score: number;
  analysis_source: string;
  ai_summary: string;
  ai_strengths: string[];
  ai_gaps: string[];
  ai_cv_tips: string[];
  ai_pitch: string;
  status: JobStatus;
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
