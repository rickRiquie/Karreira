import {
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
import { useRef } from "react";
import type { Job, JobStatus, Profile, Stats, TrackInfo } from "../types";
import type { KarreiraState, ViewMode } from "../useKarreira";
import {
  aiUnavailableReason,
  formatRelativeDate,
  MODALITY_LABELS,
  modalityLabel,
  SOURCE_LABELS,
  STATUS_COLOR_TOKEN,
} from "../utils";
import { CapyMascot } from "./CapyMascot";
import { CapyGuide } from "./CapyGuide";
import { JobDetail } from "./JobDetail";
import { KanbanBoard } from "./KanbanBoard";
import { ModalDialog, SlideDrawer } from "./Overlay";
import { RedFlagBadge } from "./RedFlagBadge";
import { SalaryBadge } from "./SalaryBadge";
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
      className={`group relative transition-colors ${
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
          className="flex-1 min-w-0 text-left px-4 py-3.5 flex items-start gap-3.5 cursor-pointer bg-transparent border-0"
        >
          <span className="flex-1 min-w-0 block">
            <span className="block text-sm font-semibold text-[var(--k-ink)] leading-snug line-clamp-2">
              {job.title}
            </span>
            <span className="block text-xs text-[var(--k-ink-muted)] mt-1 truncate">
              {subParts.join(" · ")}
            </span>
            <span className="flex flex-wrap items-center gap-1.5 mt-1.5 text-xs text-[var(--k-ink-muted)]">
              <Stamp status={job.status} size="sm" showNova />
              <span aria-hidden="true">·</span>
              <span>{formatRelativeDate(job.published_at || job.created_at)}</span>
              {(job.salary_info?.display?.trim() || job.salary?.trim()) && (
                <SalaryBadge
                  salaryInfo={job.salary_info}
                  fallbackSalary={job.salary}
                  variant="compact"
                />
              )}
            </span>
          </span>

          <span className="flex flex-col items-end gap-0.5 shrink-0 ml-1 pt-0.5">
            <ScoreRing score={job.match_score} variant="plain" />
            <AnalysisOriginBadge source={job.analysis_source} label={job.analysis_label} compact />
            <RedFlagBadge flags={job.red_flags} />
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

interface JobsScreenProps {
  k: KarreiraState;
  profile: Profile | null;
  tracks: TrackInfo[];
}

export function JobsScreen({ k, profile }: JobsScreenProps) {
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
    (k.hideStrongFlags ? 1 : 0) +
    (k.modality ? 1 : 0) +
    (k.track ? 1 : 0) +
    (k.source ? 1 : 0) +
    (k.query.trim() ? 1 : 0);
  const hasAnyFilter = Boolean(k.activeStatus) || activeFilterCount > 0;

  const drawerShouldOpen =
    Boolean(k.selectedJob) &&
    k.detailOpen &&
    (k.viewMode !== "split" || !isDesktop);

  /* Ficha fixa do desktop: devolve o foco à vaga de origem antes de desmontar a ficha. */
  const listRef = useRef<HTMLElement | null>(null);
  const closeDetailPanel = () => {
    const row = listRef.current?.querySelector<HTMLElement>(`[data-job-card="${k.selectedJob?.id}"] button`);
    (row ?? listRef.current)?.focus();
    k.closeDetail();
  };

  const handleQuickSave = (job: Job) => {
    if (job.status === "aplicada" || job.status === "entrevista") return;
    void k.handleChangeJobStatus(job.id, job.status === "salva" ? "nova" : "salva");
  };

  const handleQuickIgnore = (job: Job) => {
    void k.handleChangeJobStatus(job.id, "ignorada");
  };

  const emptyPrimaryBtnClass =
    "k-press min-h-11 sm:min-h-10 px-5 py-2.5 rounded-full text-xs font-semibold inline-flex items-center gap-2 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] disabled:opacity-65";
  const emptySecondaryBtnClass =
    "k-press min-h-11 sm:min-h-10 px-4 py-2.5 rounded-full text-xs font-semibold inline-flex items-center gap-2 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)] disabled:opacity-65";

  return (
    <div className="space-y-3">
      {showCapyGuide && <CapyGuide k={k} />}

      {/* Barra Unificada de Etapas + Filtros Ortogonais (compacta para priorizar a lista) */}
      <div className="k-panel px-3 py-2.5 sm:px-4 space-y-2">
        {/* Linha 1: Abas de Etapa (Split) ou Título do Funil (Kanban) + Alternador de Modo */}
        <div className="flex flex-wrap items-center justify-between gap-2">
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
                    <span className="k-mono text-[0.6875rem] px-1.5 py-0.2 rounded-full bg-[var(--k-surface-2)] text-[var(--k-ink-muted)]">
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
        <div className="pt-2 border-t border-[var(--k-border-subtle)] flex flex-wrap items-center justify-between gap-1.5">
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

            <button
              type="button"
              aria-pressed={k.hideStrongFlags}
              onClick={() => k.setHideStrongFlags(!k.hideStrongFlags)}
              className={`k-press min-h-11 sm:min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border ${
                k.hideStrongFlags
                  ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-text)]"
                  : "bg-[var(--k-surface-2)] border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)]"
              }`}
            >
              {k.hideStrongFlags && <Check size={12} strokeWidth={2.1} aria-hidden="true" />}
              <span>Ocultar alerta forte</span>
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

      {/* Aviso do filtro de alerta forte (role=status: anuncia a mudança sem roubar foco) */}
      <p role="status" aria-live="polite" className="m-0 text-xs text-[var(--k-ink-muted)] empty:hidden" data-hidden-by-flags>
        {k.hideStrongFlags && k.hiddenByFlags > 0
          ? `${k.hiddenByFlags} ${k.hiddenByFlags === 1 ? "vaga oculta" : "vagas ocultas"} por alerta forte.`
          : ""}
      </p>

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
        /* MODO 1: LISTA + FICHA EM DOIS PAINÉIS SEPARADOS (Pedra & Areia) */
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(320px,38%)_1fr] 2xl:grid-cols-[minmax(380px,36%)_1fr] gap-3.5 lg:gap-4 lg:h-[calc(100dvh-9.5rem)] lg:min-h-[34rem]">
          <section
            ref={listRef}
            tabIndex={-1}
            aria-label="Lista de vagas"
            className="k-panel overflow-hidden lg:h-full lg:overflow-y-auto k-scroll divide-y divide-[var(--k-border-subtle)]"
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

          <div className="hidden lg:block k-panel lg:h-full lg:overflow-y-auto k-scroll p-6 xl:p-7">
            {k.selectedJob ? (
              <JobDetail
                job={k.selectedJob}
                trackName={k.selectedJob.track ? k.trackNames[k.selectedJob.track] : undefined}
                candidateSkills={candidateSkills}
                geminiConfigured={k.aiActive}
                aiLabel={k.aiLabel}
                aiReady={k.aiActive}
                aiUnavailableReason={aiUnavailableReason(k.health, k.aiProviders)}
                aiChosenName={k.aiUnavailableName}
                aiAnalyzeReason={aiUnavailableReason(
                  k.health,
                  k.aiProviders,
                  " A leitura local continua disponível."
                )}
                onMarkKitSent={k.handleMarkKitSent}
                onKitChange={k.setJobHasKit}
                analyzing={k.analyzingJobId === k.selectedJob.id}
                feedback={k.detailFeedback}
                onChangeStatus={k.handleChangeJobStatus}
                onSaveNotes={k.handleSaveNotes}
            noteDrafts={k.noteDrafts}
                onAnalyze={k.handleAnalyzeAi}
                onDelete={k.handleDeleteJob}
                onOpenSettings={() => k.setActiveTab("settings")}
                open={k.detailOpen}
                onClose={closeDetailPanel}
                escToClose={isDesktop}
              />
            ) : (
              <div className="py-20 text-center text-sm text-[var(--k-ink-muted)]">
                Selecione uma vaga à esquerda para ler os requisitos e a análise completa.
              </div>
            )}
          </div>
        </div>
      ) : (
        <KanbanBoard
          jobs={k.jobs}
          isTabletOrUp={isTabletOrUp}
          onSelectJob={(id) => void k.handleSelectJob(id)}
          onMoveStatus={(id, st) => void k.handleChangeJobStatus(id, st)}
          onReorderKanban={(id, st, orderedIds) =>
            void k.handleReorderKanban(id, st, orderedIds)
          }
        />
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
            geminiConfigured={k.aiActive}
            aiLabel={k.aiLabel}
                aiReady={k.aiActive}
                aiUnavailableReason={aiUnavailableReason(k.health, k.aiProviders)}
                aiChosenName={k.aiUnavailableName}
                aiAnalyzeReason={aiUnavailableReason(
                  k.health,
                  k.aiProviders,
                  " A leitura local continua disponível."
                )}
                onMarkKitSent={k.handleMarkKitSent}
                onKitChange={k.setJobHasKit}
            analyzing={k.analyzingJobId === k.selectedJob.id}
            feedback={k.detailFeedback}
            onChangeStatus={k.handleChangeJobStatus}
            onSaveNotes={k.handleSaveNotes}
            noteDrafts={k.noteDrafts}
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
