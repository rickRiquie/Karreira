import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { nextThemeChoice, readThemeChoice, resolveTheme, saveThemeChoice, useTheme } from "./theme";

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
  it("é dark-first por padrão", () => {
    mockMatchMedia(false);
    expect(readThemeChoice()).toBe("dark");
    const { result } = renderHook(() => useTheme());
    expect(result.current.choice).toBe("dark");
    expect(result.current.resolved).toBe("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("resolve 'system' pelo sistema", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("cai para 'dark' quando o armazenamento está bloqueado", () => {
    vi.spyOn(localStorage, "getItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    expect(readThemeChoice()).toBe("dark");
    expect(() => saveThemeChoice("light")).not.toThrow();
  });

  it("acompanha o sistema sem recarregar quando a escolha é 'system'", () => {
    saveThemeChoice("system");
    const setSystemDark = mockMatchMedia(false);
    const { result } = renderHook(() => useTheme());
    expect(result.current.resolved).toBe("light");
    act(() => setSystemDark(true));
    expect(result.current.resolved).toBe("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("guarda a escolha manual", () => {
    mockMatchMedia(true);
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setChoice("light"));
    expect(readThemeChoice()).toBe("light");
    expect(result.current.resolved).toBe("light");
  });
});

describe("ciclo do botão de tema", () => {
  it("escuro → claro → sistema → escuro", () => {
    expect(nextThemeChoice("dark")).toBe("light");
    expect(nextThemeChoice("light")).toBe("system");
    expect(nextThemeChoice("system")).toBe("dark");
  });
});
