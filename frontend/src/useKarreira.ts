import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api, ApiError } from "./api";
import { NoteDrafts, type SaveNote } from "./noteDrafts";
import {
  analysisProviderLabel,
  applySourceChoices,
  chosenAiProvider,
  compareKanbanPosition,
  DEFAULT_SEARCH_SOURCES,
  ofProvider,
  providerShortLabel,
  searchDefaultsFromHealth,
  STATUS_LABELS,
} from "./utils";
import type {
  AiProviderId,
  AiProvidersResponse,
  HealthResponse,
  Job,
  JobStatus,
  Profile,
  PublicSettings,
  SettingsPayload,
  SearchRun,
  Stats,
  TabKey,
  ToastMessage,
  TrackInfo,
} from "./types";

export type ViewMode = "split" | "kanban";

const VIEW_STORAGE_KEY = "karreira_view_mode";

function readViewMode(): ViewMode {
  try {
    const val = localStorage.getItem(VIEW_STORAGE_KEY);
    return val === "kanban" ? "kanban" : "split";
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

const SOURCE_CHOICES_STORAGE_KEY = "karreira_source_choices";

/** Fontes que a pessoa ligou ou desligou na tela de busca, ex.: `{ linkedin: true }`. */
function readSourceChoices(): Record<string, boolean> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(SOURCE_CHOICES_STORAGE_KEY) ?? "{}");
    if (typeof saved !== "object" || saved === null || Array.isArray(saved)) return {};
    return Object.fromEntries(
      Object.entries(saved).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean")
    );
  } catch {
    return {};
  }
}

function saveSourceChoice(src: string, enabled: boolean): void {
  try {
    localStorage.setItem(
      SOURCE_CHOICES_STORAGE_KEY,
      JSON.stringify({ ...readSourceChoices(), [src]: enabled })
    );
  } catch {
    // Armazenamento indisponível em navegação restrita
  }
}

/** Aplica otimisticamente a nova etapa e ordem 1-based (`1, 2, 3...`) de uma coluna do Kanban em `jobs`. */
export function applyKanbanReorder(
  jobs: Job[],
  jobId: number,
  targetStatus: JobStatus,
  orderedIds: number[]
): Job[] {
  const posById = new Map<number, number>();
  orderedIds.forEach((id, idx) => posById.set(id, idx + 1));

  const byId = new Map(jobs.map((j) => [j.id, j]));
  const orderedTarget: Job[] = [];
  const seen = new Set<number>();

  for (const id of orderedIds) {
    const item = byId.get(id);
    if (!item) continue;
    seen.add(id);
    orderedTarget.push({
      ...item,
      status: id === jobId ? targetStatus : item.status,
      position: posById.get(id),
    });
  }

  let nextTrailingPos = orderedIds.length + 1;
  const remaining: Job[] = [];
  for (const item of jobs) {
    if (seen.has(item.id)) continue;
    if (item.id === jobId) {
      remaining.push({
        ...item,
        status: targetStatus,
        position: nextTrailingPos++,
      });
    } else if (item.status === targetStatus && item.position && item.position > 0) {
      remaining.push({
        ...item,
        position: nextTrailingPos++,
      });
    } else {
      remaining.push(item);
    }
  }

  return [...orderedTarget, ...remaining];
}

/** Mensagem de conclusão da busca sem penalizar o modo local com "0 lidas pela IA". */
/** Toast neutro de busca cancelada, com as vagas que já foram salvas. */
export function formatSearchCancelledToast(result: { new_jobs: number }): string {
  const n = Math.max(0, Number(result.new_jobs) || 0);
  if (n === 0) return "Busca cancelada. Nenhuma vaga nova foi salva.";
  return `Busca cancelada. ${n} ${n === 1 ? "vaga nova salva" : "vagas novas salvas"}.`;
}

export function formatSearchDoneToast(result: {
  new_jobs: number;
  updated_jobs: number;
  ai_analyzed: number;
}): string {
  if (result.ai_analyzed > 0) {
    return `Busca concluída: ${result.new_jobs} novas, ${result.updated_jobs} atualizadas, ${result.ai_analyzed} lidas pela IA.`;
  }
  return `Busca concluída: ${result.new_jobs} novas, ${result.updated_jobs} atualizadas (pontuação local).`;
}

