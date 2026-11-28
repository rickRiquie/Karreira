import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  closestCorners,
  pointerWithin,
  rectIntersection,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRightLeft, Check, GripVertical } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type KeyboardEventHandler, type PointerEventHandler } from "react";
import type { Job, JobStatus } from "../types";
import {
  compareKanbanPosition,
  formatRelativeDate,
  modalityLabel,
  SOURCE_LABELS,
  STATUS_COLOR_TOKEN,
  STATUS_LABELS,
  STATUS_ORDER,
} from "../utils";
import { SalaryBadge } from "./SalaryBadge";
import { AnalysisOriginBadge } from "./ScoreRing";

type ColumnMap = Record<JobStatus, number[]>;

const COLUMN_PREFIX = "col:";

function columnDropId(status: JobStatus): string {
  return `${COLUMN_PREFIX}${status}`;
}

function statusFromColumnId(id: UniqueIdentifier): JobStatus | null {
  if (typeof id !== "string" || !id.startsWith(COLUMN_PREFIX)) return null;
  const raw = id.slice(COLUMN_PREFIX.length) as JobStatus;
  return STATUS_ORDER.includes(raw) ? raw : null;
}

/** Agrupa os IDs de vagas por coluna preservando `position ASC` e ordem estável de empate. */
export function groupJobsByColumn(jobs: Job[]): ColumnMap {
  const buckets: Record<JobStatus, Array<{ job: Job; index: number }>> = {
    nova: [],
    salva: [],
    aplicada: [],
    entrevista: [],
    ignorada: [],
  };
  jobs.forEach((job, index) => {
    buckets[job.status]?.push({ job, index });
  });

  const out: ColumnMap = {
    nova: [],
    salva: [],
    aplicada: [],
    entrevista: [],
    ignorada: [],
  };
  for (const st of STATUS_ORDER) {
    buckets[st].sort((a, b) =>
      compareKanbanPosition(a.job.position, b.job.position, a.index, b.index)
    );
    out[st] = buckets[st].map((entry) => entry.job.id);
  }
  return out;
}

function findColumnForId(columns: ColumnMap, id: UniqueIdentifier): JobStatus | null {
  const direct = statusFromColumnId(id);
  if (direct) return direct;
  const numericId = Number(id);
  if (Number.isNaN(numericId)) return null;
  for (const st of STATUS_ORDER) {
    if (columns[st].includes(numericId)) return st;
  }
  return null;
}

export const kanbanCollisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  const collisions =
    pointerCollisions.length > 0 ? pointerCollisions : rectIntersection(args);

  if (collisions.length > 0) {
    const cardCollisions = collisions.filter((c) => statusFromColumnId(c.id) === null);
    if (cardCollisions.length > 0) {
      return cardCollisions;
    }

    const colCollision = collisions.find((c) => statusFromColumnId(c.id) !== null);
    if (colCollision) {
      const colStatus = statusFromColumnId(colCollision.id)!;
      const cardsInCol = args.droppableContainers.filter(
        (container) =>
          statusFromColumnId(container.id) === null &&
          container.data.current?.status === colStatus
      );

      if (cardsInCol.length > 0) {
        const pointerY = args.pointerCoordinates?.y;
        const lowestBottom = cardsInCol.reduce((maxBottom, c) => {
          const rect = args.droppableRects.get(c.id);
          return rect ? Math.max(maxBottom, rect.top + rect.height) : maxBottom;
        }, -Infinity);

        if (pointerY !== undefined && lowestBottom !== -Infinity && pointerY > lowestBottom) {
          return [colCollision];
        }

        const closestCard = closestCenter({
          ...args,
          droppableContainers: cardsInCol,
        });
        if (closestCard.length > 0) {
          return closestCard;
        }
      }

      return [colCollision];
    }
  }

  return closestCorners(args);
};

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
    <div
      ref={wrapRef}
      className="relative"
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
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

