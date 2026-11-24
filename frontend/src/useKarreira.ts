import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { DIRECT_SEARCH_SOURCES } from "./utils";
import type {
  HealthResponse,
  Job,
  JobStatus,
  Profile,
  PublicSettings,
  SearchRun,
  Stats,
  TabKey,
  ToastMessage,
  TrackInfo,
} from "./types";

export type ViewMode = "split" | "grid" | "kanban";

const VIEW_STORAGE_KEY = "karreira_view_mode";

function readViewMode(): ViewMode {
  try {
    const val = localStorage.getItem(VIEW_STORAGE_KEY);
    return val === "split" || val === "grid" || val === "kanban" ? val : "split";
  } catch {
    return "split";
  }
}

function saveViewMode(mode: ViewMode): void {
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, mode);
  } catch {
    // Armazenamento indisponível em navegação restrita
  }
}

/** Estado e ações do painel (dados da API), separados da parte visual. */
export function useKarreira() {
  const [activeTab, setActiveTab] = useState<TabKey>("jobs");
  const [viewMode, setViewModeState] = useState<ViewMode>(readViewMode);
  const [cmdOpen, setCmdOpen] = useState(false);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [runs, setRuns] = useState<SearchRun[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [settings, setSettings] = useState<PublicSettings | null>(null);

  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const [activeStatus, setActiveStatus] = useState("");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [modality, setModality] = useState("");
  const [source, setSource] = useState("");
  const [track, setTrack] = useState("");
  const [tracks, setTracks] = useState<TrackInfo[]>([]);
  const [minScore, setMinScore] = useState(0);
  const [sort, setSort] = useState("score");

  const [enabledSources, setEnabledSources] = useState<string[]>([...DIRECT_SEARCH_SOURCES]);
  const [useAiOnSearch, setUseAiOnSearch] = useState(false);
  const [searchRunning, setSearchRunning] = useState(false);
  const [searchStartedAt, setSearchStartedAt] = useState<number | null>(null);

  const [analyzingJobId, setAnalyzingJobId] = useState<number | null>(null);
  const [detailFeedback, setDetailFeedback] = useState<{
    text: string;
    type: "success" | "error";
  } | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [importResumeSeq, setImportResumeSeq] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pollTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const setViewMode = useCallback((mode: ViewMode) => {
    setViewModeState(mode);
    saveViewMode(mode);
    setDetailOpen(false);
    if (mode === "kanban") {
      setActiveStatus("");
    }
  }, []);

  const pushToast = useCallback((text: string, type: ToastMessage["type"] = "info") => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, text, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 240);
    return () => window.clearTimeout(timer);
  }, [query]);

  const loadHealth = useCallback(async () => {
    const data = await api.health();
    setHealth(data);
    const configured = Boolean(data.gemini_configured);
    setEnabledSources(
      configured ? [...DIRECT_SEARCH_SOURCES, "gemini_search"] : [...DIRECT_SEARCH_SOURCES]
    );
    setUseAiOnSearch(configured);
  }, []);

  const loadJobs = useCallback(async () => {
    const data = await api.listJobs({
      status: activeStatus || undefined,
      modality: modality || undefined,
      source: source || undefined,
      minScore,
      query: debouncedQuery,
      sort,
      track: track || undefined,
    });
    setJobs(data.jobs);
    setStats(data.stats);
  }, [activeStatus, modality, source, track, minScore, debouncedQuery, sort]);

  const loadRuns = useCallback(async () => {
    const data = await api.listRuns();
    setRuns(data.runs);
  }, []);

  const loadProfile = useCallback(async () => {
    const data = await api.getProfile();
    setProfile(data.profile);
  }, []);

  const loadTracks = useCallback(async () => {
    const data = await api.listTracks();
    setTracks(data.tracks);
  }, []);

  const loadSettings = useCallback(async () => {
    const data = await api.getSettings();
    setSettings(data.settings);
  }, []);

  useEffect(() => {
    Promise.all([loadHealth(), loadRuns(), loadProfile(), loadSettings(), loadTracks()]).catch((err) => {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    });
  }, [loadHealth, loadRuns, loadProfile, loadSettings, loadTracks, pushToast]);

  const trackNames = Object.fromEntries(tracks.map((t) => [t.id, t.name]));
  const profileTrackIds = profile?.preferences?.tracks || [];
  const trackOptions = tracks.filter((t) => profileTrackIds.includes(t.id));

  useEffect(() => {
    loadJobs().catch((err) => {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    });
  }, [loadJobs, pushToast]);

  // Mantém uma vaga selecionada no desktop quando a lista atualiza
  useEffect(() => {
    if (jobs.length === 0) {
      setSelectedJobId(null);
      setSelectedJob(null);
      return;
    }
    const current = jobs.find((j) => j.id === selectedJobId);
    if (current) {
      setSelectedJob(current);
      return;
    }
    const isDesktop =
      typeof window.matchMedia === "function" && window.matchMedia("(min-width: 1024px)").matches;
    if (isDesktop) {
      setSelectedJobId(jobs[0].id);
      setSelectedJob(jobs[0]);
    } else {
      setSelectedJobId(null);
      setSelectedJob(null);
    }
  }, [jobs, selectedJobId]);

  const handleSelectJob = useCallback(
    async (jobId: number) => {
      setSelectedJobId(jobId);
      setDetailFeedback(null);
      const localMatch = jobs.find((j) => j.id === jobId) || null;
      if (localMatch) setSelectedJob(localMatch);
      setDetailOpen(true);
      try {
        const res = await api.getJob(jobId);
        setSelectedJob(res.job);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : String(err), "error");
      }
    },
    [jobs, pushToast]
  );

  // Navegação por teclado (⌘K / / para Command Palette, Escape para fechar, ↑/↓ na lista)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || "";
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
        return;
      }

      if (e.key === "/" && !inInput) {
        e.preventDefault();
        setCmdOpen(true);
        return;
      }

      if (e.key === "Escape") {
        setCmdOpen(false);
        setManualModalOpen(false);
        setDetailOpen(false);
        return;
      }

      if (inInput || cmdOpen || manualModalOpen || activeTab !== "jobs" || jobs.length === 0) return;

      if (
        e.key === "ArrowDown" ||
        e.key === "ArrowUp" ||
        e.key === "ArrowRight" ||
        e.key === "ArrowLeft"
      ) {
        e.preventDefault();
        const forward = e.key === "ArrowDown" || e.key === "ArrowRight";
        const curIdx = jobs.findIndex((j) => j.id === selectedJobId);
        const nextIdx =
          curIdx === -1
            ? 0
            : forward
              ? Math.min(jobs.length - 1, curIdx + 1)
              : Math.max(0, curIdx - 1);
        handleSelectJob(jobs[nextIdx].id);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [activeTab, jobs, selectedJobId, cmdOpen, manualModalOpen, handleSelectJob]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
      }
    };
  }, []);

  const startPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
    }
    pollTimerRef.current = window.setInterval(async () => {
      try {
        const res = await api.searchStatus();
        if (res.search.running) return;
        if (pollTimerRef.current !== null) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setSearchRunning(false);
        setSearchStartedAt(null);
        if (res.search.last_error) {
          pushToast(`Erro na busca: ${res.search.last_error}`, "error");
        } else if (res.search.last_result) {
          const r = res.search.last_result;
          pushToast(
            `Busca concluída: ${r.new_jobs} novas, ${r.updated_jobs} atualizadas, ${r.ai_analyzed} analisadas.`,
            "success"
          );
          if (r.errors.length > 0) {
            pushToast(`Aviso: ${r.errors[0]}`, "error");
          }
        }
        await Promise.all([loadJobs(), loadRuns()]);
      } catch (err) {
        if (pollTimerRef.current !== null) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setSearchRunning(false);
        setSearchStartedAt(null);
        pushToast(err instanceof Error ? err.message : String(err), "error");
      }
    }, 1200);
  }, [loadJobs, loadRuns, pushToast]);

  useEffect(() => {
    api
      .searchStatus()
      .then((res) => {
        if (!res.search.running) return;
        const parsed = Date.parse(res.search.started_at);
        setSearchStartedAt(Number.isFinite(parsed) ? parsed : Date.now());
        setSearchRunning(true);
        startPolling();
      })
      .catch(() => {
        // Ignora caso o servidor ainda esteja inicializando
      });
  }, [startPolling]);

  const handleStartSearch = async () => {
    if (enabledSources.length === 0) {
      pushToast("Selecione ao menos uma fonte de busca.", "error");
      return;
    }
    setActiveTab("runs");
    setSearchStartedAt(Date.now());
    setSearchRunning(true);
    try {
      await api.startSearch(enabledSources, useAiOnSearch);
      startPolling();
    } catch (err) {
      setSearchRunning(false);
      setSearchStartedAt(null);
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleChangeJobStatus = async (jobId: number, status: JobStatus) => {
    try {
      const res = await api.patchJob(jobId, { status });
      setStats(res.stats);
      setSelectedJob(res.job);
      await loadJobs();
      pushToast("Status atualizado.", "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveNotes = async (jobId: number, notes: string) => {
    try {
      const res = await api.patchJob(jobId, { notes });
      setStats(res.stats);
      setSelectedJob(res.job);
      await loadJobs();
      pushToast("Anotações salvas.", "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleAnalyzeAi = async (jobId: number) => {
    setAnalyzingJobId(jobId);
    setDetailFeedback(null);
    try {
      const res = await api.analyzeJob(jobId);
      setSelectedJob(res.job);
      setStats(res.stats);
      await loadJobs();
      setDetailFeedback({ text: "Análise Gemini concluída com sucesso.", type: "success" });
      pushToast("Análise Gemini concluída.", "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setDetailFeedback({ text: `Erro ao analisar com Gemini: ${msg}`, type: "error" });
      pushToast(msg, "error");
    } finally {
      setAnalyzingJobId(null);
    }
  };

  const handleDeleteJob = async (jobId: number) => {
    try {
      const res = await api.deleteJob(jobId);
      setStats(res.stats);
      setDetailOpen(false);
      setSelectedJobId(null);
      await loadJobs();
      pushToast("Vaga removida.", "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handlePruneJobs = async () => {
    try {
      const res = await api.pruneJobs();
      setStats(res.stats);
      await loadJobs();
      pushToast(
        `Limpeza concluída: ${res.removed} vaga(s) fora do perfil removida(s).`,
        "success"
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleManualSubmit = async (payload: {
    title: string;
    company: string;
    url: string;
    location: string;
    modality: string;
    seniority: string;
    description: string;
    run_ai: boolean;
  }) => {
    try {
      const res = await api.addManualJob(payload);
      setManualModalOpen(false);
      setActiveTab("jobs");
      await loadJobs();
      setSelectedJobId(res.job.id);
      setSelectedJob(res.job);
      setDetailOpen(true);
      if (res.ai_error) {
        pushToast(`Vaga salva (heurística). Aviso Gemini: ${res.ai_error}`, "error");
      } else {
        pushToast("Vaga adicionada e analisada!", "success");
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveProfile = async (nextProfile: Profile) => {
    try {
      const res = await api.saveProfile(nextProfile);
      setProfile(res.profile);
      pushToast("Perfil salvo com sucesso.", "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveProfileAndSearch = async (nextProfile: Profile) => {
    try {
      const res = await api.saveProfile(nextProfile);
      setProfile(res.profile);
      pushToast("Perfil salvo. Iniciando busca...", "success");
      try {
        const pruned = await api.pruneJobs();
        setStats(pruned.stats);
        await loadJobs();
      } catch {
        // Limpeza opcional antes da nova busca
      }
      await handleStartSearch();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      pushToast(msg, "error");
      throw err;
    }
  };

  const openResumeImport = useCallback(() => {
    setActiveTab("profile");
    setImportResumeSeq((n) => n + 1);
  }, []);

  const clearResumeImport = useCallback(() => {
    setImportResumeSeq(0);
  }, []);

  const handleSaveSettings = async (payload: {
    gemini_api_key?: string;
    gemini_model?: string;
    github_token?: string;
    max_ai_analyses_per_run?: number;
  }) => {
    try {
      await api.saveSettings(payload);
      await Promise.all([loadSettings(), loadHealth()]);
      pushToast("Configurações salvas em .env.", "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleClearGemini = async () => {
    try {
      await api.saveSettings({ clear_gemini_key: true });
      await Promise.all([loadSettings(), loadHealth()]);
      pushToast("Chave Gemini removida.", "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const toggleSource = (src: string) => {
    setEnabledSources((prev) =>
      prev.includes(src) ? prev.filter((item) => item !== src) : [...prev, src]
    );
  };

  return {
    activeTab,
    setActiveTab,
    viewMode,
    setViewMode,
    cmdOpen,
    setCmdOpen,
    health,
    jobs,
    stats,
    runs,
    profile,
    settings,
    selectedJobId,
    selectedJob,
    detailOpen,
    setDetailOpen,
    activeStatus,
    setActiveStatus,
    query,
    setQuery,
    modality,
    setModality,
    source,
    setSource,
    track,
    setTrack,
    tracks,
    minScore,
    setMinScore,
    sort,
    setSort,
    enabledSources,
    toggleSource,
    useAiOnSearch,
    setUseAiOnSearch,
    searchRunning,
    searchStartedAt,
    analyzingJobId,
    detailFeedback,
    manualModalOpen,
    setManualModalOpen,
    importResumeSeq,
    openResumeImport,
    clearResumeImport,
    toasts,
    searchInputRef,
    trackNames,
    trackOptions,
    loadRuns,
    handleSelectJob,
    handleStartSearch,
    handleChangeJobStatus,
    handleSaveNotes,
    handleAnalyzeAi,
    handleDeleteJob,
    handlePruneJobs,
    handleManualSubmit,
    handleSaveProfile,
    handleSaveProfileAndSearch,
    handleSaveSettings,
    handleClearGemini,
    pushToast,
  };
}

export type KarreiraState = ReturnType<typeof useKarreira>;
