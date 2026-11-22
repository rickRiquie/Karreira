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
