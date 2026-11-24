import { AnimatePresence, motion } from "framer-motion";
import { Compass, Columns2, FileUp, Kanban, LayoutGrid, Plus, Search, SunMoon, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Job, TabKey } from "../types";
import type { ViewMode } from "../useKarreira";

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
  onImportResume?: () => void;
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
  onImportResume,
}: CommandPaletteProps) {
  const [input, setInput] = useState(query);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setInput(query);
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [open, query]);

  const term = input.trim().toLowerCase();

  const matchedJobs = useMemo(() => {
    const filtered = term
      ? jobs.filter((j) =>
          `${j.title} ${j.company} ${(j.tags || []).join(" ")} ${j.location}`.toLowerCase().includes(term)
        )
      : jobs;
    return filtered.slice(0, 6);
  }, [jobs, term]);

  const actions = useMemo(
    () =>
      [
        {
          id: "view-split",
          label: `Modo Split-view unificado${viewMode === "split" ? " (ativo)" : ""}`,
          Icon: Columns2,
          run: () => {
            onNavigate("jobs");
            onChangeViewMode("split");
          },
        },
        {
          id: "view-grid",
          label: `Modo Grid Editorial + Drawer${viewMode === "grid" ? " (ativo)" : ""}`,
          Icon: LayoutGrid,
          run: () => {
            onNavigate("jobs");
            onChangeViewMode("grid");
          },
        },
        {
          id: "view-kanban",
          label: `Modo Kanban / Funil${viewMode === "kanban" ? " (ativo)" : ""}`,
          Icon: Kanban,
          run: () => {
            onNavigate("jobs");
            onChangeViewMode("kanban");
          },
        },
        {
          id: "search",
          label: "Buscar novas vagas agora (abrir Radar)",
          Icon: Compass,
          run: () => onStartSearch(),
        },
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
        {
          id: "theme",
          label: "Alternar tema (Escuro / Claro / Sistema)",
          Icon: SunMoon,
          run: () => onToggleTheme(),
        },
      ].filter((a) => !term || a.label.toLowerCase().includes(term)),
    [term, viewMode, onNavigate, onChangeViewMode, onStartSearch, onImportResume, onOpenManual, onToggleTheme]
  );

  const submitQuery = () => {
    onApplyQuery(input.trim());
    onNavigate("jobs");
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-start justify-center pt-14 sm:pt-24 px-4 bg-black/60 backdrop-blur-sm"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Busca rápida e comandos"
            initial={{ opacity: 0, scale: 0.97, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -8 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg k-panel rounded-2xl overflow-hidden"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitQuery();
              }}
              className="flex items-center gap-3 px-4 py-3 border-b border-[var(--k-border)]"
            >
              <Search size={16} className="shrink-0 text-[var(--k-primary-bright)]" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Buscar cargo, empresa, tecnologia ou comando..."
                className="w-full bg-transparent border-0 outline-none text-sm text-[var(--k-ink)] placeholder:text-[var(--k-ink-muted)]"
              />
              {input && (
                <button
                  type="button"
                  onClick={() => {
                    setInput("");
                    onApplyQuery("");
                  }}
                  aria-label="Limpar busca"
                  className="p-1 rounded-md bg-transparent border-0 text-[var(--k-ink-muted)] hover:text-[var(--k-ink)] cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="text-[10px] px-1.5 py-0.5 rounded font-mono cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink-muted)]"
              >
                ESC
              </button>
            </form>

            <div className="max-h-80 overflow-y-auto k-scroll p-2 space-y-1">
              {term && (
                <button
                  type="button"
                  onClick={submitQuery}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between cursor-pointer border-0 bg-[var(--k-primary-soft)] text-[var(--k-primary-ink)]"
                >
                  <span>Filtrar lista por &ldquo;{input.trim()}&rdquo;</span>
                  <span className="font-mono text-[11px]">Enter ↵</span>
                </button>
              )}

              {matchedJobs.length > 0 && (
                <>
                  <div className="px-2 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--k-ink-muted)]">
                    Vagas
                  </div>
                  {matchedJobs.map((j) => (
                    <button
                      key={j.id}
                      type="button"
                      onClick={() => {
                        onNavigate("jobs");
                        onSelectJob(j.id);
                        onClose();
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2 cursor-pointer border-0 bg-[var(--k-surface-2)] hover:bg-[var(--k-surface-hover)] text-[var(--k-ink)] transition-colors"
                    >
                      <span className="truncate">
                        <strong className="font-semibold">{j.company}</strong> · {j.title}
                      </span>
                      <span className="font-bold tabular-nums shrink-0 text-[var(--k-primary-bright)]">
                        {Math.round(j.match_score)}%
                      </span>
                    </button>
                  ))}
                </>
              )}

              {actions.length > 0 && (
                <>
                  <div className="px-2 pt-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--k-ink-muted)]">
                    Comandos rápidos
                  </div>
                  {actions.map(({ id, label, Icon, run }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        run();
                        onClose();
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 cursor-pointer border-0 bg-transparent hover:bg-[var(--k-surface-hover)] text-[var(--k-ink-2)] transition-colors"
                    >
                      <Icon size={14} className="shrink-0 text-[var(--k-primary-bright)]" aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  ))}
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