function KanbanCardContent({
  job,
  interactive = true,
  isOverlay = false,
  isPlaceholder = false,
  dragHandleProps,
  onSelect,
  onMoveStatus,
}: {
  job: Job;
  interactive?: boolean;
  isOverlay?: boolean;
  isPlaceholder?: boolean;
  dragHandleProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  onSelect?: () => void;
  onMoveStatus?: (status: JobStatus) => void;
}) {
  const pct = Math.max(0, Math.min(100, Math.round(job.match_score || 0)));
  const place = modalityLabel(job.modality, job.location);

  return (
    <div
      data-job-card={isOverlay ? undefined : job.id}
      data-kanban-overlay={isOverlay ? "true" : undefined}
      data-kanban-placeholder={isPlaceholder ? "true" : undefined}
      className={`rounded-xl p-3.5 space-y-2.5 transition-[border-color,background-color,opacity,box-shadow] duration-150 ease-out motion-reduce:transition-none ${
        isOverlay
          ? "bg-[var(--k-surface)] border border-[var(--k-border-strong)] shadow-[var(--k-shadow-dialog)] cursor-grabbing ring-1 ring-[var(--k-border-strong)]/40"
          : isPlaceholder
            ? "bg-[var(--k-surface-2)] border border-dashed border-[var(--k-border-strong)] opacity-40"
            : "bg-[var(--k-surface)] border border-[var(--k-border-subtle)] hover:border-[var(--k-border-strong)]"
      }`}
    >
      <button
        type="button"
        tabIndex={interactive ? 0 : -1}
        onClick={interactive ? onSelect : undefined}
        className="w-full text-left bg-transparent border-0 p-0 cursor-pointer space-y-1.5 block"
      >
        <span className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold truncate text-[var(--k-ink-2)]">
            {job.company}
          </span>
          <span className="flex items-center gap-1.5 shrink-0">
            <AnalysisOriginBadge source={job.analysis_source} label={job.analysis_label} compact />
            <span
              className={`k-mono text-xs font-bold px-1.5 py-0.5 rounded-md ${
                pct >= 85
                  ? "bg-[var(--k-primary-soft)] text-[var(--k-primary-text)]"
                  : "bg-[var(--k-surface-2)] text-[var(--k-ink-2)]"
              }`}
            >
              {pct}%
            </span>
          </span>
        </span>
        <span className="block text-sm font-semibold leading-snug text-[var(--k-ink)]">
          {job.title}
        </span>
        <span className="block text-xs text-[var(--k-ink-muted)] truncate">
          {place !== "Não informado" ? place : SOURCE_LABELS[job.source] || job.source}
        </span>
        {(job.salary_info?.display?.trim() || job.salary?.trim()) && (
          <span className="block pt-0.5">
            <SalaryBadge
              salaryInfo={job.salary_info}
              fallbackSalary={job.salary}
              variant="compact"
            />
          </span>
        )}
      </button>

      <div className="pt-2 border-t border-[var(--k-border-subtle)] flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 min-w-0">
          {dragHandleProps && (
            <button
              type="button"
              {...dragHandleProps}
              aria-label={`Reordenar vaga ${job.title}`}
              title="Arrastar ou pressionar Espaço para reordenar"
              className="k-press touch-none min-w-7 min-h-7 -ml-1 rounded-md inline-flex items-center justify-center cursor-grab active:cursor-grabbing bg-transparent border-0 text-[var(--k-ink-muted)] hover:text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)]"
            >
              <GripVertical size={14} strokeWidth={1.85} aria-hidden="true" />
            </button>
          )}
          <span className="text-[0.6875rem] text-[var(--k-ink-muted)] truncate">
            {formatRelativeDate(job.published_at || job.created_at)}
          </span>
        </span>
        {interactive && onMoveStatus ? (
          <StageMoveMenu currentStatus={job.status} onMove={onMoveStatus} />
        ) : (
          <span className="text-xs font-semibold text-[var(--k-ink-muted)] px-2.5 py-1 rounded-full bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)]">
            {STATUS_LABELS[job.status]}
          </span>
        )}
      </div>
    </div>
  );
}

