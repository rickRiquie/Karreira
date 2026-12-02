import {
  CircleStop,
  Columns2,
  Compass,
  FileUp,
  Kanban,
  Plus,
  Search,
  SlidersHorizontal,
  SunMoon,
  Trash2,
  TriangleAlert,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Job, TabKey } from "../types";
import type { ViewMode } from "../useKarreira";
import { ModalDialog } from "./Overlay";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  jobs: Job[];
  query: string;
  viewMode: ViewMode;
  onApplyQuery: (q: string) => void;
  onSelectJob: (jobId: number) => void;
  onNavigate: (tab: TabKey) => void;
  onChangeViewMode: (mode: ViewMode) => void;
  onToggleTheme: () => void;
  onOpenManual: () => void;
  onStartSearch: () => void;
  /** Busca em andamento: troca "Buscar" por "Cancelar busca". */
  searchRunning?: boolean;
  searchCancelling?: boolean;
  onCancelSearch?: () => void;
  onImportResume?: () => void;
  totalJobs?: number;
  onOpenPrune?: () => void;
  hideStrongFlags?: boolean;
  onToggleHideStrongFlags?: () => void;
}

interface PaletteEntry {
  id: string;
  group: "filter" | "jobs" | "actions";
  label: string;
  sublabel?: string;
  score?: number;
  Icon?: typeof Columns2;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  jobs,
  query,
  viewMode,
  onApplyQuery,
  onSelectJob,
  onNavigate,
  onChangeViewMode,
  onToggleTheme,
  onOpenManual,
  onStartSearch,
  searchRunning = false,
  searchCancelling = false,
  onCancelSearch,
  onImportResume,
  totalJobs,
  onOpenPrune,
  hideStrongFlags = false,
  onToggleHideStrongFlags,
}: CommandPaletteProps) {
  const [input, setInput] = useState(query);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  useEffect(() => {
    if (!open) return;
    setInput(query);
    setActiveIndex(0);
  }, [open, query]);

  const term = input.trim().toLowerCase();

  const matchedJobs = useMemo(() => {
    const filtered = term
      ? jobs.filter((j) =>
          `${j.title} ${j.company} ${(j.tags || []).join(" ")} ${j.location}`
            .toLowerCase()
            .includes(term)
        )
      : jobs;
    return filtered.slice(0, 6);
  }, [jobs, term]);

  const actions = useMemo(
    () =>
      [
        {
          id: "view-split",
          label: `Modo Lista + Ficha (Split-view)${viewMode === "split" ? " · ativo" : ""}`,
          Icon: Columns2,
          run: () => {
            onNavigate("jobs");
            onChangeViewMode("split");
          },
        },
        {
          id: "view-kanban",
          label: `Modo Kanban / Funil${viewMode === "kanban" ? " · ativo" : ""}`,
          Icon: Kanban,
          run: () => {
            onNavigate("jobs");
            onChangeViewMode("kanban");
          },
        },
        ...(searchRunning && onCancelSearch
          ? searchCancelling
            ? []
            : [
                {
                  id: "cancel-search",
                  label: "Cancelar busca em andamento",
                  Icon: CircleStop,
                  run: () => onCancelSearch(),
                },
              ]
          : [
              {
                id: "search",
                label: "Buscar novas vagas agora (abrir Radar)",
                Icon: Compass,
                run: () => onStartSearch(),
              },
            ]),
        ...(onImportResume
          ? [
              {
                id: "import-resume",
                label: "Importar currículo (PDF ou Word)",
                Icon: FileUp,
                run: () => onImportResume(),
              },
            ]
          : []),
        {
          id: "manual",
          label: "Adicionar vaga manual",
          Icon: Plus,
          run: () => onOpenManual(),
        },
        ...(onOpenPrune && (totalJobs ?? jobs.length) > 0
          ? [
              {
                id: "prune-jobs",
                label: "Limpar vagas fora do perfil",
                Icon: Trash2,
                run: () => onOpenPrune(),
              },
            ]
          : []),
        ...(onToggleHideStrongFlags
          ? [
              {
                id: "toggle-strong-flags",
                label: hideStrongFlags
                  ? "Mostrar vagas com alerta forte"
                  : "Ocultar vagas com alerta forte",
                Icon: TriangleAlert,
                run: () => {
                  onNavigate("jobs");
                  onToggleHideStrongFlags();
                },
              },
            ]
          : []),
        {
          id: "nav-profile",
          label: "Ir para Perfil de busca",
          Icon: UserRound,
          run: () => onNavigate("profile"),
        },
        {
          id: "nav-settings",
          label: "Ir para Ajustes e IA",
          Icon: SlidersHorizontal,
          run: () => onNavigate("settings"),
        },
        {
          id: "theme",
          label: "Alternar tema (Escuro / Claro / Sistema)",
          Icon: SunMoon,
          run: () => onToggleTheme(),
        },
      ].filter((a) => !term || a.label.toLowerCase().includes(term)),
    [
      term,
      viewMode,
      totalJobs,
      jobs.length,
      onNavigate,
      onChangeViewMode,
      onStartSearch,
      searchRunning,
      searchCancelling,
      onCancelSearch,
      onImportResume,
      onOpenManual,
      onOpenPrune,
      onToggleTheme,
      hideStrongFlags,
      onToggleHideStrongFlags,
    ]
  );

  const entries = useMemo<PaletteEntry[]>(() => {
    const out: PaletteEntry[] = [];
    if (term) {
      out.push({
        id: "apply-filter",
        group: "filter",
        label: `Filtrar lista por "${input.trim()}"`,
        sublabel: "Enter",
        Icon: Search,
        run: () => {
          onApplyQuery(input.trim());
          onNavigate("jobs");
          onClose();
        },
      });
    }
    for (const j of matchedJobs) {
      out.push({
        id: `job-${j.id}`,
        group: "jobs",
        label: j.title,
        sublabel: j.company,
        score: Math.round(j.match_score),
        run: () => {
          onNavigate("jobs");
          onSelectJob(j.id);
          onClose();
        },
      });
    }
    for (const a of actions) {
      out.push({
        id: a.id,
        group: "actions",
        label: a.label,
        Icon: a.Icon,
        run: () => {
          a.run();
          onClose();
        },
      });
    }
    return out;
  }, [term, input, matchedJobs, actions, onApplyQuery, onNavigate, onSelectJob, onClose]);

  useEffect(() => {
    setActiveIndex((prev) => (entries.length === 0 ? 0 : Math.min(prev, entries.length - 1)));
  }, [entries.length]);

  const scrollToIndex = (idx: number) => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-palette-idx="${idx}"]`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest" });
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (entries.length === 0) {
      if (e.key === "Enter") {
        e.preventDefault();
        onApplyQuery(input.trim());
        onNavigate("jobs");
        onClose();
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = (activeIndex + 1) % entries.length;
      setActiveIndex(next);
      scrollToIndex(next);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const next = (activeIndex - 1 + entries.length) % entries.length;
      setActiveIndex(next);
      scrollToIndex(next);
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveIndex(0);
      scrollToIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      const last = entries.length - 1;
      setActiveIndex(last);
      scrollToIndex(last);
    } else if (e.key === "Enter") {
      e.preventDefault();
      entries[activeIndex]?.run();
    }
  };

  const activeEntryId = entries[activeIndex] ? `${listboxId}-${entries[activeIndex].id}` : undefined;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      instant
      align="top"
      maxWidthClass="max-w-lg"
      ariaLabel="Busca rápida e comandos"
      initialFocusRef={inputRef}
    >
      <div className="overflow-hidden">
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[var(--k-border-subtle)]">
          <Search
            size={16}
            strokeWidth={1.9}
            className="shrink-0 text-[var(--k-primary-text)]"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-activedescendant={activeEntryId}
            aria-autocomplete="list"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Buscar cargo, empresa, tecnologia ou comando..."
            className="w-full bg-transparent border-0 outline-none text-base sm:text-sm text-[var(--k-ink)] placeholder:text-[var(--k-ink-muted)]"
          />
          {input && (
            <button
              type="button"
              onClick={() => {
                setInput("");
                onApplyQuery("");
                setActiveIndex(0);
                inputRef.current?.focus();
              }}
              aria-label="Limpar busca"
              className="k-press min-w-8 min-h-8 rounded-lg inline-flex items-center justify-center bg-transparent border-0 text-[var(--k-ink-muted)] hover:text-[var(--k-ink)] cursor-pointer"
            >
              <X size={15} strokeWidth={1.9} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar busca rápida (Escape)"
            className="k-press k-mono min-h-7 px-2 py-1 rounded-lg text-[0.6875rem] font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)]"
          >
            ESC
          </button>
        </div>

        <div
          id={listboxId}
          ref={listRef}
          role="listbox"
          aria-label="Resultados e comandos"
          className="max-h-80 overflow-y-auto k-scroll p-2 space-y-0.5"
        >
          {entries.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-[var(--k-ink-muted)] m-0">
              Nenhum comando ou vaga correspondente. Pressione Enter para filtrar na lista.
            </p>
          ) : (
            entries.map((entry, idx) => {
              const isSelected = idx === activeIndex;
              const prevGroup = idx > 0 ? entries[idx - 1].group : null;
              const showJobsHeader = entry.group === "jobs" && prevGroup !== "jobs";
              const showActionsHeader = entry.group === "actions" && prevGroup !== "actions";
              const EntryIcon = entry.Icon;

              return (
                <div key={entry.id}>
                  {showJobsHeader && (
                    <div className="px-2.5 pt-2 pb-1 text-[0.6875rem] font-bold text-[var(--k-ink-muted)]">
                      Vagas
                    </div>
                  )}
                  {showActionsHeader && (
                    <div className="px-2.5 pt-2.5 pb-1 text-[0.6875rem] font-bold text-[var(--k-ink-muted)]">
                      Comandos rápidos
                    </div>
                  )}
                  <button
                    id={`${listboxId}-${entry.id}`}
                    data-palette-idx={idx}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={entry.run}
                    className={`w-full min-h-10 text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2.5 cursor-pointer border transition-colors ${
                      isSelected
                        ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-ink)] font-semibold"
                        : "bg-transparent border-transparent text-[var(--k-ink-2)] hover:bg-[var(--k-surface-hover)] font-medium"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0 truncate">
                      {EntryIcon && (
                        <EntryIcon
                          size={15}
                          strokeWidth={1.85}
                          className="shrink-0 text-[var(--k-primary-text)]"
                          aria-hidden="true"
                        />
                      )}
                      {entry.group === "jobs" ? (
                        <span className="truncate">
                          <strong className="font-semibold text-[var(--k-ink)]">
                            {entry.sublabel}
                          </strong>{" "}
                          · {entry.label}
                        </span>
                      ) : (
                        <span className="truncate">{entry.label}</span>
                      )}
                    </span>

                    {entry.score !== undefined ? (
                      <span className="k-mono font-bold shrink-0 text-[var(--k-primary-text)]">
                        {entry.score}%
                      </span>
                    ) : entry.sublabel ? (
                      <span className="k-mono text-[0.6875rem] text-[var(--k-ink-muted)] shrink-0">
                        {entry.sublabel}
                      </span>
                    ) : null}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </ModalDialog>
  );
}