/** Estado e ações do painel (dados da API), separados da parte visual. */
export const KIT_SENT_TOAST = "Vaga movida para Aplicadas · o pacote continua salvo nela";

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
  const [aiProviders, setAiProviders] = useState<AiProvidersResponse | null>(null);

  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  /* Vaga cuja ficha foi fechada com Esc na Lista do desktop: impede a seleção automática de reabrir a ficha. */
  const [dismissedJobId, setDismissedJobId] = useState<number | null>(null);
  /* Invalida respostas de getJob que chegam depois de trocar de vaga ou fechar a ficha. */
  const selectSeqRef = useRef(0);
  /* Só a lista pedida por último vale: uma resposta atrasada traria de volta dados antigos. */
  const loadSeqRef = useRef(0);
  /* Quantas vezes a anotação de cada vaga foi confirmada; detecta getJob respondido com a anotação antiga. */
  const notesVersionRef = useRef(new Map<number, number>());
  const saveNotesRef = useRef<SaveNote>(() => undefined);
  const [noteDrafts] = useState(() => new NoteDrafts((id, text, opts) => saveNotesRef.current(id, text, opts)));

  const [activeStatus, setActiveStatus] = useState("");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [modality, setModality] = useState("");
  const [source, setSource] = useState("");
  const [track, setTrack] = useState("");
  const [tracks, setTracks] = useState<TrackInfo[]>([]);
  const [minScore, setMinScore] = useState(0);
  /* Filtro de sessão (sem persistência), como minScore. */
  const [hideStrongFlags, setHideStrongFlags] = useState(false);
  const [hiddenByFlags, setHiddenByFlags] = useState(0);
  const [sort, setSort] = useState("score");

  const [enabledSources, setEnabledSources] = useState<string[]>(() =>
    applySourceChoices(DEFAULT_SEARCH_SOURCES, readSourceChoices())
  );
  const [useAiOnSearch, setUseAiOnSearch] = useState(false);
  const [searchRunning, setSearchRunning] = useState(false);
  const [searchCancelling, setSearchCancelling] = useState(false);
  const [searchStartedAt, setSearchStartedAt] = useState<number | null>(null);
  const [lastSearchError, setLastSearchError] = useState("");

  const [analyzingJobId, setAnalyzingJobId] = useState<number | null>(null);
  const [detailFeedback, setDetailFeedback] = useState<{
    text: string;
    type: "success" | "error";
  } | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [pruneDialogOpen, setPruneDialogOpen] = useState(false);
  const [importResumeSeq, setImportResumeSeq] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pollTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const setViewMode = useCallback((mode: ViewMode) => {
    setViewModeState(mode);
    saveViewMode(mode);
    setDetailOpen(false);
    setDismissedJobId(null);
    if (mode === "kanban") {
      setActiveStatus("");
    }
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (
      text: string,
      type: ToastMessage["type"] = "info",
      action?: ToastMessage["action"]
    ) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      // O mesmo erro já na tela é substituído (tempo renovado), sem empilhar cópias
      setToasts((prev) => [
        ...prev.filter((t) => !(type === "error" && !action && t.type === "error" && t.text === text)),
        { id, text, type, action },
      ]);
      const timeout = action || type === "error" ? 6500 : 4200;
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, timeout);
    },
    []
  );

  const clearFilters = useCallback(() => {
    setActiveStatus("");
    setMinScore(0);
    setHideStrongFlags(false);
    setModality("");
    setSource("");
    setTrack("");
    setQuery("");
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 220);
    return () => window.clearTimeout(timer);
  }, [query]);

  const loadHealth = useCallback(async () => {
    const data = await api.health();
    setHealth(data);
    const defaults = searchDefaultsFromHealth(data);
    setEnabledSources(applySourceChoices(defaults.sources, readSourceChoices()));
    setUseAiOnSearch(defaults.useAi);
  }, []);

  /* Só atualiza o estado da IA (selo do Shell, ficha), sem mexer nas fontes/toggle da busca. */
  const refreshHealth = useCallback(async () => {
    try {
      setHealth(await api.health());
    } catch {
      // mantém o último estado conhecido
    }
  }, []);

  const loadJobs = useCallback(async () => {
    const effectiveStatus = viewMode === "kanban" ? undefined : activeStatus || undefined;
    const effectiveSort = viewMode === "kanban" ? "manual" : sort;
    const seq = ++loadSeqRef.current;
    const data = await api.listJobs({
      status: effectiveStatus,
      modality: modality || undefined,
      source: source || undefined,
      minScore,
      query: debouncedQuery,
      sort: effectiveSort,
      track: track || undefined,
      hideStrongFlags,
    });
    if (seq !== loadSeqRef.current) return;
    setJobs(data.jobs);
    setStats(data.stats);
    setHiddenByFlags(hideStrongFlags ? Math.max(0, Number(data.hidden_by_flags) || 0) : 0);
  }, [viewMode, activeStatus, modality, source, track, minScore, hideStrongFlags, debouncedQuery, sort]);

  const loadJobsRef = useRef(loadJobs);
  loadJobsRef.current = loadJobs;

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

  /* Opcional: back-end antigo não tem /api/ai/providers; nesse caso a tela usa o modo legado. */
  const loadAiProviders = useCallback(async () => {
    try {
      setAiProviders(await api.getAiProviders());
    } catch {
      setAiProviders(null);
    }
  }, []);

  useEffect(() => {
    void loadAiProviders();
  }, [loadAiProviders]);

  const handleTestAiProvider = useCallback(
    async (provider: AiProviderId) => {
      const status = await api.testAiProvider(provider);
      const merge = (prev: AiProvidersResponse | null) =>
        prev
          ? {
              ...prev,
              providers: prev.providers.some((p) => p.id === status.id)
                ? prev.providers.map((p) => (p.id === status.id ? status : p))
                : [...prev.providers, status],
            }
          : prev;
      setAiProviders(merge);
      /* O teste pode revelar login expirado, cota ou erro: o selo do Shell precisa refletir já. */
      await Promise.all([refreshHealth(), loadAiProviders()]);
      setAiProviders(merge); // o resultado do teste (deep) vale sobre o cache de 60 s
      return status;
    },
    [refreshHealth, loadAiProviders]
  );

  useEffect(() => {
    Promise.all([loadHealth(), loadRuns(), loadProfile(), loadSettings(), loadTracks()]).catch((err) => {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    });
  }, [loadHealth, loadRuns, loadProfile, loadSettings, loadTracks, pushToast]);

  /* Provedor de IA ativo: /api/health novo traz ai_active/ai_label; no antigo, vale a chave Gemini. */
  const aiActive =
    typeof health?.ai_active === "boolean" ? health.ai_active : Boolean(health?.gemini_configured);
  const aiLabel = aiActive ? providerShortLabel(health?.ai_provider, health?.ai_label) || "Gemini" : "Local";
  /* Provedor escolhido mas indisponível (ex.: Codex não instalado): a UI mostra o nome e o motivo, não "Modo local". */
  const chosenAi = chosenAiProvider(health, aiProviders);
  const aiUnavailableName = !aiActive && chosenAi ? chosenAi.name : undefined;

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
    if (isDesktop && viewMode === "split" && dismissedJobId === null) {
      setSelectedJobId(jobs[0].id);
      setSelectedJob(jobs[0]);
    } else {
      setSelectedJobId(null);
      setSelectedJob(null);
    }
  }, [jobs, selectedJobId, viewMode, dismissedJobId]);

  /** Fecha a ficha da Lista no desktop (Esc) e mantém fechada até a pessoa escolher outra vaga. */
  const closeDetail = useCallback(() => {
    selectSeqRef.current += 1;
    setDismissedJobId(selectedJobId);
    setSelectedJobId(null);
    setSelectedJob(null);
    setDetailOpen(false);
  }, [selectedJobId]);

  const handleSelectJob = useCallback(
    async (jobId: number, opts?: { openDrawer?: boolean }) => {
      const seq = ++selectSeqRef.current;
      const notesVersion = notesVersionRef.current.get(jobId);
      setDismissedJobId(null);
      setSelectedJobId(jobId);
      setDetailFeedback(null);
      const localMatch = jobs.find((j) => j.id === jobId) || null;
      if (localMatch) setSelectedJob(localMatch);
      if (opts?.openDrawer ?? true) {
        setDetailOpen(true);
      }
      try {
        const res = await api.getJob(jobId);
        if (seq === selectSeqRef.current) {
          const notesStale = notesVersionRef.current.get(jobId) !== notesVersion;
          setSelectedJob((cur) =>
            notesStale && cur?.id === jobId ? { ...res.job, notes: cur.notes } : res.job
          );
        }
      } catch (err) {
        pushToast(err instanceof Error ? err.message : String(err), "error");
      }
    },
    [jobs, pushToast]
  );

  // Navegação por teclado (⌘K / Ctrl+K / / para Command Palette, ↑/↓ na lista em Split)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || "";
      const inField =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        Boolean(target?.isContentEditable);
      const inCompositeWidget = Boolean(
        target?.closest('[role="dialog"], [role="tablist"], [role="menu"], [role="listbox"]')
      );

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
        return;
      }

      if (e.key === "/" && !inField && !inCompositeWidget) {
        e.preventDefault();
        setCmdOpen(true);
        return;
      }

      if (
        inField ||
        inCompositeWidget ||
        cmdOpen ||
        manualModalOpen ||
        activeTab !== "jobs" ||
        viewMode !== "split" ||
        jobs.length === 0
      ) {
        return;
      }

      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const forward = e.key === "ArrowDown";
        const curIdx = jobs.findIndex((j) => j.id === (selectedJobId ?? dismissedJobId));
        const nextIdx =
          curIdx === -1
            ? 0
            : forward
              ? Math.min(jobs.length - 1, curIdx + 1)
              : Math.max(0, curIdx - 1);
        const isDesktop =
          typeof window.matchMedia === "function" &&
          window.matchMedia("(min-width: 1024px)").matches;
        void handleSelectJob(jobs[nextIdx].id, { openDrawer: !isDesktop });
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [activeTab, viewMode, jobs, selectedJobId, dismissedJobId, cmdOpen, manualModalOpen, handleSelectJob]);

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
        if (res.search.running) {
          if (res.search.cancelling) setSearchCancelling(true);
          return;
        }
        if (pollTimerRef.current !== null) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setSearchRunning(false);
        setSearchCancelling(false);
        setSearchStartedAt(null);
        if (res.search.last_result?.cancelled) {
          setLastSearchError("");
          pushToast(formatSearchCancelledToast(res.search.last_result), "info");
        } else if (res.search.last_error) {
          setLastSearchError(res.search.last_error);
          pushToast(`Erro na busca: ${res.search.last_error}`, "error");
        } else if (res.search.last_result) {
          setLastSearchError("");
          const r = res.search.last_result;
          pushToast(formatSearchDoneToast(r), "success");
          if (r.errors.length > 0) {
            const extra = r.errors.length > 1 ? ` (+${r.errors.length - 1} avisos no Radar)` : "";
            pushToast(`Aviso na coleta: ${r.errors[0]}${extra}`, "error");
          }
        }
        await Promise.all([loadJobs(), loadRuns()]);
      } catch (err) {
        if (pollTimerRef.current !== null) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setSearchRunning(false);
        setSearchCancelling(false);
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
        setSearchCancelling(Boolean(res.search.cancelling));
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
    setLastSearchError("");
    setSearchStartedAt(Date.now());
    setSearchRunning(true);
    setSearchCancelling(false);
    try {
      await api.startSearch(enabledSources, useAiOnSearch);
      startPolling();
    } catch (err) {
      setSearchRunning(false);
      setSearchStartedAt(null);
      const msg = err instanceof Error ? err.message : String(err);
      setLastSearchError(msg);
      pushToast(msg, "error");
    }
  };

  /**
   * Para a busca em andamento. Sem confirmação (dá para buscar de novo). O polling segue até
   * running=false e mostra o toast de cancelada; 409 = já tinha acabado, segue o fluxo normal.
   */
  const handleCancelSearch = async () => {
    if (!searchRunning || searchCancelling) return;
    setSearchCancelling(true);
    if (pollTimerRef.current === null) startPolling();
    try {
      await api.cancelSearch();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) return;
      setSearchCancelling(false);
      const msg = err instanceof Error ? err.message : String(err);
      pushToast(`Não consegui cancelar a busca: ${msg}`, "error");
    }
  };

  const applyOptimisticStatus = (
    jobId: number,
    nextStatus: JobStatus,
    prevStatus?: JobStatus
  ) => {
    setJobs((prev) =>
      prev.map((j) => (j.id === jobId ? { ...j, status: nextStatus } : j))
    );
    setSelectedJob((cur) =>
      cur?.id === jobId ? { ...cur, status: nextStatus } : cur
    );
    if (prevStatus && prevStatus !== nextStatus) {
      setStats((cur) => {
        if (!cur) return cur;
        return {
          ...cur,
          by_status: {
            ...cur.by_status,
            [prevStatus]: Math.max(0, (cur.by_status[prevStatus] ?? 0) - 1),
            [nextStatus]: (cur.by_status[nextStatus] ?? 0) + 1,
          },
        };
      });
    }
  };

  const handleChangeJobStatus = async (
    jobId: number,
    status: JobStatus,
    opts?: { successToast?: string }
  ) => {
    const prevJob =
      jobs.find((j) => j.id === jobId) ??
      (selectedJob?.id === jobId ? selectedJob : null);
    const previous = prevJob?.status;
    if (previous === status) return;
    const prevStats = stats;

    // Atualização otimista imediata para o FLIP do Kanban deslizar sem atraso
    applyOptimisticStatus(jobId, status, previous);

    try {
      const res = await api.patchJob(jobId, { status });
      setStats(res.stats);
      setSelectedJob((cur) => (cur?.id === jobId ? res.job : cur));
      setJobs((prev) => prev.map((j) => (j.id === jobId ? res.job : j)));
      if (viewMode !== "kanban") {
        await loadJobs();
      }

      if (status === "ignorada" && previous && previous !== "ignorada") {
        pushToast("Vaga marcada como ignorada.", "info", {
          label: "Desfazer",
          onClick: () => {
            const snapshotJob = res.job;
            const snapshotStats = res.stats;
            applyOptimisticStatus(jobId, previous, "ignorada");
            void api
              .patchJob(jobId, { status: previous })
              .then(async (restored) => {
                setStats(restored.stats);
                setSelectedJob((cur) => (cur?.id === jobId ? restored.job : cur));
                setJobs((prev) =>
                  prev.map((j) => (j.id === jobId ? restored.job : j))
                );
                if (viewMode !== "kanban") {
                  await loadJobs();
                }
              })
              .catch((undoErr) => {
                setJobs((prev) =>
                  prev.map((j) => (j.id === jobId ? snapshotJob : j))
                );
                setSelectedJob((cur) =>
                  cur?.id === jobId ? snapshotJob : cur
                );
                setStats(snapshotStats);
                pushToast(
                  undoErr instanceof Error ? undoErr.message : String(undoErr),
                  "error"
                );
              });
          },
        });
      } else {
        pushToast(opts?.successToast || `Etapa alterada para ${STATUS_LABELS[status]}.`, "success");
      }
    } catch (err) {
      if (prevJob) {
        setJobs((prev) => prev.map((j) => (j.id === jobId ? prevJob : j)));
        setSelectedJob((cur) => (cur?.id === jobId ? prevJob : cur));
      }
      setStats(prevStats);
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  /** "Marquei como enviada" no pacote: move só esta vaga e avisa que o pacote continua salvo nela. */
  const handleMarkKitSent = (jobId: number) =>
    handleChangeJobStatus(jobId, "aplicada", { successToast: KIT_SENT_TOAST });

  /** Marca localmente se a vaga tem pacote salvo (rótulo "Abrir pacote" sem recarregar a lista). */
  const setJobHasKit = useCallback((jobId: number, hasKit: boolean) => {
    setJobs((prev) => prev.map((j) => (j.id === jobId && j.has_kit !== hasKit ? { ...j, has_kit: hasKit } : j)));
    setSelectedJob((cur) => (cur?.id === jobId && cur.has_kit !== hasKit ? { ...cur, has_kit: hasKit } : cur));
  }, []);

  const handleReorderKanban = async (
    jobId: number,
    targetStatus: JobStatus,
    orderedIds: number[]
  ) => {
    const prevJobs = jobs;
    const prevStats = stats;
    const prevSelected = selectedJob;
    const prevJob =
      prevJobs.find((j) => j.id === jobId) ??
      (prevSelected?.id === jobId ? prevSelected : null);
    const previousStatus = prevJob?.status;

    const prevSourceOrderedIds = previousStatus
      ? prevJobs
          .map((j, index) => ({ job: j, index }))
          .filter(({ job: j }) => j.status === previousStatus)
          .sort((a, b) =>
            compareKanbanPosition(a.job.position, b.job.position, a.index, b.index)
          )
          .map(({ job: j }) => j.id)
      : [];

    setJobs((prev) => applyKanbanReorder(prev, jobId, targetStatus, orderedIds));
    const nextPos = orderedIds.indexOf(jobId);
    setSelectedJob((cur) =>
      cur?.id === jobId
        ? { ...cur, status: targetStatus, position: nextPos >= 0 ? nextPos + 1 : cur.position }
        : cur
    );
    if (previousStatus && previousStatus !== targetStatus) {
      setStats((cur) => {
        if (!cur) return cur;
        return {
          ...cur,
          by_status: {
            ...cur.by_status,
            [previousStatus]: Math.max(0, (cur.by_status[previousStatus] ?? 0) - 1),
            [targetStatus]: (cur.by_status[targetStatus] ?? 0) + 1,
          },
        };
      });
    }

    try {
      const res = await api.reorderJobs({
        job_id: jobId,
        status: targetStatus,
        ordered_ids: orderedIds,
      });
      setStats(res.stats);
      setSelectedJob((cur) => (cur?.id === jobId ? res.job : cur));
      setJobs((prev) => prev.map((j) => (j.id === jobId ? res.job : j)));

      if (targetStatus === "ignorada" && previousStatus && previousStatus !== "ignorada") {
        pushToast("Vaga marcada como ignorada.", "info", {
          label: "Desfazer",
          onClick: () => {
            const restoreIds = prevSourceOrderedIds.includes(jobId)
              ? prevSourceOrderedIds
              : [...prevSourceOrderedIds, jobId];
            setJobs((prev) => applyKanbanReorder(prev, jobId, previousStatus, restoreIds));
            setSelectedJob((cur) => (cur?.id === jobId ? { ...cur, status: previousStatus } : cur));
            setStats(prevStats);
            void api
              .reorderJobs({
                job_id: jobId,
                status: previousStatus,
                ordered_ids: restoreIds,
              })
              .then((restored) => {
                setStats(restored.stats);
                setSelectedJob((cur) => (cur?.id === jobId ? restored.job : cur));
                setJobs((prev) => prev.map((j) => (j.id === jobId ? restored.job : j)));
              })
              .catch((undoErr) => {
                setJobs((prev) => applyKanbanReorder(prev, jobId, targetStatus, orderedIds));
                setSelectedJob((cur) => (cur?.id === jobId ? res.job : cur));
                setStats(res.stats);
                pushToast(
                  undoErr instanceof Error ? undoErr.message : String(undoErr),
                  "error"
                );
              });
          },
        });
      } else if (previousStatus && previousStatus !== targetStatus) {
        pushToast(`Etapa alterada para ${STATUS_LABELS[targetStatus]}.`, "success");
      }
    } catch (err) {
      setJobs(prevJobs);
      setSelectedJob(prevSelected);
      setStats(prevStats);
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveNotes = async (
    jobId: number,
    notes: string,
    opts?: { silent?: boolean }
  ) => {
    try {
      const res = await api.patchJob(jobId, { notes });
      if (res.job.notes !== notes) {
        throw new Error("A anotação é longa demais e não foi salva inteira. Encurte o texto.");
      }
      notesVersionRef.current.set(jobId, (notesVersionRef.current.get(jobId) ?? 0) + 1);
      // Síncrono: a vaga já precisa ter o texto novo quando o rascunho for liberado
      flushSync(() => {
        setStats(res.stats);
        setSelectedJob((cur) => (cur?.id === jobId ? res.job : cur));
        setJobs((prev) => prev.map((j) => (j.id === jobId ? res.job : j)));
      });
      if (!opts?.silent) {
        pushToast("Anotações salvas.", "success");
      }
    } catch (err) {
      if (noteDrafts.isActive(jobId)) {
        pushToast(`Anotação não salva. ${err instanceof Error ? err.message : String(err)}`, "error");
      }
      throw err;
    }
    // A anotação já está salva; a falha ao recarregar a lista não muda isso
    void loadJobsRef.current().catch(() => undefined);
  };
  saveNotesRef.current = handleSaveNotes;

  // Fechar ou recarregar a aba com anotação não salva: aviso padrão do navegador
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (noteDrafts.hasPending()) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [noteDrafts]);

  const handleAnalyzeAi = async (jobId: number) => {
    const aiName = aiActive && aiLabel !== "Local" ? aiLabel : "IA";
    setAnalyzingJobId(jobId);
    setDetailFeedback(null);
    try {
      const res = await api.analyzeJob(jobId);
      setSelectedJob((cur) => (cur?.id === jobId ? res.job : cur));
      setStats(res.stats);
      await loadJobs();
      const provider = analysisProviderLabel(res.job.analysis_source, res.job.analysis_label) || aiName;
      setDetailFeedback({ text: `Análise ${ofProvider(provider)} concluída com sucesso.`, type: "success" });
      pushToast(`Análise ${ofProvider(provider)} concluída.`, "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setDetailFeedback({ text: `Não foi possível concluir a análise ${ofProvider(aiName)}: ${msg}`, type: "error" });
    } finally {
      setAnalyzingJobId(null);
    }
  };

  const handleDeleteJob = async (jobId: number) => {
    const snapshot = jobs.find((j) => j.id === jobId) || (selectedJob?.id === jobId ? selectedJob : null);
    noteDrafts.hold(jobId);
    try {
      const res = await api.deleteJob(jobId);
      noteDrafts.discard(jobId);
      setStats(res.stats);
      setDetailOpen(false);
      setSelectedJobId(null);
      await loadJobs();
      pushToast(
        "Vaga excluída do painel.",
        "info",
        snapshot
          ? {
              label: "Desfazer",
              onClick: () => {
                void api
                  .addManualJob({
                    title: snapshot.title,
                    company: snapshot.company,
                    url: snapshot.url,
                    location: snapshot.location,
                    modality: snapshot.modality || "nao_informado",
                    seniority: snapshot.seniority || "nao_informado",
                    description: snapshot.description || snapshot.title,
                    run_ai: false,
                  })
                  .then(async (recreated) => {
                    if (snapshot.status !== "nova" || snapshot.notes) {
                      await api.patchJob(recreated.job.id, {
                        status: snapshot.status,
                        notes: snapshot.notes,
                      });
                    }
                    await loadJobs();
                    pushToast("Vaga restaurada.", "success");
                  })
                  .catch((err) => {
                    pushToast(err instanceof Error ? err.message : String(err), "error");
                  });
              },
            }
          : undefined
      );
    } catch (err) {
      noteDrafts.release(jobId);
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
      selectSeqRef.current += 1;
      setDismissedJobId(null);
      setSelectedJobId(res.job.id);
      setSelectedJob(res.job);
      setDetailOpen(true);
      if (res.ai_error) {
        pushToast(`Vaga salva com nota local. Aviso da IA: ${res.ai_error}`, "error");
      } else {
        pushToast("Vaga adicionada ao painel.", "success");
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveProfile = async (nextProfile: Profile) => {
    try {
      const res = await api.saveProfile(nextProfile);
      setProfile(res.profile);
      void loadJobsRef.current().catch(() => undefined); // requisitos cobertos mudam com o perfil
      pushToast("Perfil salvo com sucesso.", "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveProfileAndSearch = async (nextProfile: Profile) => {
    try {
      const res = await api.saveProfile(nextProfile);
      setProfile(res.profile);
      void loadJobsRef.current().catch(() => undefined);
      pushToast("Perfil salvo. Iniciando busca...", "success");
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

  const openPruneDialog = useCallback(() => {
    setActiveTab("jobs");
    setPruneDialogOpen(true);
  }, []);

  const clearResumeImport = useCallback(() => {
    setImportResumeSeq(0);
  }, []);

  const handleSaveSettings = async (payload: SettingsPayload) => {
    try {
      await api.saveSettings(payload);
      await Promise.all([loadSettings(), loadHealth(), loadAiProviders()]);
      pushToast("Configurações salvas localmente.", "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleClearGemini = async () => {
    try {
      await api.saveSettings({ clear_gemini_key: true });
      await Promise.all([loadSettings(), loadHealth()]);
      pushToast("Chave Gemini removida.", "info");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleResetAllData = async () => {
    try {
      const res = await api.resetAllData();
      noteDrafts.clearAll();
      selectSeqRef.current += 1;
      setJobs([]);
      setRuns([]);
      setHiddenByFlags(0);
      setSelectedJobId(null);
      setSelectedJob(null);
      setDismissedJobId(null);
      setDetailOpen(false);
      setDetailFeedback(null);
      setLastSearchError("");
      setStats({
        total: 0,
        high_match: 0,
        gemini_analyzed: 0,
        heuristic_only: 0,
        by_status: { nova: 0, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 },
      });
      setProfile(res.profile);
      pushToast("Dados apagados. Suas chaves e ajustes de IA foram mantidos.", "success");
      void Promise.all([loadJobs(), loadRuns(), loadHealth(), loadSettings(), loadAiProviders()]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      pushToast(msg, "error");
      throw err;
    }
  };

  const toggleSource = (src: string) => {
    const enabled = !enabledSources.includes(src);
    saveSourceChoice(src, enabled);
    setEnabledSources((prev) =>
      enabled ? [...prev.filter((item) => item !== src), src] : prev.filter((item) => item !== src)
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
    aiLabel,
    aiActive,
    aiUnavailableName,
    aiProviders,
    loadAiProviders,
    handleTestAiProvider,
    selectedJobId,
    selectedJob,
    detailOpen,
    setDetailOpen,
    closeDetail,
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
    hideStrongFlags,
    setHideStrongFlags,
    hiddenByFlags,
    sort,
    setSort,
    clearFilters,
    enabledSources,
    toggleSource,
    useAiOnSearch,
    setUseAiOnSearch,
    searchRunning,
    searchCancelling,
    searchStartedAt,
    lastSearchError,
    analyzingJobId,
    detailFeedback,
    manualModalOpen,
    setManualModalOpen,
    pruneDialogOpen,
    setPruneDialogOpen,
    openPruneDialog,
    importResumeSeq,
    openResumeImport,
    clearResumeImport,
    toasts,
    dismissToast,
    searchInputRef,
    trackNames,
    trackOptions,
    loadRuns,
    handleSelectJob,
    handleStartSearch,
    handleCancelSearch,
    handleChangeJobStatus,
    handleReorderKanban,
    handleSaveNotes,
    noteDrafts,
    handleAnalyzeAi,
    handleDeleteJob,
    handlePruneJobs,
    handleManualSubmit,
    handleSaveProfile,
    handleSaveProfileAndSearch,
    handleSaveSettings,
    handleMarkKitSent,
    setJobHasKit,
    handleClearGemini,
    handleResetAllData,
    pushToast,
  };
}

export type KarreiraState = ReturnType<typeof useKarreira>;
