import { LayoutGroup, motion, useReducedMotion } from "framer-motion";
import {
  Bookmark,
  Columns2,
  FileUp,
  Kanban,
  LayoutGrid,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useState, type DragEvent, type MouseEvent } from "react";
import type { Job, JobStatus, Profile, Stats, TrackInfo } from "../types";
import type { KarreiraState, ViewMode } from "../useKarreira";
import {
  formatRelativeDate,
  modalityLabel,
  SENIORITY_LABELS,
  SOURCE_LABELS,
} from "../utils";
import { avatarFor, BRAND } from "./brand";
import { CapyGuide } from "./CapyGuide";
import { JobDetail, JobDetailDrawer, type CardOrigin } from "./JobDetail";
import { ScoreRing } from "./ScoreRing";
import { Stamp } from "./Stamp";

const KANBAN_COLUMNS: Array<{ key: JobStatus; label: string; dot: string }> = [
  { key: "nova", label: "Nova", dot: "#86895d" },
  { key: "salva", label: "Salva", dot: "#a4a579" },
  { key: "aplicada", label: "Aplicada", dot: "#40574d" },
  { key: "entrevista", label: "Entrevista", dot: "#c9967a" },
  { key: "ignorada", label: "Ignorada", dot: "#716d71" },
];

const STATUS_MAP = Object.fromEntries(KANBAN_COLUMNS.map((c) => [c.key, c])) as Record<
  JobStatus,
  { key: JobStatus; label: string; dot: string }
>;

function scoreToneColor(score: number): string {
  if (score >= 75) return "var(--k-primary-bright)";
  if (score >= 60) return "var(--k-warm)";
  return "var(--k-ink-muted)";
}

export function JobRow({
  job,
  selected,
  index,
  trackName,
  onSelect,
  onQuickSave,
  onQuickIgnore,
}: {
  job: Job;
  selected: boolean;
  index: number;
  trackName?: string;
  onSelect: (id: number) => void;
  onQuickSave?: (job: Job) => void;
  onQuickIgnore?: (job: Job) => void;
}) {
  const avatar = avatarFor(job.company);
  const level =
    job.seniority && job.seniority !== "nao_informado"
      ? SENIORITY_LABELS[job.seniority] || job.seniority
      : "";
  const salary = job.salary?.trim();
  const place = modalityLabel(job.modality, job.location);
  const sourceLabel = SOURCE_LABELS[job.source] || job.source;
  const subParts = [
    job.company,
    place !== "Não informado" ? place : "",
    sourceLabel,
  ].filter(Boolean);
  const pct = Math.max(0, Math.min(100, Math.round(job.match_score || 0)));
  const reduce = useReducedMotion();

  return (
    <motion.div
      layout={reduce ? false : "position"}
      transition={{ type: "spring", stiffness: 420, damping: 38 }}
      data-job-card={job.id}
      data-selected={selected ? "true" : "false"}
      style={{ animationDelay: `${Math.min(index, 10) * 30}ms` }}
      className={`group relative border-b border-[var(--k-border)] transition-colors ${
        selected
          ? "bg-[var(--k-primary-soft)]"
          : "hover:bg-[var(--k-surface-hover)]"
      }`}
    >
      {selected && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-0 bottom-0 w-[3.5px] bg-[var(--k-primary-bright)]"
        />
      )}

      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={() => onSelect(job.id)}
        className="w-full text-left p-4 flex items-start gap-3 cursor-pointer bg-transparent border-0"
      >
        <span
          aria-hidden="true"
          className="w-10 h-10 rounded-xl flex items-center justify-center k-display font-bold text-xs shrink-0 mt-0.5"
          style={{ backgroundColor: avatar.bg, color: avatar.fg }}
        >
          {avatar.initials}
        </span>

        <span className="flex-1 min-w-0 block">
          <span className="flex items-center gap-2 min-w-0 pr-12">
            <span className="k-display text-[14px] font-bold text-[var(--k-ink)] leading-snug line-clamp-2">
              {job.title}
            </span>
            {job.status === "nova" ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 bg-[var(--k-primary)] text-[var(--k-on-primary)]">
                nova
              </span>
            ) : (
              <Stamp status={job.status} size="sm" />
            )}
          </span>

          <span className="block text-xs text-[var(--k-ink-2)] mt-1 truncate">
            {subParts.join(" · ")}
          </span>

          {(trackName || level || salary) && (
            <span className="flex flex-wrap gap-1.5 mt-2">
              {trackName && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--k-primary-soft)] text-[var(--k-primary-ink)]">
                  {trackName}
                </span>
              )}
              {level && (
                <span className="px-2 py-0.5 rounded-full text-[10px] bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink-2)]">
                  {level}
                </span>
              )}
              {salary && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--k-warm-soft)] text-[var(--k-warm)]">
                  {salary}
                </span>
              )}
            </span>
          )}

          <span className="flex items-center gap-2 mt-2.5">
            <span className="w-16 h-1.5 rounded-full overflow-hidden bg-[var(--k-ring-track)]">
              <span
                className="block h-full rounded-full"
                style={{ width: `${pct}%`, backgroundColor: scoreToneColor(pct) }}
              />
            </span>
            <span className="text-[11px] font-bold tabular-nums" style={{ color: scoreToneColor(pct) }}>
              {pct}%
            </span>
          </span>
        </span>

        <span className="flex flex-col items-end gap-1 shrink-0 text-[11px] text-[var(--k-ink-muted)]">
          <ScoreRing score={job.match_score} size={46} />
          <span>{formatRelativeDate(job.published_at || job.created_at)}</span>
        </span>
      </button>

      {/* Ações rápidas no hover (fora do <button> principal para HTML semântico válido) */}
      {(onQuickSave || onQuickIgnore) && (
        <div className="absolute top-3 right-16 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
          {onQuickSave && (
            <button
              type="button"
              title={job.status === "salva" ? "Tirar dos salvos" : "Salvar vaga"}
              aria-label={job.status === "salva" ? "Tirar dos salvos" : "Salvar vaga"}
              onClick={(e) => {
                e.stopPropagation();
                onQuickSave(job);
              }}
              className={`p-1.5 rounded-lg cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] hover:border-[var(--k-border-strong)] ${
                job.status === "salva" ? "text-[var(--k-primary-bright)]" : "text-[var(--k-ink-muted)]"
              }`}
            >
              <Bookmark size={13} fill={job.status === "salva" ? "currentColor" : "none"} />
            </button>
          )}
          {onQuickIgnore && job.status !== "ignorada" && (
            <button
              type="button"
              title="Ignorar vaga"
              aria-label="Ignorar vaga"
              onClick={(e) => {
                e.stopPropagation();
                onQuickIgnore(job);
              }}
              className="p-1.5 rounded-lg cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink-muted)] hover:text-[var(--k-danger)] hover:border-[var(--k-danger)]"
            >
              <X size={13} />
            </button>
          )}
        </div>
      )}
    </motion.div>
  );
}

