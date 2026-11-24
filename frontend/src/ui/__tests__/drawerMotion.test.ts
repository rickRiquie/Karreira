import { afterEach, describe, expect, it } from "vitest";
import { DRAWER_CLOSE_EASE, DRAWER_CLOSE_SECONDS, DRAWER_OPEN_EASE, DRAWER_OPEN_SECONDS, measureCard, shrinkTo } from "../JobDetail";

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

  it("encolhe até o tamanho real do card, sem achatar o painel", () => {
    const exit = shrinkTo({ left: 100, top: 200, width: 250, height: 120 })!;
    expect(exit).not.toBeNull();
    expect(exit.left).toBe(100);
    expect(exit.top).toBe(200);
    expect(exit.width).toBe(250);
    expect(exit.height).toBe(120);
    expect(exit.scaleX).toBeUndefined();
    expect(exit.scaleY).toBeUndefined();
  });

  it("só dissolve no card no fim, sem ficar um quadro escuro parado", () => {
    const exit = shrinkTo({ left: 100, top: 200, width: 250, height: 120 })!;
    const opacity = exit.opacity as number[];
    expect(opacity[0]).toBe(1);
    expect(opacity[opacity.length - 1]).toBe(0);
    const times = (exit.transition as { opacity: { times: number[] } }).opacity.times;
    expect(times[times.length - 2]).toBeGreaterThanOrEqual(0.7);
  });

  it("fechar tem ritmo parecido com abrir, sem parecer um corte", () => {
    expect(DRAWER_CLOSE_SECONDS).toBeGreaterThanOrEqual(0.4);
    expect(DRAWER_OPEN_SECONDS).toBeGreaterThanOrEqual(0.45);
    expect(Math.abs(DRAWER_OPEN_SECONDS - DRAWER_CLOSE_SECONDS)).toBeLessThanOrEqual(0.1);
    const exit = shrinkTo({ left: 100, top: 200, width: 250, height: 120 })!;
    expect((exit.transition as { duration: number }).duration).toBe(DRAWER_CLOSE_SECONDS);
  });

  it("começa suave: a curva não joga metade do caminho no primeiro instante", () => {
    // cubic-bezier(x1, y1, x2, y2): y1 = 0 faz o movimento começar devagar, sem salto.
    expect(DRAWER_OPEN_EASE[1]).toBe(0);
    expect(DRAWER_CLOSE_EASE[1]).toBe(0);
    const exit = shrinkTo({ left: 100, top: 200, width: 250, height: 120 })!;
    expect((exit.transition as { ease: readonly number[] }).ease).toEqual(DRAWER_CLOSE_EASE);
  });

  it("mede também a cor de fundo do card, para o painel virar ele", () => {
    const el = placeCard(8, { left: 10, top: 20, width: 200, height: 100 });
    el.style.backgroundColor = "rgb(52, 48, 52)";
    expect(measureCard(8)?.background).toBe("rgb(52, 48, 52)");
  });

  it("ao voltar, o painel assume a cara do card: sem vidro, sombra nem barra de rolagem", () => {
    const exit = shrinkTo({ left: 100, top: 200, width: 250, height: 120, background: "rgb(52, 48, 52)" })!;
    expect(exit.backgroundColor).toBe("rgb(52, 48, 52)");
    expect(exit.backdropFilter).toBe("blur(0px)");
    expect(String(exit.boxShadow)).toMatch(/rgba\(0, 0, 0, 0\)/);
    expect(exit.overflowY).toBe("hidden");
  });

  it("card fora da tela: não encolhe para lá", () => {
    expect(shrinkTo({ left: 100, top: window.innerHeight + 50, width: 250, height: 120 })).toBeNull();
    expect(shrinkTo({ left: 100, top: -400, width: 250, height: 120 })).toBeNull();
    expect(shrinkTo(null)).toBeNull();
  });
});
