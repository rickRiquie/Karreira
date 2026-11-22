import "@testing-library/jest-dom/vitest";

// Node 26 expõe um localStorage global próprio (indefinido sem --localstorage-file) que
// encobre o do jsdom; nos testes usamos um armazenamento em memória equivalente.
if (typeof globalThis.localStorage === "undefined" || globalThis.localStorage === null) {
  const data = new Map<string, string>();
  const memoryStorage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    key: (i: number) => Array.from(data.keys())[i] ?? null,
    removeItem: (key: string) => void data.delete(key),
    setItem: (key: string, value: string) => void data.set(key, String(value)),
  };
  Object.defineProperty(globalThis, "localStorage", { value: memoryStorage, configurable: true });
}
