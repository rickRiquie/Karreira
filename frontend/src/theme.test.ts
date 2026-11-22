import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readThemeChoice, resolveTheme, saveThemeChoice, useTheme } from "./theme";

function mockMatchMedia(initialDark: boolean) {
  let listener: ((e: { matches: boolean }) => void) | null = null;
  const mql = {
    matches: initialDark,
    addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => (listener = fn),
    removeEventListener: () => (listener = null),
  };
  vi.stubGlobal("matchMedia", () => mql);
  return (dark: boolean) => {
    mql.matches = dark;
    listener?.({ matches: dark });
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("tema", () => {
  it("resolve 'system' pelo sistema", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("cai para 'system' quando o armazenamento está bloqueado", () => {
    vi.spyOn(localStorage, "getItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    expect(readThemeChoice()).toBe("system");
    expect(() => saveThemeChoice("dark")).not.toThrow();
  });

  it("acompanha o sistema sem recarregar quando a escolha é 'system'", () => {
    const setSystemDark = mockMatchMedia(false);
    const { result } = renderHook(() => useTheme());
    expect(result.current.resolved).toBe("light");
    act(() => setSystemDark(true));
    expect(result.current.resolved).toBe("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("guarda a escolha manual", () => {
    mockMatchMedia(false);
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setChoice("dark"));
    expect(readThemeChoice()).toBe("dark");
    expect(result.current.resolved).toBe("dark");
  });
});

describe("ciclo do botão de tema", () => {
  it("claro → escuro → sistema → claro", async () => {
    const { nextThemeChoice } = await import("./theme");
    expect(nextThemeChoice("light")).toBe("dark");
    expect(nextThemeChoice("dark")).toBe("system");
    expect(nextThemeChoice("system")).toBe("light");
  });
});