interface JobsScreenProps {
  k: KarreiraState;
  profile: Profile | null;
  tracks: TrackInfo[];
}

export function JobsScreen({ k, profile }: JobsScreenProps) {
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [draggedJobId, setDraggedJobId] = useState<number | null>(null);
  const [dragOverCol, setDragOverCol] = useState<JobStatus | null>(null);
  const [cardOrigin, setCardOrigin] = useState<CardOrigin | null>(null);
  const reduce = useReducedMotion();

  // Guarda onde está o card clicado: o detalhe "cresce" a partir dele.
  const rememberCard = (e: MouseEvent<HTMLElement>) => {
    const card = (e.target as Element | null)?.closest<HTMLElement>("[data-job-card]");
    if (!card) return;
    const r = card.getBoundingClientRect();
    setCardOrigin({ left: r.left, top: r.top, width: r.width, height: r.height });
  };

  const stats: Stats | null = k.stats;
  const totalJobs = stats?.total ?? 0;
  const highMatch = stats?.high_match ?? 0;
  const appliedCount = stats?.by_status?.aplicada ?? 0;
  const interviewCount = stats?.by_status?.entrevista ?? 0;
  const savedCount = stats?.by_status?.salva ?? 0;
  const newCount = stats?.by_status?.nova ?? 0;
  const ignoredCount = stats?.by_status?.ignorada ?? 0;

  const candidateSkills = profile?.core_skills || [];
  const profileName = profile?.name?.trim() || "Seu Perfil";
  const initials =
    profileName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join("") || "KR";

  const smartLists = [
    {
      id: "all",
      label: "Todas as vagas",
      count: totalJobs,
      active: k.activeStatus === "" && k.minScore === 0 && k.modality === "",
      apply: () => {
        k.setActiveStatus("");
        k.setMinScore(0);
        k.setModality("");
      },
    },
    {
      id: "nova",
      label: "Novas",
      count: newCount,
      active: k.activeStatus === "nova" && k.minScore === 0 && k.modality === "",
      apply: () => {
        k.setActiveStatus("nova");
        k.setMinScore(0);
        k.setModality("");
      },
    },
    {
      id: "high",
      label: "Alto match (75%+)",
      count: highMatch,
      active: k.minScore === 75 && k.activeStatus === "",
      apply: () => {
        k.setActiveStatus("");
        k.setMinScore(75);
        k.setModality("");
      },
    },
    {
      id: "remote",
      label: "Remoto (Brasil)",
      count: null as number | null,
      active: k.modality === "remoto" && k.activeStatus === "" && k.minScore === 0,
      apply: () => {
        k.setActiveStatus("");
        k.setMinScore(0);
        k.setModality(k.modality === "remoto" ? "" : "remoto");
      },
    },
    {
      id: "salva",
      label: "Salvas",
      count: savedCount,
      active: k.activeStatus === "salva",
      apply: () => {
        k.setActiveStatus("salva");
        k.setMinScore(0);
        k.setModality("");
      },
    },
    {
      id: "aplicada",
      label: "Aplicadas",
      count: appliedCount,
      active: k.activeStatus === "aplicada",
      apply: () => {
        k.setActiveStatus("aplicada");
        k.setMinScore(0);
        k.setModality("");
      },
    },
    {
      id: "entrevista",
      label: "Entrevistas",
      count: interviewCount,
      active: k.activeStatus === "entrevista",
      apply: () => {
        k.setActiveStatus("entrevista");
        k.setMinScore(0);
        k.setModality("");
      },
    },
    {
      id: "ignorada",
      label: "Ignoradas",
      count: ignoredCount,
      active: k.activeStatus === "ignorada",
      apply: () => {
        k.setActiveStatus("ignorada");
        k.setMinScore(0);
        k.setModality("");
      },
    },
  ];

  const activeSmartList = smartLists.find((item) => item.active) || smartLists[0];
  const hideRail = k.viewMode === "kanban" || railCollapsed;

  const isDesktop =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(min-width: 1024px)").matches;
  const drawerShouldOpen =
    Boolean(k.selectedJob) &&
    k.detailOpen &&
    (k.viewMode !== "split" || !isDesktop);

  const handleQuickSave = (job: Job) => {
    void k.handleChangeJobStatus(job.id, job.status === "salva" ? "nova" : "salva");
  };

  const handleQuickIgnore = (job: Job) => {
    void k.handleChangeJobStatus(job.id, "ignorada");
  };

  const handleDropOnColumn = (e: DragEvent<HTMLDivElement>, status: JobStatus) => {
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

  return (
    <div className="space-y-4">
      {/* Faixa mobile/tablet para Smart Lists e Vaga manual */}
      <div className="lg:hidden flex items-center gap-2 overflow-x-auto k-scroll pb-1">
        <button
          type="button"
          onClick={() => k.setManualModalOpen(true)}
          className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer bg-[var(--k-primary)] text-[var(--k-on-primary)] border-0"
        >
          <Plus size={13} aria-hidden="true" /> Vaga
        </button>
        {smartLists.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={item.apply}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer border transition-colors inline-flex items-center gap-1.5 ${
              item.active
                ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-ink)]"
                : "bg-[var(--k-surface)] border-[var(--k-border)] text-[var(--k-ink-2)]"
            }`}
          >
            <span>{item.label}</span>
            {item.count !== null && (
              <span className="text-[10px] opacity-80 tabular-nums">{item.count}</span>
            )}
          </button>
        ))}
      </div>

      <div className="flex flex-col lg:flex-row gap-5 items-start">
        {/* RAIL LATERAL ESQUERDO (Desktop, recolhe no Kanban ou manualmente) */}
        {!hideRail && (
          <aside className="hidden lg:block w-[272px] shrink-0 space-y-3.5">
            {/* Card Identidade do Candidato (capa sólida topográfica, sem degradê) */}
            <div className="k-panel rounded-2xl overflow-hidden">
              <div className="h-14 relative overflow-hidden border-b border-[var(--k-border)] bg-[var(--k-cover-bg)]">
                <svg
                  viewBox="0 0 300 70"
                  preserveAspectRatio="none"
                  className="w-full h-full block"
                  aria-hidden="true"
                >
                  <path
                    d="M-10,55 C55,20 110,65 180,32 C230,8 270,35 315,15"
                    fill="none"
                    stroke="var(--k-cover-line)"
                    strokeWidth="1.2"
                  />
                  <path
                    d="M-10,40 C65,8 125,52 195,20 C245,-2 280,22 315,6"
                    fill="none"
                    stroke="var(--k-cover-line)"
                    strokeWidth="1"
                  />
                  <circle cx="256" cy="24" r="18" fill="none" stroke="var(--k-cover-line)" strokeWidth="1" />
                  <circle cx="256" cy="24" r="10" fill="none" stroke="var(--k-cover-line)" strokeWidth="1" />
                </svg>
                <span className="absolute top-2 right-2.5 text-[9px] font-bold tracking-[0.14em] uppercase text-[var(--k-cover-ink)] opacity-75">
                  RADAR
                </span>
              </div>

              <div className="px-4 pb-4 -mt-6 relative">
                <div className="flex items-end justify-between">
                  <span
                    aria-hidden="true"
                    className="w-12 h-12 rounded-2xl flex items-center justify-center k-display font-extrabold text-sm bg-[var(--k-surface)] border-2 border-[var(--k-border-strong)] text-[var(--k-primary-bright)]"
                  >
                    {initials}
                  </span>
                  <button
                    type="button"
                    onClick={() => k.setActiveTab("profile")}
                    className="text-[11px] font-semibold px-2.5 py-1 rounded-full cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink-2)] hover:border-[var(--k-border-strong)]"
                  >
                    Editar perfil
                  </button>
                </div>

                <div className="mt-2.5">
                  <h2 className="k-display font-bold text-sm text-[var(--k-ink)] leading-tight truncate">
                    {profileName}
                  </h2>
                  <p className="text-[11px] text-[var(--k-ink-muted)] mt-0.5 truncate">
                    {[profile?.target_role, profile?.location].filter(Boolean).join(" · ") ||
                      "Configure seu perfil"}
                  </p>
                </div>

                {k.trackOptions.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2.5">
                    {k.trackOptions.slice(0, 3).map((t) => (
                      <span
                        key={t.id}
                        className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--k-primary-soft)] text-[var(--k-primary-ink)]"
                      >
                        {t.name.split(" / ")[0]}
                      </span>
                    ))}
                  </div>
                )}

                {/* Barra visual do funil */}
                <div className="mt-3.5 pt-3 border-t border-[var(--k-border)] space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--k-ink-muted)]">Funil de candidatura</span>
                    <span className="font-bold tabular-nums text-[var(--k-primary-bright)]">
                      {appliedCount + interviewCount}/{totalJobs} avançadas
                    </span>
                  </div>
                  <div className="h-2 rounded-full overflow-hidden flex gap-0.5 bg-[var(--k-surface-2)]">
                    <div
                      style={{ width: `${(highMatch / Math.max(1, totalJobs)) * 100}%` }}
                      className="bg-[var(--k-primary-bright)]"
                      title="Alto match"
                    />
                    <div
                      style={{ width: `${(appliedCount / Math.max(1, totalJobs)) * 100}%` }}
                      className="bg-[var(--k-primary)]"
                      title="Aplicadas"
                    />
                    <div
                      style={{ width: `${(interviewCount / Math.max(1, totalJobs)) * 100}%` }}
                      className="bg-[var(--k-warm)]"
                      title="Entrevistas"
                    />
                  </div>
                  <div className="grid grid-cols-4 gap-1 text-[10px] text-[var(--k-ink-muted)]">
                    <div>
                      <strong className="text-[var(--k-ink)]">{totalJobs}</strong> total
                    </div>
                    <div>
                      <strong className="text-[var(--k-primary-bright)]">{highMatch}</strong> 75%+
                    </div>
                    <div>
                      <strong className="text-[var(--k-ink)]">{appliedCount}</strong> apl.
                    </div>
                    <div>
                      <strong className="text-[var(--k-warm)]">{interviewCount}</strong> entr.
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Minhas listas */}
            <div className="k-panel rounded-2xl p-2.5 space-y-0.5">
              <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--k-ink-muted)]">
                Minhas listas
              </div>
              {smartLists.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.apply}
                  className={`w-full px-3 py-2 rounded-xl text-xs flex items-center justify-between transition-colors cursor-pointer border-0 ${
                    item.active
                      ? "bg-[var(--k-primary-soft)] text-[var(--k-primary-ink)] font-bold"
                      : "bg-transparent text-[var(--k-ink-2)] hover:bg-[var(--k-surface-hover)] font-medium"
                  }`}
                >
                  <span>{item.label}</span>
                  {item.count !== null && (
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums bg-[var(--k-surface-2)] text-[var(--k-ink-muted)]">
                      {item.count}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* Ações rápidas */}
            <div className="k-panel rounded-2xl p-3 space-y-2">
              <button
                type="button"
                onClick={() => k.setManualModalOpen(true)}
                className="w-full px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)] hover:border-[var(--k-border-strong)]"
              >
                <Plus size={14} aria-hidden="true" /> Adicionar vaga manual
              </button>
              <button
                type="button"
                onClick={k.handlePruneJobs}
                className="w-full px-3 py-2 rounded-xl text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer bg-transparent border border-[var(--k-border)] text-[var(--k-ink-muted)] hover:text-[var(--k-ink)] hover:border-[var(--k-border-strong)]"
              >
                <Trash2 size={12} aria-hidden="true" /> Limpar fora do perfil
              </button>
            </div>
          </aside>
        )}

        {/* PALCO PRINCIPAL */}
        <div className="flex-1 min-w-0 w-full space-y-3.5" onClickCapture={rememberCard}>
          {k.jobs.length > 0 && <CapyGuide k={k} />}

          {/* Toolbar responsiva */}
          <div className="k-panel rounded-2xl px-3.5 sm:px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 flex-wrap">
              {k.viewMode !== "kanban" && (
                <button
                  type="button"
                  onClick={() => setRailCollapsed((v) => !v)}
                  title={railCollapsed ? "Mostrar painel lateral" : "Recolher painel lateral"}
                  className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)]"
                >
                  {railCollapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
                  <span>{railCollapsed ? "Painel" : "Recolher"}</span>
                </button>
              )}

              <div className="flex items-center gap-2">
                <h1 className="k-display text-base font-extrabold text-[var(--k-ink)] m-0">
                  {activeSmartList.label}
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums bg-[var(--k-primary-soft)] text-[var(--k-primary-ink)]">
                  {k.jobs.length} {k.jobs.length === 1 ? "vaga" : "vagas"}
                </span>
              </div>

              {k.query.trim() && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--k-warm-soft)] text-[var(--k-warm)]">
                  <span>&ldquo;{k.query.trim()}&rdquo;</span>
                  <button
                    type="button"
                    aria-label="Limpar termo de busca"
                    onClick={() => k.setQuery("")}
                    className="bg-transparent border-0 p-0 cursor-pointer text-current leading-none"
                  >
                    <X size={12} />
                  </button>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto justify-between sm:justify-end">
              <div className="flex items-center gap-1.5 flex-wrap">
                {k.trackOptions.length > 1 && (
                  <select
                    aria-label="Filtrar por trilha"
                    value={k.track}
                    onChange={(e) => k.setTrack(e.target.value)}
                    className="text-xs font-medium px-2.5 py-1.5 rounded-lg bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] outline-none cursor-pointer"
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
                  className="text-xs font-medium px-2.5 py-1.5 rounded-lg bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] outline-none cursor-pointer"
                >
                  <option value="">Todas fontes</option>
                  {Object.entries(SOURCE_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Ordenar vagas"
                  value={k.sort}
                  onChange={(e) => k.setSort(e.target.value)}
                  className="text-xs font-medium px-2.5 py-1.5 rounded-lg bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] outline-none cursor-pointer"
                >
                  <option value="score">Maior match</option>
                  <option value="recent">Mais recentes</option>
                  <option value="published">Data de publicação</option>
                </select>
              </div>

              {/* Alternador dos 3 modos */}
              <div
                role="group"
                aria-label="Modo de visualização"
                className="inline-flex p-1 rounded-xl gap-0.5 bg-[var(--k-surface-2)] border border-[var(--k-border)] shrink-0"
              >
                {(
                  [
                    { id: "split", label: "Split-view", Icon: Columns2 },
                    { id: "grid", label: "Grid", Icon: LayoutGrid },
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
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border-0 transition-colors ${
                        active
                          ? "bg-[var(--k-primary)] text-[var(--k-on-primary)]"
                          : "bg-transparent text-[var(--k-ink-2)] hover:text-[var(--k-ink)]"
                      }`}
                    >
                      <Icon size={14} aria-hidden="true" />
                      <span className="hidden sm:inline">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Conteúdo: Estado Vazio ou 3 Modos */}
          {k.jobs.length === 0 ? (
            <section
              aria-label="Nenhuma vaga"
              className="k-panel rounded-2xl p-10 flex flex-col items-center text-center gap-3.5"
            >
              <img
                src={k.searchRunning ? BRAND.capyRunning : BRAND.capySleeping}
                alt={k.searchRunning ? "Capivara correndo atrás de vagas" : "Capivara cochilando"}
                className={`w-28 h-28 object-contain select-none ${k.searchRunning ? "k-stride" : "k-capy-breathe"}`}
              />
              <h2 className="k-display text-lg font-extrabold text-[var(--k-ink)] m-0">
                Nenhuma vaga por aqui ainda
              </h2>
              <p className="text-xs sm:text-sm text-[var(--k-ink-muted)] max-w-md m-0">
                Peça para a capivara buscar vagas no seu perfil, importe seu currículo ou ajuste os filtros selecionados.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  disabled={k.searchRunning}
                  onClick={k.handleStartSearch}
                  className="px-5 py-2.5 rounded-full text-xs font-semibold inline-flex items-center gap-2 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] disabled:opacity-65"
                >
                  <Search size={14} aria-hidden="true" />
                  {k.searchRunning ? "Buscando..." : "Buscar vagas agora"}
                </button>
                <button
                  type="button"
                  onClick={k.openResumeImport}
                  className="px-4 py-2.5 rounded-full text-xs font-semibold inline-flex items-center gap-2 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)]"
                >
                  <FileUp size={14} aria-hidden="true" />
                  Importar currículo
                </button>
              </div>
            </section>
          ) : k.viewMode === "split" ? (
            /* MODO 1: SPLIT-VIEW UNIFICADO */
            <div className="k-panel rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
              <section
                aria-label="Lista de vagas"
                className="lg:col-span-5 lg:max-h-[760px] lg:overflow-y-auto k-scroll border-b lg:border-b-0 lg:border-r border-[var(--k-border)]"
              >
                {k.jobs.map((job, i) => (
                  <JobRow
                    key={job.id}
                    job={job}
                    index={i}
                    selected={job.id === k.selectedJobId}
                    trackName={job.track ? k.trackNames[job.track] : undefined}
                    onSelect={k.handleSelectJob}
                    onQuickSave={handleQuickSave}
                    onQuickIgnore={handleQuickIgnore}
                  />
                ))}
              </section>

              <div className="hidden lg:block lg:col-span-7 lg:max-h-[760px] lg:overflow-y-auto k-scroll p-6">
                {k.selectedJob ? (
                  <JobDetail
                    job={k.selectedJob}
                    trackName={k.selectedJob.track ? k.trackNames[k.selectedJob.track] : undefined}
                    candidateSkills={candidateSkills}
                    analyzing={k.analyzingJobId === k.selectedJob.id}
                    feedback={k.detailFeedback}
                    onChangeStatus={k.handleChangeJobStatus}
                    onSaveNotes={k.handleSaveNotes}
                    onAnalyze={k.handleAnalyzeAi}
                    onDelete={k.handleDeleteJob}
                    open={k.detailOpen}
                    onClose={() => k.setDetailOpen(false)}
                  />
                ) : (
                  <div className="py-20 text-center text-xs text-[var(--k-ink-muted)]">
                    Selecione uma vaga à esquerda para ver o briefing completo.
                  </div>
                )}
              </div>
            </div>
          ) : k.viewMode === "grid" ? (
            /* MODO 2: GRID EDITORIAL + DRAWER */
            <section
              aria-label="Grade de vagas"
              className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
            >
              {k.jobs.map((job, idx) => {
                const avatar = avatarFor(job.company);
                const pct = Math.max(0, Math.min(100, Math.round(job.match_score || 0)));
                const stObj = STATUS_MAP[job.status] || STATUS_MAP.nova;
                const place = modalityLabel(job.modality, job.location);
                const hitSkills = (job.tags || []).slice(0, 4);

                return (
                  <motion.article
                    key={job.id}
                    layout={reduce ? false : true}
                    data-job-card={job.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, delay: Math.min(idx, 8) * 0.03 }}
                    onClick={() => k.handleSelectJob(job.id)}
                    className="k-panel rounded-2xl overflow-hidden cursor-pointer flex flex-col justify-between hover:border-[var(--k-border-strong)] hover:-translate-y-0.5 transition-all"
                  >
                    <div className="h-1.5 w-full bg-[var(--k-surface-2)]">
                      <div
                        className="h-full transition-all duration-500"
                        style={{ width: `${pct}%`, backgroundColor: scoreToneColor(pct) }}
                      />
                    </div>

                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              aria-hidden="true"
                              className="w-10 h-10 rounded-xl flex items-center justify-center font-bold text-xs shrink-0"
                              style={{ backgroundColor: avatar.bg, color: avatar.fg }}
                            >
                              {avatar.initials}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-bold truncate text-[var(--k-primary-bright)]">
                                {job.company}
                              </div>
                              <div className="text-[11px] text-[var(--k-ink-muted)] truncate">
                                {[place !== "Não informado" ? place : "", formatRelativeDate(job.published_at || job.created_at)]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </div>
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded-full text-xs font-extrabold tabular-nums bg-[var(--k-primary-soft)] text-[var(--k-primary-ink)] shrink-0">
                            {pct}%
                          </span>
                        </div>

                        <div>
                          <h2 className="k-display text-[15px] font-bold leading-snug text-[var(--k-ink)] m-0">
                            {job.title}
                          </h2>
                          {job.ai_summary && (
                            <p className="text-xs mt-1.5 line-clamp-2 leading-relaxed text-[var(--k-ink-2)] m-0">
                              {job.ai_summary}
                            </p>
                          )}
                        </div>

                        {hitSkills.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {hitSkills.map((t) => {
                              const hit = candidateSkills.some(
                                (s) => s.trim().toLowerCase() === t.trim().toLowerCase()
                              );
                              return (
                                <span
                                  key={t}
                                  className={`px-2 py-0.5 rounded-full text-[11px] ${
                                    hit
                                      ? "bg-[var(--k-primary-soft)] text-[var(--k-primary-ink)] font-semibold"
                                      : "bg-[var(--k-surface-2)] text-[var(--k-ink-muted)]"
                                  }`}
                                >
                                  {hit ? "✓ " : ""}
                                  {t}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-3 border-t border-[var(--k-border)]">
                        {job.status === "nova" ? (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--k-ink-2)]">
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: stObj.dot }}
                            />
                            {stObj.label}
                          </span>
                        ) : (
                          <Stamp status={job.status} size="sm" />
                        )}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleQuickSave(job);
                            }}
                            className="text-[11px] font-semibold px-2.5 py-1 rounded-full cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink-2)] hover:border-[var(--k-border-strong)]"
                          >
                            {job.status === "salva" ? "Salva ✓" : "Salvar"}
                          </button>
                          <span className="text-xs font-bold text-[var(--k-primary-bright)]">
                            Briefing →
                          </span>
                        </div>
                      </div>
                    </div>
                  </motion.article>
                );
              })}
            </section>
          ) : (
            /* MODO 3: KANBAN FULL-WIDTH COM DRAG-AND-DROP */
            <div className="space-y-2">
              <p className="text-[11px] text-[var(--k-ink-muted)] m-0 px-1">
                Arraste qualquer card entre as colunas para atualizar o funil ou clique para abrir o briefing.
              </p>
              <div className="overflow-x-auto k-scroll pb-2 snap-x">
                <LayoutGroup id="kanban">
                <div className="grid grid-cols-5 gap-3 min-w-[1040px]">
                  {KANBAN_COLUMNS.map((col, colIdx) => {
                    const colJobs = k.jobs.filter((j) => j.status === col.key);
                    const avg = colJobs.length
                      ? Math.round(
                          colJobs.reduce((acc, j) => acc + (j.match_score || 0), 0) / colJobs.length
                        )
                      : 0;
                    const nextCol = KANBAN_COLUMNS[colIdx + 1];
                    const isOver = dragOverCol === col.key;

                    return (
                      <div
                        key={col.key}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (dragOverCol !== col.key) setDragOverCol(col.key);
                        }}
                        onDragLeave={() => {
                          if (dragOverCol === col.key) setDragOverCol(null);
                        }}
                        onDrop={(e) => handleDropOnColumn(e, col.key)}
                        className={`rounded-2xl p-3 flex flex-col gap-2.5 min-h-[500px] border transition-colors snap-start ${
                          isOver
                            ? "bg-[var(--k-primary-soft)] border-[var(--k-primary-bright)]"
                            : "bg-[var(--k-surface-2)] border-[var(--k-border)]"
                        }`}
                      >
                        <div className="flex items-center justify-between px-1 pb-2.5 border-b border-[var(--k-border)]">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: col.dot }}
                            />
                            <span className="k-display text-xs font-bold uppercase tracking-wider text-[var(--k-ink)]">
                              {col.label}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {colJobs.length > 0 && (
                              <span className="text-[10px] font-semibold text-[var(--k-ink-muted)] tabular-nums">
                                {avg}% méd.
                              </span>
                            )}
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--k-surface)] text-[var(--k-ink)] tabular-nums">
                              {colJobs.length}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-2.5 flex-1">
                          {colJobs.length === 0 ? (
                            <div className="rounded-xl p-6 text-center text-[11px] border border-dashed border-[var(--k-border)] text-[var(--k-ink-muted)]">
                              Solte uma vaga aqui
                            </div>
                          ) : (
                            colJobs.map((job) => {
                              const pct = Math.max(0, Math.min(100, Math.round(job.match_score || 0)));
                              const place = modalityLabel(job.modality, job.location);
                              return (
                                <motion.div
                                  key={job.id}
                                  layoutId={reduce ? undefined : `kanban-card-${job.id}`}
                                  transition={{ type: "spring", stiffness: 380, damping: 34 }}
                                >
                                <div
                                  data-job-card={job.id}
                                  draggable
                                  onDragStart={(e) => {
                                    setDraggedJobId(job.id);
                                    e.dataTransfer.effectAllowed = "move";
                                  }}
                                  onDragEnd={() => {
                                    setDraggedJobId(null);
                                    setDragOverCol(null);
                                  }}
                                  onClick={() => k.handleSelectJob(job.id)}
                                  className={`rounded-xl p-3.5 space-y-2 bg-[var(--k-surface)] border border-[var(--k-border)] hover:border-[var(--k-border-strong)] cursor-grab active:cursor-grabbing transition-all ${
                                    draggedJobId === job.id ? "opacity-45 scale-98" : ""
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold truncate text-[var(--k-primary-bright)]">
                                      {job.company}
                                    </span>
                                    <span className="text-[11px] font-extrabold px-1.5 py-0.5 rounded-md tabular-nums bg-[var(--k-primary-soft)] text-[var(--k-primary-ink)]">
                                      {pct}%
                                    </span>
                                  </div>
                                  <h3 className="k-display text-xs font-bold leading-snug text-[var(--k-ink)] m-0">
                                    {job.title}
                                  </h3>
                                  <div className="text-[11px] text-[var(--k-ink-muted)] truncate">
                                    {[place !== "Não informado" ? place : "", job.salary?.trim()]
                                      .filter(Boolean)
                                      .join(" · ") || SOURCE_LABELS[job.source] || job.source}
                                  </div>
                                  {nextCol && nextCol.key !== "ignorada" && (
                                    <div className="pt-2 border-t border-[var(--k-border)] flex justify-end">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void k.handleChangeJobStatus(job.id, nextCol.key);
                                        }}
                                        className="text-[10px] font-semibold px-2.5 py-1 rounded-full cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink-2)] hover:border-[var(--k-border-strong)]"
                                      >
                                        Avançar p/ {nextCol.label} →
                                      </button>
                                    </div>
                                  )}
                                </div>
                                </motion.div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                </LayoutGroup>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Glass Slide-over Drawer (usado em Grid, Kanban e Split-view mobile/tablet) */}
      <JobDetailDrawer open={drawerShouldOpen} onClose={() => k.setDetailOpen(false)} origin={cardOrigin} jobId={k.selectedJobId}>
        {k.selectedJob && (
          <JobDetail
            job={k.selectedJob}
            trackName={k.selectedJob.track ? k.trackNames[k.selectedJob.track] : undefined}
            candidateSkills={candidateSkills}
            analyzing={k.analyzingJobId === k.selectedJob.id}
            feedback={k.detailFeedback}
            onChangeStatus={k.handleChangeJobStatus}
            onSaveNotes={k.handleSaveNotes}
            onAnalyze={k.handleAnalyzeAi}
            onDelete={k.handleDeleteJob}
            open={k.detailOpen}
            onClose={() => k.setDetailOpen(false)}
            inDrawer
          />
        )}
      </JobDetailDrawer>
    </div>
  );
}
