import {
  ArrowRightLeft,
  Bookmark,
  Check,
  Columns2,
  FileUp,
  FilterX,
  Kanban,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import type { Job, JobStatus, Profile, Stats, TrackInfo } from "../types";
import type { KarreiraState, ViewMode } from "../useKarreira";
import {
  formatRelativeDate,
  MODALITY_LABELS,
  modalityLabel,
  SOURCE_LABELS,
  STATUS_COLOR_TOKEN,
  STATUS_LABELS,
  STATUS_ORDER,
} from "../utils";
import { CapyMascot } from "./CapyMascot";
import { CapyGuide } from "./CapyGuide";
import { JobDetail } from "./JobDetail";
import { ModalDialog, SlideDrawer } from "./Overlay";
import { AnalysisOriginBadge, ScoreRing } from "./ScoreRing";
import { Stamp } from "./Stamp";
import { useMediaQuery } from "./useMediaQuery";

export function JobRow({
  job,
  selected,
  onSelect,
  onQuickSave,
  onQuickIgnore,
}: {
  job: Job;
  selected: boolean;
  index?: number;
  trackName?: string;
  onSelect: (id: number) => void;
  onQuickSave?: (job: Job) => void;
  onQuickIgnore?: (job: Job) => void;
}) {
  const place = modalityLabel(job.modality, job.location);
  const sourceLabel = SOURCE_LABELS[job.source] || job.source;
  const subParts = [
    job.company,
    place !== "Não informado" ? place : "",
    sourceLabel,
  ].filter(Boolean);
  const canQuickSave =
    Boolean(onQuickSave) && job.status !== "aplicada" && job.status !== "entrevista";
  const canQuickIgnore = Boolean(onQuickIgnore) && job.status !== "ignorada";

  return (
    <div
      data-job-card={job.id}
      data-selected={selected ? "true" : "false"}
      className={`group relative border-b border-[var(--k-border-subtle)] transition-colors ${
        selected
          ? "bg-[var(--k-surface-2)] shadow-[inset_2px_0_0_var(--k-primary-bright)]"
          : "hover:bg-[var(--k-surface-hover)]"
      }`}
    >
      <div className="flex items-stretch">
        <button
          type="button"
          aria-current={selected ? "true" : undefined}
          onClick={() => onSelect(job.id)}
          className="flex-1 min-w-0 text-left px-4 py-3 flex items-start gap-3 cursor-pointer bg-transparent border-0"
        >
          <span className="flex-1 min-w-0 block">
            <span className="block text-sm font-semibold text-[var(--k-ink)] leading-snug line-clamp-2">
              {job.title}
            </span>
            <span className="block text-xs text-[var(--k-ink-muted)] mt-1 truncate">
              {subParts.join(" · ")}
            </span>
            <span className="flex items-center gap-1.5 mt-1 text-xs text-[var(--k-ink-muted)]">
              {job.status === "nova" ? (
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--k-status-nova)]">
                  <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[var(--k-status-nova)]" />
                  nova
                </span>
              ) : (
                <Stamp status={job.status} size="sm" />
              )}
              <span aria-hidden="true">·</span>
              <span>{formatRelativeDate(job.published_at || job.created_at)}</span>
            </span>
          </span>

          <span className="flex flex-col items-end gap-0.5 shrink-0 ml-1 pt-0.5">
            <ScoreRing score={job.match_score} variant="plain" />
            <AnalysisOriginBadge source={job.analysis_source} compact />
          </span>
        </button>

        {/* Ações rápidas fora do <button> principal, sem sobrepor texto e com alvo >= 36px/44px */}
        {(canQuickSave || canQuickIgnore) && (
          <div className="pr-2.5 py-2 flex flex-col justify-center gap-1 shrink-0 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            {canQuickSave && onQuickSave && (
              <button
                type="button"
                title={job.status === "salva" ? "Tirar dos salvos" : "Salvar vaga"}
                aria-label={job.status === "salva" ? "Tirar dos salvos" : "Salvar vaga"}
                onClick={() => onQuickSave(job)}
                className={`k-press min-w-10 min-h-10 sm:min-w-8 sm:min-h-8 rounded-lg inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] hover:border-[var(--k-border-strong)] ${
                  job.status === "salva"
                    ? "text-[var(--k-primary-text)]"
                    : "text-[var(--k-ink-muted)] hover:text-[var(--k-ink)]"
                }`}
              >
                <Bookmark size={14} strokeWidth={1.85} fill={job.status === "salva" ? "currentColor" : "none"} />
              </button>
            )}
            {canQuickIgnore && onQuickIgnore && (
              <button
                type="button"
                title="Ignorar vaga"
                aria-label="Ignorar vaga"
                onClick={() => onQuickIgnore(job)}
                className="k-press min-w-10 min-h-10 sm:min-w-8 sm:min-h-8 rounded-lg inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink-muted)] hover:text-[var(--k-danger-text)] hover:border-[var(--k-danger-text)]"
              >
                <X size={14} strokeWidth={1.9} />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function StageMoveMenu({
  currentStatus,
  onMove,
}: {
  currentStatus: JobStatus;
  onMove: (status: JobStatus) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="k-press min-h-9 sm:min-h-8 px-2.5 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)] hover:border-[var(--k-border-strong)]"
      >
        <ArrowRightLeft size={12} strokeWidth={1.9} aria-hidden="true" />
        <span>Mover etapa</span>
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Escolher etapa da candidatura"
          className="k-popover absolute right-0 bottom-full mb-1.5 z-30 w-44 rounded-xl p-1.5 space-y-0.5"
        >
          {STATUS_ORDER.map((st) => {
            const isCurrent = st === currentStatus;
            return (
              <button
                key={st}
                type="button"
                role="menuitemradio"
                aria-checked={isCurrent}
                onClick={() => {
                  setOpen(false);
                  if (!isCurrent) onMove(st);
                }}
                className={`w-full min-h-9 px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer border-0 text-left ${
                  isCurrent
                    ? "bg-[var(--k-primary-soft)] text-[var(--k-ink)] font-bold"
                    : "bg-transparent text-[var(--k-ink-2)] hover:bg-[var(--k-surface-hover)] hover:text-[var(--k-ink)] font-medium"
                }`}
              >
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: STATUS_COLOR_TOKEN[st] }}
                  />
                  <span>{STATUS_LABELS[st]}</span>
                </span>
                {isCurrent && <Check size={13} strokeWidth={2} className="text-[var(--k-primary-text)]" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function KanbanCard({
  job,
  draggableCard,
  isDragging,
  onDragStart,
  onDragEnd,
  onSelect,
  onMoveStatus,
}: {
  job: Job;
  draggableCard: boolean;
  isDragging: boolean;
  onDragStart?: (e: DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
  onSelect: () => void;
  onMoveStatus: (status: JobStatus) => void;
}) {
  const pct = Math.max(0, Math.min(100, Math.round(job.match_score || 0)));
  const place = modalityLabel(job.modality, job.location);

  return (
    <div
      data-job-card={job.id}
      draggable={draggableCard}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={`rounded-xl p-3.5 space-y-2.5 bg-[var(--k-surface)] border border-[var(--k-border-subtle)] hover:border-[var(--k-border-strong)] transition-colors ${
        draggableCard ? "cursor-grab active:cursor-grabbing" : ""
      } ${isDragging ? "opacity-50" : ""}`}
    >
      <button
        type="button"
        onClick={onSelect}
        className="w-full text-left bg-transparent border-0 p-0 cursor-pointer space-y-1.5 block"
      >
        <span className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold truncate text-[var(--k-primary-text)]">
            {job.company}
          </span>
          <span className="flex items-center gap-1 shrink-0">
            <AnalysisOriginBadge source={job.analysis_source} compact />
            <span className="k-mono text-xs font-bold px-1.5 py-0.5 rounded-md bg-[var(--k-primary-soft)] text-[var(--k-primary-text)]">
              {pct}%
            </span>
          </span>
        </span>
        <span className="block text-sm font-semibold leading-snug text-[var(--k-ink)]">
          {job.title}
        </span>
        <span className="block text-xs text-[var(--k-ink-muted)] truncate">
          {[place !== "Não informado" ? place : "", job.salary?.trim()]
            .filter(Boolean)
            .join(" · ") || SOURCE_LABELS[job.source] || job.source}
        </span>
      </button>

      <div className="pt-2 border-t border-[var(--k-border-subtle)] flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--k-ink-muted)]">
          {formatRelativeDate(job.published_at || job.created_at)}
        </span>
        <StageMoveMenu
          currentStatus={job.status}
          onMove={(nextStatus) => onMoveStatus(nextStatus)}
        />
      </div>
    </div>
  );
}

interface JobsScreenProps {
  k: KarreiraState;
  profile: Profile | null;
  tracks: TrackInfo[];
}

export function JobsScreen({ k, profile }: JobsScreenProps) {
  const [draggedJobId, setDraggedJobId] = useState<number | null>(null);
  const [dragOverCol, setDragOverCol] = useState<JobStatus | null>(null);
  const [mobileKanbanCol, setMobileKanbanCol] = useState<JobStatus>("nova");

  const isDesktop = useMediaQuery("(min-width: 1024px)", true);
  const isTabletOrUp = useMediaQuery("(min-width: 768px)", true);

  const stats: Stats | null = k.stats;
  const totalJobs = stats?.total ?? 0;
  const candidateSkills = profile?.core_skills || [];
  const profileReady = Boolean(profile?.name?.trim() && (profile?.core_skills?.length ?? 0) > 0);
  const showCapyGuide =
    totalJobs > 0 ||
    k.searchRunning ||
    Boolean(k.lastSearchError) ||
    Boolean(k.runs[0]?.errors?.length);

  const stageTabs: Array<{ id: "" | JobStatus; label: string; count: number }> = [
    { id: "", label: "Todas", count: totalJobs },
    { id: "nova", label: "Novas", count: stats?.by_status?.nova ?? 0 },
    { id: "salva", label: "Salvas", count: stats?.by_status?.salva ?? 0 },
    { id: "aplicada", label: "Aplicadas", count: stats?.by_status?.aplicada ?? 0 },
    { id: "entrevista", label: "Entrevistas", count: stats?.by_status?.entrevista ?? 0 },
    { id: "ignorada", label: "Ignoradas", count: stats?.by_status?.ignorada ?? 0 },
  ];

  const activeFilterCount =
    (k.minScore > 0 ? 1 : 0) +
    (k.modality ? 1 : 0) +
    (k.track ? 1 : 0) +
    (k.source ? 1 : 0) +
    (k.query.trim() ? 1 : 0);
  const hasAnyFilter = Boolean(k.activeStatus) || activeFilterCount > 0;

  const drawerShouldOpen =
    Boolean(k.selectedJob) &&
    k.detailOpen &&
    (k.viewMode !== "split" || !isDesktop);

  const handleQuickSave = (job: Job) => {
    if (job.status === "aplicada" || job.status === "entrevista") return;
    void k.handleChangeJobStatus(job.id, job.status === "salva" ? "nova" : "salva");
  };

  const handleQuickIgnore = (job: Job) => {
    void k.handleChangeJobStatus(job.id, "ignorada");
  };

  const handleDropOnColumn = (e: DragEvent<HTMLElement>, status: JobStatus) => {
    e.preventDefault();
    setDragOverCol(null);
    if (draggedJobId !== null) {
      const dragged = k.jobs.find((j) => j.id === draggedJobId);
      if (dragged && dragged.status !== status) {
        void k.handleChangeJobStatus(draggedJobId, status);
      }
      setDraggedJobId(null);
    }
  };

  const emptyPrimaryBtnClass =
    "k-press min-h-11 sm:min-h-10 px-5 py-2.5 rounded-full text-xs font-semibold inline-flex items-center gap-2 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] disabled:opacity-65";
  const emptySecondaryBtnClass =
    "k-press min-h-11 sm:min-h-10 px-4 py-2.5 rounded-full text-xs font-semibold inline-flex items-center gap-2 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)] disabled:opacity-65";

  return (
    <div className="space-y-3">
      {showCapyGuide && <CapyGuide k={k} />}

      {/* Barra Unificada de Etapas + Filtros Ortogonais */}
      <div className="k-panel p-3 sm:px-4 sm:py-3 space-y-2.5">
        {/* Linha 1: Abas de Etapa (Split) ou Título do Funil (Kanban) + Alternador de Modo */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {k.viewMode === "split" ? (
            <div
              role="tablist"
              aria-label="Etapas do funil"
              className="flex items-center gap-1 overflow-x-auto k-scroll-hidden max-w-full"
            >
              {stageTabs.map((tab) => {
                const active = k.activeStatus === tab.id;
                return (
                  <button
                    key={tab.id || "all"}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => k.setActiveStatus(tab.id)}
                    className={`k-press min-h-9 px-3 py-1.5 rounded-full text-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer border ${
                      active
                        ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-ink)] font-bold"
                        : "bg-transparent border-transparent text-[var(--k-ink-2)] hover:text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)] font-medium"
                    }`}
                  >
                    {tab.id && (
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: STATUS_COLOR_TOKEN[tab.id as JobStatus] }}
                      />
                    )}
                    <span>{tab.label}</span>
                    <span className="k-mono text-[11px] px-1.5 py-0.2 rounded-full bg-[var(--k-surface-2)] text-[var(--k-ink-muted)]">
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              <h1 className="text-base font-bold text-[var(--k-ink)] m-0">Funil de candidaturas</h1>
              <span className="k-mono px-2 py-0.5 rounded-full text-xs font-bold bg-[var(--k-primary-soft)] text-[var(--k-primary-text)]">
                {k.jobs.length} {k.jobs.length === 1 ? "vaga" : "vagas"}
              </span>
            </div>
          )}

          <div className="flex items-center gap-2 ml-auto shrink-0">
            {totalJobs > 0 && (
              <button
                type="button"
                onClick={() => k.setPruneDialogOpen(true)}
                aria-label="Limpar fora do perfil"
                title="Reaplicar filtros atuais do perfil nas vagas novas"
                className="k-press inline-flex min-h-11 min-w-11 sm:min-h-9 sm:min-w-0 px-3 py-1.5 rounded-full text-xs font-medium items-center justify-center gap-1.5 cursor-pointer bg-transparent border border-[var(--k-border-control)] text-[var(--k-ink-muted)] hover:text-[var(--k-ink)] hover:border-[var(--k-border-strong)]"
              >
                <Trash2 size={14} strokeWidth={1.85} aria-hidden="true" />
                <span className="hidden sm:inline">Limpar fora do perfil</span>
              </button>
            )}

            <div
              role="group"
              aria-label="Modo de visualização"
              className="inline-flex p-0.5 rounded-xl gap-0.5 bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)]"
            >
              {(
                [
                  { id: "split", label: "Lista", Icon: Columns2 },
                  { id: "kanban", label: "Kanban", Icon: Kanban },
                ] as Array<{ id: ViewMode; label: string; Icon: typeof Columns2 }>
              ).map(({ id, label, Icon }) => {
                const active = k.viewMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => k.setViewMode(id)}
                    className={`k-press min-h-8 px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border ${
                      active
                        ? "bg-[var(--k-surface)] border-[var(--k-border-strong)] text-[var(--k-ink)]"
                        : "bg-transparent border-transparent text-[var(--k-ink-2)] hover:text-[var(--k-ink)]"
                    }`}
                  >
                    <Icon size={14} strokeWidth={1.85} aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Linha 2: Filtros Combináveis Independentes (nunca resetam a etapa ativa) */}
        <div className="pt-2 border-t border-[var(--k-border-subtle)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {k.viewMode === "split" && (
              <h1 className="sr-only">
                {stageTabs.find((t) => t.id === k.activeStatus)?.label || "Todas as vagas"}
              </h1>
            )}

            <button
              type="button"
              aria-pressed={k.minScore >= 75}
              onClick={() => k.setMinScore(k.minScore >= 75 ? 0 : 75)}
              className={`k-press min-h-9 sm:min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border ${
                k.minScore >= 75
                  ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-text)]"
                  : "bg-[var(--k-surface-2)] border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)]"
              }`}
            >
              {k.minScore >= 75 && <Check size={12} strokeWidth={2.1} aria-hidden="true" />}
              <span>Alto match 75%+</span>
            </button>

            <select
              aria-label="Filtrar por modalidade"
              value={k.modality}
              onChange={(e) => k.setModality(e.target.value)}
              className="k-select"
            >
              <option value="">Qualquer modalidade</option>
              {Object.entries(MODALITY_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>

            {k.trackOptions.length > 1 && (
              <select
                aria-label="Filtrar por trilha"
                value={k.track}
                onChange={(e) => k.setTrack(e.target.value)}
                className="k-select"
              >
                <option value="">Todas trilhas</option>
                {k.trackOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Filtrar por fonte"
              value={k.source}
              onChange={(e) => k.setSource(e.target.value)}
              className="k-select"
            >
              <option value="">Todas fontes</option>
              {Object.entries(SOURCE_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>

            {k.query.trim() && (
              <span className="inline-flex items-center gap-1 pl-3 pr-1.5 min-h-9 sm:min-h-[34px] rounded-full text-xs font-semibold bg-[var(--k-warm-soft)] border border-[var(--k-warm-text)] text-[var(--k-warm-text)]">
                <span>&ldquo;{k.query.trim()}&rdquo;</span>
                <button
                  type="button"
                  aria-label="Limpar termo de busca"
                  onClick={() => k.setQuery("")}
                  className="k-press min-w-7 min-h-7 rounded-full inline-flex items-center justify-center bg-transparent border-0 cursor-pointer text-current"
                >
                  <X size={13} strokeWidth={2} aria-hidden="true" />
                </button>
              </span>
            )}

            {hasAnyFilter && (
              <button
                type="button"
                onClick={k.clearFilters}
                className="k-press min-h-9 sm:min-h-[34px] px-2.5 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer bg-transparent border border-transparent text-[var(--k-ink-muted)] hover:text-[var(--k-ink)]"
              >
                <FilterX size={13} strokeWidth={1.85} aria-hidden="true" />
                <span>Limpar filtros</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <select
              aria-label="Ordenar vagas"
              value={k.sort}
              onChange={(e) => k.setSort(e.target.value)}
              className="k-select"
            >
              <option value="score">Maior match</option>
              <option value="recent">Mais recentes</option>
              <option value="published">Data de publicação</option>
            </select>
          </div>
        </div>
      </div>

      {/* Palco Principal: Estado Vazio Inteligente, Split-view ou Kanban */}
      {k.jobs.length === 0 ? (
        totalJobs > 0 && hasAnyFilter ? (
          <section
            aria-label="Nenhum resultado para os filtros"
            className="k-panel p-8 sm:p-10 flex flex-col items-center text-center gap-3"
          >
            <FilterX size={28} strokeWidth={1.7} className="text-[var(--k-ink-muted)]" aria-hidden="true" />
            <h2 className="text-lg font-bold text-[var(--k-ink)] m-0">
              Nenhuma vaga combina com estes filtros
            </h2>
            <p className="text-sm text-[var(--k-ink-muted)] max-w-md m-0">
              Você tem {totalJobs} {totalJobs === 1 ? "vaga salva" : "vagas salvas"} no painel, mas nenhuma atende ao recorte atual.
            </p>
            <button
              type="button"
              onClick={k.clearFilters}
              className="k-press min-h-10 px-5 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-2 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)]"
            >
              <FilterX size={14} strokeWidth={1.9} aria-hidden="true" />
              Limpar filtros ativos
            </button>
          </section>
        ) : (
          <section
            aria-label="Nenhuma vaga"
            className="k-panel p-8 sm:p-10 flex flex-col items-center text-center gap-3.5"
          >
            <CapyMascot
              pose={k.searchRunning ? "searching" : "sleeping"}
              alt={k.searchRunning ? "Capivara correndo atrás de vagas" : "Capivara cochilando"}
              size={112}
            />
            <h2 className="text-lg font-bold text-[var(--k-ink)] m-0">
              Nenhuma vaga por aqui ainda
            </h2>
            <p className="text-sm text-[var(--k-ink-muted)] max-w-md m-0">
              Importe seu currículo para calibrar as áreas e habilidades do seu perfil ou inicie uma busca nas plataformas.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {profileReady ? (
                <>
                  <button
                    type="button"
                    disabled={k.searchRunning}
                    onClick={k.handleStartSearch}
                    data-cta-priority="primary"
                    className={emptyPrimaryBtnClass}
                  >
                    <Search size={14} strokeWidth={1.9} aria-hidden="true" />
                    {k.searchRunning ? "Buscando..." : "Buscar vagas agora"}
                  </button>
                  <button
                    type="button"
                    onClick={k.openResumeImport}
                    data-cta-priority="secondary"
                    className={emptySecondaryBtnClass}
                  >
                    <FileUp size={14} strokeWidth={1.85} aria-hidden="true" />
                    Importar currículo
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={k.openResumeImport}
                    data-cta-priority="primary"
                    className={emptyPrimaryBtnClass}
                  >
                    <FileUp size={14} strokeWidth={1.85} aria-hidden="true" />
                    Importar currículo
                  </button>
                  <button
                    type="button"
                    disabled={k.searchRunning}
                    onClick={k.handleStartSearch}
                    data-cta-priority="secondary"
                    className={emptySecondaryBtnClass}
                  >
                    <Search size={14} strokeWidth={1.9} aria-hidden="true" />
                    {k.searchRunning ? "Buscando..." : "Buscar vagas agora"}
                  </button>
                </>
              )}
            </div>
          </section>
        )
      ) : k.viewMode === "split" ? (
        /* MODO 1: LISTA + FICHA (SPLIT-VIEW) */
        <div className="k-panel overflow-hidden grid grid-cols-1 lg:grid-cols-12 lg:h-[calc(100dvh-10.5rem)] lg:min-h-[540px]">
          <section
            aria-label="Lista de vagas"
            className="lg:col-span-5 lg:h-full lg:overflow-y-auto k-scroll border-b lg:border-b-0 lg:border-r border-[var(--k-border-subtle)]"
          >
            {k.jobs.map((job) => (
              <JobRow
                key={job.id}
                job={job}
                selected={job.id === k.selectedJobId}
                trackName={job.track ? k.trackNames[job.track] : undefined}
                onSelect={(id) => void k.handleSelectJob(id)}
                onQuickSave={handleQuickSave}
                onQuickIgnore={handleQuickIgnore}
              />
            ))}
          </section>

          <div className="hidden lg:block lg:col-span-7 lg:h-full lg:overflow-y-auto k-scroll p-6">
            {k.selectedJob ? (
              <JobDetail
                job={k.selectedJob}
                trackName={k.selectedJob.track ? k.trackNames[k.selectedJob.track] : undefined}
                candidateSkills={candidateSkills}
                geminiConfigured={Boolean(k.health?.gemini_configured)}
                analyzing={k.analyzingJobId === k.selectedJob.id}
                feedback={k.detailFeedback}
                onChangeStatus={k.handleChangeJobStatus}
                onSaveNotes={k.handleSaveNotes}
                onAnalyze={k.handleAnalyzeAi}
                onDelete={k.handleDeleteJob}
                onOpenSettings={() => k.setActiveTab("settings")}
                open={k.detailOpen}
                onClose={() => k.setDetailOpen(false)}
              />
            ) : (
              <div className="py-20 text-center text-sm text-[var(--k-ink-muted)]">
                Selecione uma vaga à esquerda para ler os requisitos e a análise completa.
              </div>
            )}
          </div>
        </div>
      ) : isTabletOrUp ? (
        /* MODO 2A: KANBAN DESKTOP/TABLET (Drag-and-drop + Menu acessível por teclado/toque) */
        <div className="space-y-2">
          <p className="text-xs text-[var(--k-ink-muted)] m-0 px-1">
            Arraste os cards entre as colunas ou use o botão Mover etapa em cada vaga.
          </p>
          <div className="overflow-x-auto k-scroll pb-2">
            <div className="grid grid-cols-5 gap-3 min-w-[980px]">
              {STATUS_ORDER.map((colKey) => {
                const colJobs = k.jobs.filter((j) => j.status === colKey);
                const avg = colJobs.length
                  ? Math.round(
                      colJobs.reduce((acc, j) => acc + (j.match_score || 0), 0) / colJobs.length
                    )
                  : 0;
                const isOver = dragOverCol === colKey;

                return (
                  <section
                    key={colKey}
                    aria-label={`Coluna ${STATUS_LABELS[colKey]}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverCol !== colKey) setDragOverCol(colKey);
                    }}
                    onDragLeave={() => {
                      if (dragOverCol === colKey) setDragOverCol(null);
                    }}
                    onDrop={(e) => handleDropOnColumn(e, colKey)}
                    className={`rounded-2xl p-3 flex flex-col gap-2.5 min-h-[480px] border transition-colors ${
                      isOver
                        ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)]"
                        : "bg-[var(--k-surface-2)] border-[var(--k-border-subtle)]"
                    }`}
                  >
                    <div className="flex items-center justify-between px-1 pb-2.5 border-b border-[var(--k-border-subtle)]">
                      <h2 className="text-xs font-bold text-[var(--k-ink)] m-0 flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: STATUS_COLOR_TOKEN[colKey] }}
                        />
                        <span>{STATUS_LABELS[colKey]}</span>
                      </h2>
                      <div className="flex items-center gap-1.5">
                        {colJobs.length > 0 && (
                          <span className="k-mono text-[11px] text-[var(--k-ink-muted)]">
                            {avg}% méd.
                          </span>
                        )}
                        <span className="k-mono text-xs font-bold px-2 py-0.5 rounded-full bg-[var(--k-surface)] text-[var(--k-ink)]">
                          {colJobs.length}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2.5 flex-1">
                      {colJobs.length === 0 ? (
                        <div className="rounded-xl p-6 text-center text-xs border border-dashed border-[var(--k-border-control)] text-[var(--k-ink-muted)]">
                          Nenhuma vaga nesta etapa
                        </div>
                      ) : (
                        colJobs.map((job) => (
                          <KanbanCard
                            key={job.id}
                            job={job}
                            draggableCard
                            isDragging={draggedJobId === job.id}
                            onDragStart={(e) => {
                              setDraggedJobId(job.id);
                              e.dataTransfer.effectAllowed = "move";
                            }}
                            onDragEnd={() => {
                              setDraggedJobId(null);
                              setDragOverCol(null);
                            }}
                            onSelect={() => void k.handleSelectJob(job.id)}
                            onMoveStatus={(st) => void k.handleChangeJobStatus(job.id, st)}
                          />
                        ))
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* MODO 2B: KANBAN MOBILE (< 768px — Seletor de coluna em largura total, sem drag HTML5 quebrado) */
        <div className="space-y-3">
          <div
            role="tablist"
            aria-label="Colunas do funil"
            className="flex items-center gap-1.5 overflow-x-auto k-scroll pb-1"
          >
            {STATUS_ORDER.map((colKey) => {
              const count = k.jobs.filter((j) => j.status === colKey).length;
              const active = mobileKanbanCol === colKey;
              return (
                <button
                  key={colKey}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMobileKanbanCol(colKey)}
                  className={`k-press min-h-10 px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer border ${
                    active
                      ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-ink)]"
                      : "bg-[var(--k-surface)] border-[var(--k-border-control)] text-[var(--k-ink-2)]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: STATUS_COLOR_TOKEN[colKey] }}
                  />
                  <span>{STATUS_LABELS[colKey]}</span>
                  <span className="k-mono text-[11px] text-[var(--k-ink-muted)]">{count}</span>
                </button>
              );
            })}
          </div>

          <section aria-label={`Coluna ${STATUS_LABELS[mobileKanbanCol]}`} className="space-y-2.5">
            {k.jobs.filter((j) => j.status === mobileKanbanCol).length === 0 ? (
              <div className="k-panel p-8 text-center text-xs text-[var(--k-ink-muted)]">
                Nenhuma vaga na etapa {STATUS_LABELS[mobileKanbanCol]}.
              </div>
            ) : (
              k.jobs
                .filter((j) => j.status === mobileKanbanCol)
                .map((job) => (
                  <KanbanCard
                    key={job.id}
                    job={job}
                    draggableCard={false}
                    isDragging={false}
                    onSelect={() => void k.handleSelectJob(job.id)}
                    onMoveStatus={(st) => void k.handleChangeJobStatus(job.id, st)}
                  />
                ))
            )}
          </section>
        </div>
      )}

      {/* SlideDrawer acessível (no Kanban ou abaixo de 1024px) */}
      <SlideDrawer
        open={drawerShouldOpen}
        onClose={() => k.setDetailOpen(false)}
        ariaLabel="Detalhe da vaga"
      >
        {k.selectedJob && (
          <JobDetail
            job={k.selectedJob}
            trackName={k.selectedJob.track ? k.trackNames[k.selectedJob.track] : undefined}
            candidateSkills={candidateSkills}
            geminiConfigured={Boolean(k.health?.gemini_configured)}
            analyzing={k.analyzingJobId === k.selectedJob.id}
            feedback={k.detailFeedback}
            onChangeStatus={k.handleChangeJobStatus}
            onSaveNotes={k.handleSaveNotes}
            onAnalyze={k.handleAnalyzeAi}
            onDelete={k.handleDeleteJob}
            onOpenSettings={() => {
              k.setDetailOpen(false);
              k.setActiveTab("settings");
            }}
            open={k.detailOpen}
            onClose={() => k.setDetailOpen(false)}
            inDrawer
          />
        )}
      </SlideDrawer>

      {/* Confirmação explícita antes de podar vagas fora do perfil */}
      <ModalDialog
        open={k.pruneDialogOpen}
        onClose={() => k.setPruneDialogOpen(false)}
        ariaLabelledBy="t-prune-confirm"
        maxWidthClass="sm:max-w-md"
      >
        <div className="p-5 sm:p-6 space-y-4">
          <h2 id="t-prune-confirm" className="text-lg font-bold text-[var(--k-ink)] m-0">
            Limpar vagas fora do perfil?
          </h2>
          <p className="text-sm text-[var(--k-ink-2)] m-0 leading-relaxed">
            Esta ação reavalia as vagas com etapa <strong>Nova</strong> e remove apenas aquelas que não combinam mais com suas áreas, níveis ou modalidades atuais. Vagas salvas, aplicadas ou em entrevista nunca são removidas.
          </p>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => k.setPruneDialogOpen(false)}
              className="k-press min-h-11 sm:min-h-10 px-4 py-2 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)]"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                k.setPruneDialogOpen(false);
                void k.handlePruneJobs();
              }}
              className="k-press min-h-11 sm:min-h-10 px-4 py-2 rounded-full text-xs font-semibold cursor-pointer border border-[var(--k-danger-text)] bg-[var(--k-danger-soft)] text-[var(--k-danger-text)]"
            >
              Remover vagas incompatíveis
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
