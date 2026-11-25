import { useEffect, useState } from "react";

/** Hook reativo para media queries CSS, evitando leituras estáticas no render. */
export function useMediaQuery(query: string, defaultValue = false): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return defaultValue;
    }
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(query);
    setMatches(mql.matches);
    const onChange = (e: MediaQueryListEvent | { matches: boolean }) => setMatches(e.matches);
    mql.addEventListener("change", onChange as EventListener);
    return () => mql.removeEventListener("change", onChange as EventListener);
  }, [query]);

  return matches;
}
