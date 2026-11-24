import { afterEach, describe, expect, it } from "vitest";
import { measureCard, shrinkTo } from "../JobDetail";

function placeCard(id: number, rect: { left: number; top: number; width: number; height: number }) {
  const el = document.createElement("div");
  el.setAttribute("data-job-card", String(id));
  el.getBoundingClientRect = () =>
    ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top }) as DOMRect;
  document.body.appendChild(el);
  return el;
}

describe("detalhe voltando para o card", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("mede o card onde ele está agora, não onde estava ao abrir", () => {
    const el = placeCard(7, { left: 100, top: 200, width: 250, height: 120 });
    expect(measureCard(7)).toEqual({ left: 100, top: 200, width: 250, height: 120 });
    el.getBoundingClientRect = () =>
      ({ left: 600, top: 80, width: 250, height: 120, right: 850, bottom: 200, x: 600, y: 80 }) as DOMRect;
    expect(measureCard(7)).toEqual({ left: 600, top: 80, width: 250, height: 120 });
  });

  it("sem card na tela não há para onde voltar", () => {
    expect(measureCard(99)).toBeNull();
    expect(measureCard(null)).toBeNull();
  });

  it("encolhe até o card e some no fim, sem ficar um quadro escuro parado", () => {
    const exit = shrinkTo({ left: 100, top: 200, width: 250, height: 120 });
    expect(exit).not.toBeNull();
    const opacity = exit!.opacity as number[];
    expect(opacity[0]).toBe(1);
    expect(opacity[opacity.length - 1]).toBe(0);
    expect(exit!.y).toBe(200);
  });

  it("card fora da tela: não encolhe para lá", () => {
    expect(shrinkTo({ left: 100, top: window.innerHeight + 50, width: 250, height: 120 })).toBeNull();
    expect(shrinkTo({ left: 100, top: -400, width: 250, height: 120 })).toBeNull();
    expect(shrinkTo(null)).toBeNull();
  });
});
