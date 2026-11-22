import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion, useScroll, useTransform } from "framer-motion";
import { api } from "./api";
import { nextThemeChoice, useTheme } from "./theme";
import { CommandBar, type JobsViewMode } from "./components/CommandBar";
import { JobsView } from "./components/JobsView";
import { ManualJobModal } from "./components/ManualJobModal";
import { ProfileView } from "./components/ProfileView";
import { RunsView } from "./components/RunsView";
import { SearchProgress } from "./components/SearchProgress";
import { SettingsView } from "./components/SettingsView";
import { SidebarRail } from "./components/SidebarRail";
import { ToastStack } from "./components/ToastStack";
import type {
  HealthResponse,
  Job,
  JobStatus,
  Profile,
  PublicSettings,
  SearchRun,
  Stats,
  TabKey,
  TrackInfo,
  ToastMessage,
} from "./types";

export function App() {
  const { choice: themeChoice, resolved: theme, setChoice: setThemeChoice } = useTheme();

  const [activeTab, setActiveTab] = useState<TabKey>("jobs");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [runs, setRuns] = useState<SearchRun[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [settings, setSettings] = useState<PublicSettings | null>(null);

  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [viewMode, setViewMode] = useState<JobsViewMode>("grid");
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const [activeStatus, setActiveStatus] = useState("");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [modality, setModality] = useState("");
  const [source, setSource] = useState("");
  const [track, setTrack] = useState("");
  const [tracks, setTracks] = useState<TrackInfo[]>([]);
  const [minScore, setMinScore] = useState(0);
  const [sort, setSort] = useState("score");

  const [enabledSources, setEnabledSources] = useState<string[]>([
    "linkedin",
    "programathor",
    "vagas_com",
    "gupy",
    "github",
  ]);
  const [useAiOnSearch, setUseAiOnSearch] = useState(false);
  const [searchRunning, setSearchRunning] = useState(false);

  const [analyzingJobId, setAnalyzingJobId] = useState<number | null>(null);
  const [detailFeedback, setDetailFeedback] = useState<{
    text: string;
    type: "success" | "error";
  } | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pollTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const { scrollY } = useScroll();
  const isoGridY = useTransform(scrollY, [0, 1200], [0, -72]);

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
    setEnabledSources(["linkedin", "programathor", "vagas_com", "gupy", "github"]);
    setUseAiOnSearch(Boolean(data.gemini_configured));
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
    const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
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
      setInspectorOpen(true);
      try {
        const res = await api.getJob(jobId);
        setSelectedJob(res.job);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : String(err), "error");
      }
    },
    [jobs, pushToast]
  );

  // Navegação por teclado (↑ / ↓ / ← / →, Escape e Cmd/Ctrl+K / / para busca)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || "";
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setActiveTab("jobs");
        window.setTimeout(() => searchInputRef.current?.focus(), 40);
        return;
      }

      if (e.key === "/" && !inInput) {
        e.preventDefault();
        setActiveTab("jobs");
        window.setTimeout(() => searchInputRef.current?.focus(), 40);
        return;
      }

      if (e.key === "Escape") {
        setManualModalOpen(false);
        setInspectorOpen(false);
        return;
      }

      if (inInput || activeTab !== "jobs" || jobs.length === 0) return;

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
  }, [activeTab, jobs, selectedJobId, handleSelectJob]);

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
        pushToast(err instanceof Error ? err.message : String(err), "error");
      }
    }, 1200);
  }, [loadJobs, loadRuns, pushToast]);

  const handleStartSearch = async () => {
    if (enabledSources.length === 0) {
      pushToast("Selecione ao menos uma fonte de busca.", "error");
      return;
    }
    setActiveTab("runs");
    setSearchRunning(true);
    try {
      await api.startSearch(enabledSources, useAiOnSearch);
      startPolling();
    } catch (err) {
      setSearchRunning(false);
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
      setInspectorOpen(false);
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
      setInspectorOpen(true);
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

  const highMatchRatio =
    stats && stats.total > 0 ? Math.round((stats.high_match / stats.total) * 100) : 0;

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-screen">
        <div className="ambient-bg" aria-hidden="true" />
        <motion.div
          className="iso-grid-plane"
          style={{ y: isoGridY }}
          aria-hidden="true"
        />

        {/* 2-Zone Spatial Studio Frame */}
        <div className="relative z-10 max-w-[1600px] mx-auto px-3 sm:px-6 py-4 flex flex-col lg:flex-row gap-5 items-start">
          <SidebarRail
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            newJobsCount={stats?.by_status?.nova ?? 0}
            highMatchRatio={highMatchRatio}
            profile={profile}
            health={health}
            theme={theme}
            themeChoice={themeChoice}
            onToggleTheme={() => setThemeChoice(nextThemeChoice(themeChoice))}
            searchRunning={searchRunning}
            onStartSearch={handleStartSearch}
            onOpenManual={() => setManualModalOpen(true)}
            onGoToSettings={() => setActiveTab("settings")}
          />

          <div className="flex-1 min-w-0 w-full flex flex-col gap-5 pb-24 lg:pb-12">
            <CommandBar
              activeTab={activeTab}
              onSelectTab={setActiveTab}
              searchQuery={query}
              onSearchQueryChange={setQuery}
              searchInputRef={searchInputRef}
              viewMode={viewMode}
              onViewModeChange={(nextMode) => {
                setViewMode(nextMode);
                if (nextMode === "split") setInspectorOpen(false);
              }}
              onOpenManual={() => setManualModalOpen(true)}
            />

            <main className="w-full flex-1">
              <AnimatePresence mode="wait">
                {activeTab === "jobs" && (
                  <motion.div
                    key="jobs"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <JobsView
                      jobs={jobs}
                      stats={stats}
                      profile={profile}
                      viewMode={viewMode}
                      selectedJob={selectedJob}
                      selectedJobId={selectedJobId}
                      inspectorOpen={inspectorOpen}
                      onCloseInspector={() => setInspectorOpen(false)}
                      onSelectJob={handleSelectJob}
                      activeStatus={activeStatus}
                      onStatusFilterChange={setActiveStatus}
                      query={query}
                      onQueryChange={setQuery}
                      modality={modality}
                      onModalityChange={setModality}
                      source={source}
                      onSourceChange={setSource}
                      track={track}
                      onTrackChange={setTrack}
                      trackOptions={trackOptions}
                      trackNames={trackNames}
                      minScore={minScore}
                      onMinScoreChange={setMinScore}
                      sort={sort}
                      onSortChange={setSort}
                      enabledSources={enabledSources}
                      onToggleSource={toggleSource}
                      useAiOnSearch={useAiOnSearch}
                      onToggleUseAiOnSearch={setUseAiOnSearch}
                      searchRunning={searchRunning}
                      onStartSearch={handleStartSearch}
                      onGoToSettings={() => setActiveTab("settings")}
                      onGoToProfile={() => setActiveTab("profile")}
                      onChangeJobStatus={handleChangeJobStatus}
                      onSaveNotes={handleSaveNotes}
                      onAnalyzeAi={handleAnalyzeAi}
                      onDeleteJob={handleDeleteJob}
                      onPruneJobs={handlePruneJobs}
                      analyzingJobId={analyzingJobId}
                      detailFeedback={detailFeedback}
                    />
                  </motion.div>
                )}

                {activeTab === "runs" && (
                  <motion.div
                    key="runs"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <div className="flex flex-col gap-5">
                      <SearchProgress
                        running={searchRunning}
                        sources={enabledSources}
                        lastRun={runs[0] ?? null}
                        onBack={() => setActiveTab("jobs")}
                      />
                      <RunsView runs={runs} onRefresh={loadRuns} />
                    </div>
                  </motion.div>
                )}

                {activeTab === "profile" && (
                  <motion.div
                    key="profile"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <ProfileView profile={profile} tracks={tracks} onSave={handleSaveProfile} />
                  </motion.div>
                )}

                {activeTab === "settings" && (
                  <motion.div
                    key="settings"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <SettingsView
                      settings={settings}
                      onSave={handleSaveSettings}
                      onTestGemini={async (key, model) => {
                        const res = await api.testGemini({ gemini_api_key: key, gemini_model: model });
                        pushToast("Conexão Gemini validada!", "success");
                        return res.models;
                      }}
                      onClearGeminiKey={handleClearGemini}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </main>
          </div>
        </div>

        <ManualJobModal
          open={manualModalOpen}
          geminiConfigured={Boolean(health?.gemini_configured)}
          onClose={() => setManualModalOpen(false)}
          onSubmit={handleManualSubmit}
        />

        <ToastStack toasts={toasts} />
      </div>
    </MotionConfig>
  );
}

export default App;