function SortableKanbanCard({
  job,
  columnStatus,
  reduceMotion,
  onSelect,
  onMoveStatus,
}: {
  job: Job;
  columnStatus: JobStatus;
  reduceMotion: boolean;
  onSelect: () => void;
  onMoveStatus: (status: JobStatus) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: job.id,
    data: { type: "card", status: columnStatus },
  });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition: reduceMotion
      ? "none"
      : transition ?? "transform 200ms cubic-bezier(0.23, 1, 0.32, 1)",
  };

  const { role: _dndRole, ...handleAttributes } = attributes;
  const onPointerDown = listeners?.onPointerDown as
    | PointerEventHandler<HTMLDivElement>
    | undefined;
  const onKeyDown = listeners?.onKeyDown as
    | KeyboardEventHandler<HTMLButtonElement>
    | undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      onPointerDown={onPointerDown}
      className="cursor-grab active:cursor-grabbing rounded-xl"
    >
      <KanbanCardContent
        job={job}
        isPlaceholder={isDragging}
        dragHandleProps={{
          ...handleAttributes,
          onKeyDown,
          "aria-roledescription": "card arrastável",
        }}
        onSelect={onSelect}
        onMoveStatus={onMoveStatus}
      />
    </div>
  );
}

function DroppableKanbanColumn({
  colKey,
  itemIds,
  jobsById,
  isTargetColumn,
  reduceMotion,
  onSelectJob,
  onMoveStatus,
}: {
  colKey: JobStatus;
  itemIds: number[];
  jobsById: Map<number, Job>;
  isTargetColumn: boolean;
  reduceMotion: boolean;
  onSelectJob: (jobId: number) => void;
  onMoveStatus: (jobId: number, status: JobStatus) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: columnDropId(colKey),
    data: { type: "column", status: colKey },
  });

  const colJobs = itemIds
    .map((id) => jobsById.get(id))
    .filter((j): j is Job => Boolean(j));

  const avg = colJobs.length
    ? Math.round(colJobs.reduce((acc, j) => acc + (j.match_score || 0), 0) / colJobs.length)
    : 0;

  const highlighted = isOver || isTargetColumn;

  return (
    <section
      ref={setNodeRef}
      aria-label={`Coluna ${STATUS_LABELS[colKey]}`}
      data-kanban-column={colKey}
      className={`rounded-2xl p-3 flex flex-col gap-2.5 min-h-[480px] border transition-[background-color,border-color] duration-150 ease-out motion-reduce:transition-none ${
        highlighted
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
            <span className="k-mono text-[0.6875rem] text-[var(--k-ink-muted)]">
              {avg}% méd.
            </span>
          )}
          <span className="k-mono text-xs font-bold px-2 py-0.5 rounded-full bg-[var(--k-surface)] text-[var(--k-ink)]">
            {colJobs.length}
          </span>
        </div>
      </div>

      <SortableContext items={itemIds} strategy={verticalListSortingStrategy}>
        <div className="space-y-2.5 flex-1">
          {colJobs.length === 0 ? (
            <div
              className={`rounded-xl p-6 text-center text-xs border border-dashed transition-colors ${
                highlighted
                  ? "border-[var(--k-border-strong)] text-[var(--k-ink)] bg-[var(--k-surface)]/50"
                  : "border-[var(--k-border-control)] text-[var(--k-ink-muted)]"
              }`}
            >
              {highlighted ? "Solte aqui para mover" : "Nenhuma vaga nesta etapa"}
            </div>
          ) : (
            colJobs.map((job) => (
              <SortableKanbanCard
                key={job.id}
                job={job}
                columnStatus={colKey}
                reduceMotion={reduceMotion}
                onSelect={() => onSelectJob(job.id)}
                onMoveStatus={(st) => onMoveStatus(job.id, st)}
              />
            ))
          )}
        </div>
      </SortableContext>
    </section>
  );
}

export interface KanbanBoardProps {
  jobs: Job[];
  isTabletOrUp: boolean;
  onSelectJob: (jobId: number) => void;
  onMoveStatus: (jobId: number, status: JobStatus) => void;
  onReorderKanban: (jobId: number, targetStatus: JobStatus, orderedIds: number[]) => void;
}

export function KanbanBoard({
  jobs,
  isTabletOrUp,
  onSelectJob,
  onMoveStatus,
  onReorderKanban,
}: KanbanBoardProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const [mobileKanbanCol, setMobileKanbanCol] = useState<JobStatus>("nova");
  const [activeId, setActiveId] = useState<number | null>(null);
  const [overColumn, setOverColumn] = useState<JobStatus | null>(null);
  const [draftColumns, setDraftColumns] = useState<ColumnMap | null>(null);
  const originRef = useRef<{ status: JobStatus; index: number } | null>(null);
  const draftColumnsRef = useRef<ColumnMap | null>(null);

  const jobsById = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs]);
  const baseColumns = useMemo(() => groupJobsByColumn(jobs), [jobs]);
  const columns = draftColumns ?? baseColumns;

  const setDraft = (next: ColumnMap | null) => {
    draftColumnsRef.current = next;
    setDraftColumns(next);
  };

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragStart = (event: DragStartEvent) => {
    const id = Number(event.active.id);
    if (Number.isNaN(id)) return;
    const snap = groupJobsByColumn(jobs);
    const originCol = findColumnForId(snap, id);
    if (!originCol) return;
    originRef.current = {
      status: originCol,
      index: snap[originCol].indexOf(id),
    };
    setActiveId(id);
    setOverColumn(originCol);
    setDraft(snap);
  };

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event;
    if (!over) {
      setOverColumn(null);
      return;
    }
    const current = draftColumnsRef.current;
    if (!current) return;

    const draggedId = Number(active.id);
    const activeCol = findColumnForId(current, draggedId);
    const targetCol = findColumnForId(current, over.id);

    if (!activeCol || !targetCol) return;
    setOverColumn(targetCol);

    if (activeCol === targetCol) return;

    const sourceItems = current[activeCol].filter((id) => id !== draggedId);
    const targetItems = current[targetCol].filter((id) => id !== draggedId);

    const overIsColumn = statusFromColumnId(over.id) !== null;
    let insertIndex = targetItems.length;
    if (!overIsColumn) {
      const overCardId = Number(over.id);
      const overIdx = targetItems.indexOf(overCardId);
      if (overIdx >= 0) {
        const activeTop =
          active.rect.current.translated?.top ?? active.rect.current.initial?.top ?? 0;
        const isBelowOver = activeTop > over.rect.top + over.rect.height / 2;
        insertIndex = isBelowOver ? overIdx + 1 : overIdx;
      }
    }

    const nextTargetItems = [
      ...targetItems.slice(0, insertIndex),
      draggedId,
      ...targetItems.slice(insertIndex),
    ];

    setDraft({
      ...current,
      [activeCol]: sourceItems,
      [targetCol]: nextTargetItems,
    });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    const current = draftColumnsRef.current;
    const origin = originRef.current;

    const resetDrag = () => {
      setActiveId(null);
      setOverColumn(null);
      setDraft(null);
      originRef.current = null;
    };

    if (!over || !current || !origin) {
      resetDrag();
      return;
    }

    const draggedId = Number(active.id);
    const currentCol = findColumnForId(current, draggedId);
    const targetCol = findColumnForId(current, over.id) ?? currentCol;

    if (!currentCol || !targetCol) {
      resetDrag();
      return;
    }

    let finalOrderedIds = current[targetCol];
    if (currentCol === targetCol) {
      const overIsColumn = statusFromColumnId(over.id) !== null;
      const oldIndex = current[targetCol].indexOf(draggedId);
      const newIndex = overIsColumn
        ? current[targetCol].length - 1
        : current[targetCol].indexOf(Number(over.id));
      if (oldIndex >= 0 && newIndex >= 0 && oldIndex !== newIndex) {
        finalOrderedIds = arrayMove(current[targetCol], oldIndex, newIndex);
      }
    }

    const finalIndex = finalOrderedIds.indexOf(draggedId);
    const changed = targetCol !== origin.status || finalIndex !== origin.index;

    resetDrag();

    if (changed && finalOrderedIds.length > 0) {
      onReorderKanban(draggedId, targetCol, finalOrderedIds);
    }
  };

  const handleDragCancel = () => {
    setActiveId(null);
    setOverColumn(null);
    setDraft(null);
    originRef.current = null;
  };

  const activeJob = activeId !== null ? jobsById.get(activeId) ?? null : null;

  if (!isTabletOrUp) {
    /* MODO 2B: KANBAN MOBILE (< 768px — Seletor de coluna em largura total) */
    const mobileJobs = columns[mobileKanbanCol]
      .map((id) => jobsById.get(id))
      .filter((j): j is Job => Boolean(j));

    return (
      <div className="space-y-3">
        <div
          role="tablist"
          aria-label="Colunas do funil"
          className="flex items-center gap-1.5 overflow-x-auto k-scroll pb-1"
        >
          {STATUS_ORDER.map((colKey) => {
            const count = columns[colKey].length;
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
                <span className="k-mono text-[0.6875rem] text-[var(--k-ink-muted)]">{count}</span>
              </button>
            );
          })}
        </div>

        <section aria-label={`Coluna ${STATUS_LABELS[mobileKanbanCol]}`} className="space-y-2.5">
          {mobileJobs.length === 0 ? (
            <div className="k-panel p-8 text-center text-xs text-[var(--k-ink-muted)]">
              Nenhuma vaga na etapa {STATUS_LABELS[mobileKanbanCol]}.
            </div>
          ) : (
            <AnimatePresence mode="popLayout" initial={false}>
              {mobileJobs.map((job) => (
                <motion.div
                  key={`${mobileKanbanCol}-${job.id}`}
                  layout={reduceMotion ? false : "position"}
                  initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={
                    reduceMotion
                      ? { opacity: 0, transition: { duration: 0 } }
                      : { opacity: 0, y: -6 }
                  }
                  transition={
                    reduceMotion
                      ? { duration: 0 }
                      : { duration: 0.18, ease: [0.23, 1, 0.32, 1] }
                  }
                >
                  <KanbanCardContent
                    job={job}
                    onSelect={() => onSelectJob(job.id)}
                    onMoveStatus={(st) => onMoveStatus(job.id, st)}
                  />
                </motion.div>
              ))}
            </AnimatePresence>
          )}
        </section>
      </div>
    );
  }

  /* MODO 2A: KANBAN DESKTOP/TABLET (@dnd-kit sortable + DragOverlay + teclado) */
  return (
    <div className="space-y-2">
      <p className="text-xs text-[var(--k-ink-muted)] m-0 px-1">
        Arraste os cards para reordenar ou mover entre colunas, ou use o botão Mover etapa em cada vaga.
      </p>
      <div className="overflow-x-auto k-scroll pb-2">
        <DndContext
          sensors={sensors}
          collisionDetection={kanbanCollisionDetection}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
          accessibility={{
            announcements: {
              onDragStart({ active }) {
                const j = jobsById.get(Number(active.id));
                return j ? `Segurando vaga ${j.title}. Use as setas para mover.` : "Segurando vaga.";
              },
              onDragOver({ active, over }) {
                if (!over) return "";
                const j = jobsById.get(Number(active.id));
                const col = findColumnForId(columns, over.id);
                return j && col ? `Vaga ${j.title} sobre a coluna ${STATUS_LABELS[col]}.` : "";
              },
              onDragEnd({ active, over }) {
                const j = jobsById.get(Number(active.id));
                if (!over) return j ? `Movimento de ${j.title} cancelado.` : "Movimento cancelado.";
                const col = findColumnForId(columns, over.id);
                return j && col ? `Vaga ${j.title} solta na coluna ${STATUS_LABELS[col]}.` : "Vaga reposicionada.";
              },
              onDragCancel({ active }) {
                const j = jobsById.get(Number(active.id));
                return j ? `Movimento de ${j.title} cancelado.` : "Movimento cancelado.";
              },
            },
          }}
        >
          <div className="grid grid-cols-5 gap-3 2xl:gap-4 min-w-[980px]">
            {STATUS_ORDER.map((colKey) => (
              <DroppableKanbanColumn
                key={colKey}
                colKey={colKey}
                itemIds={columns[colKey]}
                jobsById={jobsById}
                isTargetColumn={activeId !== null && overColumn === colKey}
                reduceMotion={reduceMotion}
                onSelectJob={onSelectJob}
                onMoveStatus={onMoveStatus}
              />
            ))}
          </div>

          <DragOverlay
            dropAnimation={
              reduceMotion
                ? null
                : {
                    duration: 180,
                    easing: "cubic-bezier(0.23, 1, 0.32, 1)",
                  }
            }
          >
            {activeJob ? (
              <div className={reduceMotion ? "" : "scale-[1.02]"}>
                <KanbanCardContent job={activeJob} interactive={false} isOverlay />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </div>
    </div>
  );
}
