import type { ClientRect, CollisionDetection, DroppableContainer } from "@dnd-kit/core";
import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api";
import type { Job, Stats } from "../../types";
import { applyKanbanReorder, useKarreira } from "../../useKarreira";
import { groupJobsByColumn, KanbanBoard, kanbanCollisionDetection } from "../KanbanBoard";
import { job, profile, tracks } from "./fixtures";

function makeJob(id: number, overrides: Partial<Job> = {}): Job {
  return {
    ...job,
    id,
    title: `Vaga ${id}`,
    company: `Empresa ${id}`,
    status: "nova",
    ...overrides,
  };
}

function makeRect(left: number, top: number, width: number, height: number): ClientRect {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

function makeDroppable(
  id: string | number,
  rect: ClientRect,
  data: Record<string, unknown>
): DroppableContainer {
  return {
    id,
    key: id,
    disabled: false,
    node: { current: null },
    rect: { current: rect },
    data: { current: data },
  } as DroppableContainer;
}

const baseStats: Stats = {
  total: 3,
  high_match: 2,
  gemini_analyzed: 1,
  heuristic_only: 2,
  by_status: { nova: 2, salva: 1, aplicada: 0, entrevista: 0, ignorada: 0 },
};

describe("KanbanBoard (@dnd-kit)", () => {
  it("renderiza as 5 colunas respeitando position 1-based antes de position=0 e dispara seleção ao clicar no card", () => {
    const onSelectJob = vi.fn();
    const jobs = [
      makeJob(9, { status: "nova", position: 0, title: "Nova sem ordem" }),
      makeJob(10, { status: "nova", position: 2, title: "Segunda posicionada" }),
      makeJob(11, { status: "nova", position: 1, title: "Primeira posicionada" }),
      makeJob(12, { status: "salva", position: 1, title: "Vaga Salva" }),
    ];

    render(
      <KanbanBoard
        jobs={jobs}
        isTabletOrUp
        onSelectJob={onSelectJob}
        onMoveStatus={vi.fn()}
        onReorderKanban={vi.fn()}
      />
    );

    const novaCol = screen.getByRole("region", { name: "Coluna Nova" });
    const cardsInNova = novaCol.querySelectorAll("[data-job-card]");
    expect(Array.from(cardsInNova).map((el) => el.getAttribute("data-job-card"))).toEqual([
      "11",
      "10",
      "9",
    ]);

    const firstBtn = cardsInNova[0].querySelector("button");
    expect(firstBtn).not.toBeNull();
    fireEvent.click(firstBtn!);
    expect(onSelectJob).toHaveBeenCalledWith(11);

    // Alça de arraste dedicada tem touch-none
    const handle = within(novaCol).getByRole("button", { name: "Reordenar vaga Primeira posicionada" });
    expect(handle.className).toContain("touch-none");

    // Coluna vazia exibe estado pronto para soltar
    expect(screen.getByRole("region", { name: "Coluna Entrevista" })).toHaveTextContent(
      "Nenhuma vaga nesta etapa"
    );
  });

  it("permite mover etapa pelo menu Mover etapa e preserva abas no mobile (< 768px)", () => {
    const onMoveStatus = vi.fn();
    const jobs = [
      makeJob(1, { status: "nova", title: "Dev Back-end" }),
      makeJob(2, { status: "salva", title: "Dev Front-end" }),
    ];

    const { rerender } = render(
      <KanbanBoard
        jobs={jobs}
        isTabletOrUp
        onSelectJob={vi.fn()}
        onMoveStatus={onMoveStatus}
        onReorderKanban={vi.fn()}
      />
    );

    const novaCol = screen.getByRole("region", { name: "Coluna Nova" });
    fireEvent.click(within(novaCol).getByRole("button", { name: /Mover etapa/ }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Aplicada" }));
    expect(onMoveStatus).toHaveBeenCalledWith(1, "aplicada");

    rerender(
      <KanbanBoard
        jobs={jobs}
        isTabletOrUp={false}
        onSelectJob={vi.fn()}
        onMoveStatus={onMoveStatus}
        onReorderKanban={vi.fn()}
      />
    );
    const tabs = screen.getByRole("tablist", { name: "Colunas do funil" });
    fireEvent.click(within(tabs).getByRole("tab", { name: /Salva/ }));
    expect(screen.getByText("Dev Front-end")).toBeInTheDocument();
  });

  it("groupJobsByColumn coloca position 1, 2 antes de position 0/undefined e applyKanbanReorder gera posições 1-based", () => {
    const jobs = [
      makeJob(100, { status: "nova", position: 0 }),
      makeJob(101, { status: "nova", position: undefined }),
      makeJob(1, { status: "nova", position: 2 }),
      makeJob(2, { status: "nova", position: 1 }),
      makeJob(3, { status: "salva", position: 1 }),
    ];

    expect(groupJobsByColumn(jobs).nova).toEqual([2, 1, 100, 101]);

    const reorderedSame = applyKanbanReorder(jobs, 1, "nova", [1, 2, 100, 101]);
    expect(groupJobsByColumn(reorderedSame).nova).toEqual([1, 2, 100, 101]);
    expect(reorderedSame.find((j) => j.id === 1)?.position).toBe(1);
    expect(reorderedSame.find((j) => j.id === 2)?.position).toBe(2);
    expect(reorderedSame.find((j) => j.id === 100)?.position).toBe(3);
    expect(reorderedSame.find((j) => j.id === 101)?.position).toBe(4);

    const movedCross = applyKanbanReorder(jobs, 2, "salva", [3, 2]);
    expect(groupJobsByColumn(movedCross).salva).toEqual([3, 2]);
    expect(movedCross.find((j) => j.id === 3)?.position).toBe(1);
    expect(movedCross.find((j) => j.id === 2)?.status).toBe("salva");
    expect(movedCross.find((j) => j.id === 2)?.position).toBe(2);
  });

  it("kanbanCollisionDetection prioriza cards sobre coluna, resolve gaps entre cards e mantém coluna vazia/rodapé", () => {
    const colNovaRect = makeRect(0, 0, 220, 500);
    const colSalvaRect = makeRect(240, 0, 220, 500);
    const card1Rect = makeRect(10, 60, 200, 100); // y: 60..160
    const card2Rect = makeRect(10, 170, 200, 100); // y: 170..270 (gap: 160..170)

    const colNova = makeDroppable("col:nova", colNovaRect, { type: "column", status: "nova" });
    const colSalva = makeDroppable("col:salva", colSalvaRect, { type: "column", status: "salva" });
    const card1 = makeDroppable(1, card1Rect, { type: "card", status: "nova" });
    const card2 = makeDroppable(2, card2Rect, { type: "card", status: "nova" });

    const droppableContainers = [colNova, card1, card2, colSalva];
    const droppableRects = new Map<string | number, ClientRect>([
      ["col:nova", colNovaRect],
      [1, card1Rect],
      [2, card2Rect],
      ["col:salva", colSalvaRect],
    ]);

    const runCollision = (pointer: { x: number; y: number }) => {
      const collisionRect = makeRect(pointer.x - 10, pointer.y - 10, 20, 20);
      const args = {
        active: { id: 99, data: { current: {} }, rect: { current: { initial: collisionRect, translated: collisionRect } } },
        collisionRect,
        droppableRects,
        droppableContainers,
        pointerCoordinates: pointer,
      } as Parameters<CollisionDetection>[0];
      return kanbanCollisionDetection(args);
    };

    // 1. Ponteiro sobre card2 dentro da col:nova -> prioriza card 2, não col:nova
    expect(runCollision({ x: 100, y: 200 })[0]?.id).toBe(2);

    // 2. Ponteiro exatamente no gap (y=164) entre card1 (60..160) e card2 (170..270) -> resolve para card mais próximo (1)
    expect(runCollision({ x: 100, y: 164 })[0]?.id).toBe(1);

    // 3. Ponteiro abaixo do último card da coluna (y=360 > 270) -> retorna col:nova (inserir no fim)
    expect(runCollision({ x: 100, y: 360 })[0]?.id).toBe("col:nova");

    // 4. Ponteiro em coluna vazia (col:salva) -> retorna col:salva
    expect(runCollision({ x: 320, y: 120 })[0]?.id).toBe("col:salva");
  });
});

describe("useKarreira: reordenação do Kanban e rollback", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    try {
      localStorage.clear();
    } catch {
      // ignora em ambiente restrito
    }
  });

  function mockBootstrap(initialJobs: Job[]) {
    vi.spyOn(api, "health").mockResolvedValue({
      ok: true,
      gemini_configured: false,
      gemini_model: "gemini-2.5-flash",
    });
    vi.spyOn(api, "listRuns").mockResolvedValue({ runs: [] });
    vi.spyOn(api, "getProfile").mockResolvedValue({ profile });
    vi.spyOn(api, "getSettings").mockResolvedValue({
      settings: {
        gemini_configured: false,
        gemini_api_key_masked: "",
        gemini_model: "gemini-2.5-flash",
        github_configured: false,
        github_token_masked: "",
        host: "127.0.0.1",
        port: 8765,
        max_ai_analyses_per_run: 10,
      },
    });
    vi.spyOn(api, "listTracks").mockResolvedValue({ tracks });
    vi.spyOn(api, "searchStatus").mockResolvedValue({
      search: { running: false, started_at: "", last_result: null, last_error: "" },
      last_run: null,
      stats: baseStats,
    });
    return vi.spyOn(api, "listJobs").mockResolvedValue({ jobs: initialJobs, stats: baseStats });
  }

  it("envia sort=manual no modo kanban, usa position 1-based de res.job e faz rollback em erro", async () => {
    try {
      localStorage.setItem("karreira_view_mode", "kanban");
    } catch {
      // fallback se storage não existir
    }

    const initialJobs = [
      makeJob(1, { status: "nova", position: 1 }),
      makeJob(2, { status: "nova", position: 2 }),
      makeJob(3, { status: "salva", position: 1 }),
    ];
    const listSpy = mockBootstrap(initialJobs);

    const movedStats: Stats = {
      ...baseStats,
      by_status: { ...baseStats.by_status, nova: 1, salva: 2 },
    };
    const reorderSpy = vi
      .spyOn(api, "reorderJobs")
      .mockResolvedValueOnce({
        job: { ...initialJobs[0], status: "salva", position: 1 },
        stats: movedStats,
      })
      .mockRejectedValueOnce(new Error("Falha ao persistir ordem"));

    const { result } = renderHook(() => useKarreira());

    await vi.waitFor(() => expect(result.current.jobs).toHaveLength(3));
    if (result.current.viewMode !== "kanban") {
      act(() => result.current.setViewMode("kanban"));
    }
    await vi.waitFor(() =>
      expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ sort: "manual" }))
    );

    // 1. Reordenação bem-sucedida entre colunas (1-based)
    await act(async () => {
      await result.current.handleReorderKanban(1, "salva", [1, 3]);
    });
    expect(reorderSpy).toHaveBeenNthCalledWith(1, {
      job_id: 1,
      status: "salva",
      ordered_ids: [1, 3],
    });
    expect(result.current.jobs.find((j) => j.id === 1)?.status).toBe("salva");
    expect(result.current.jobs.find((j) => j.id === 1)?.position).toBe(1);
    expect(result.current.jobs.find((j) => j.id === 3)?.position).toBe(2);
    expect(result.current.stats?.by_status.salva).toBe(2);

    // 2. Erro na API aciona rollback do snapshot e exibe toast de erro
    await act(async () => {
      await result.current.handleReorderKanban(2, "aplicada", [2]);
    });
    expect(reorderSpy).toHaveBeenNthCalledWith(2, {
      job_id: 2,
      status: "aplicada",
      ordered_ids: [2],
    });
    expect(result.current.jobs.find((j) => j.id === 2)?.status).toBe("nova");
    expect(result.current.stats?.by_status.aplicada).toBe(0);
    expect(
      result.current.toasts.some((t) => t.type === "error" && t.text.includes("Falha ao persistir"))
    ).toBe(true);
  });
});
