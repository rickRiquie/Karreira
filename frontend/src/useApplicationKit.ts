import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";
import type { ApplicationKit, KitField } from "./types";

export type KitMode = "local" | "ai";
export type KitSaveState = "idle" | "pending" | "saving" | "saved" | "error";

export const KIT_SAVE_DEBOUNCE_MS = 800;
export const BUSY_NOTICE = "A IA está ocupada com outra análise; tente em instantes.";

export interface KitConflict {
  mode: KitMode;
  message: string;
}

/** Texto novo do usuário: vira origem "user", marca como editado e limpa os avisos de exagero (ele assume). */
export function editField(field: KitField, text: string): KitField {
  return { ...field, text, origin: "user", edited: true, flags: [] };
}

/** Todos os campos editáveis do pacote, com o caminho usado nos flags (§4.1). */
export function kitFields(kit: ApplicationKit): Array<{ path: string; field: KitField }> {
  const out: Array<{ path: string; field: KitField }> = [
    { path: "cv.headline", field: kit.cv.headline },
    { path: "cv.summary", field: kit.cv.summary },
  ];
  kit.cv.experience.forEach((exp, i) =>
    exp.highlights.forEach((h, j) => out.push({ path: `cv.experience[${i}].highlights[${j}]`, field: h }))
  );
  out.push({ path: "recruiter_message", field: kit.recruiter_message });
  kit.answers.forEach((a, i) => out.push({ path: `answers[${i}].answer`, field: a.answer }));
  return out.filter((f) => Boolean(f.field));
}

/** Quantos trechos sinalizados pela IA ainda não foram revisados (editar o campo zera os dele). */
export function countKitFlags(kit: ApplicationKit | null): number {
  if (!kit) return 0;
  return kitFields(kit).reduce((n, { field }) => n + (field.flags?.length || 0), 0);
}

/**
 * Estado do pacote de UMA vaga. Gera só no clique (local ou IA), salva edições com debounce
 * e nunca perde edição em silêncio: troca de vaga, fechamento e download fazem flush antes.
 */
export function useApplicationKit(
  jobId: number | null,
  onHasKitChange?: (jobId: number, hasKit: boolean) => void
) {
  const onHasKitRef = useRef(onHasKitChange);
  onHasKitRef.current = onHasKitChange;
  const [kit, setKit] = useState<ApplicationKit | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [generating, setGenerating] = useState<KitMode | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [aiErrorKind, setAiErrorKind] = useState("");
  const [actionError, setActionError] = useState("");
  const [conflict, setConflict] = useState<KitConflict | null>(null);
  /** Aviso leve (429 de frequência, IA ocupada): não é erro grave. */
  const [notice, setNotice] = useState("");
  const [saveState, setSaveState] = useState<KitSaveState>("idle");
  const [saveError, setSaveError] = useState("");

  const kitRef = useRef<ApplicationKit | null>(null);
  const jobRef = useRef<number | null>(jobId);
  const timerRef = useRef<number | null>(null);
  const dirtyRef = useRef(false);
  const savingRef = useRef<Promise<boolean> | null>(null);

  const save = useCallback(async (): Promise<boolean> => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (savingRef.current) await savingRef.current;
    const current = kitRef.current;
    const id = jobRef.current;
    if (!dirtyRef.current || !current || id === null) return true;
    dirtyRef.current = false;
    setSaveState("saving");
    const run = (async () => {
      try {
        await api.updateKit(id, current);
        if (jobRef.current === id && !dirtyRef.current) {
          setSaveState("saved");
          setSaveError("");
        }
        return true;
      } catch (err) {
        dirtyRef.current = true; // continua pendente: o usuário pode tentar de novo
        if (jobRef.current === id) {
          setSaveState("error");
          setSaveError(err instanceof Error ? err.message : String(err));
        }
        return false;
      }
    })();
    savingRef.current = run;
    const ok = await run;
    savingRef.current = null;
    return ok;
  }, []);

  /** Grava já o que estiver pendente (antes de baixar, marcar como enviada, regenerar ou fechar). */
  const flush = useCallback(() => save(), [save]);

  useEffect(() => {
    jobRef.current = jobId;
    setKit(null);
    kitRef.current = null;
    setLoaded(false);
    setLoadError("");
    setWarnings([]);
    setAiErrorKind("");
    setActionError("");
    setConflict(null);
    setNotice("");
    setSaveState("idle");
    setSaveError("");
    if (jobId === null) return;
    let cancelled = false;
    api
      .getKit(jobId)
      .then((res) => {
        if (cancelled) return;
        kitRef.current = res.kit ?? null;
        setKit(res.kit ?? null);
        setLoaded(true);
        onHasKitRef.current?.(jobId, Boolean(res.kit));
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : String(err));
        setLoaded(true);
      });
    return () => {
      cancelled = true;
      // Troca de vaga ou desmontagem: grava a edição pendente da vaga anterior.
      if (dirtyRef.current && kitRef.current) {
        const pending = kitRef.current;
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = null;
        dirtyRef.current = false;
        void api.updateKit(jobId, pending).catch(() => undefined);
      }
    };
  }, [jobId]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      void save();
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [save]);

  const edit = useCallback(
    (updater: (k: ApplicationKit) => ApplicationKit) => {
      const current = kitRef.current;
      if (!current) return;
      const next = updater(current);
      kitRef.current = next;
      setKit(next);
      dirtyRef.current = true;
      setSaveState("pending");
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        void save();
      }, KIT_SAVE_DEBOUNCE_MS);
    },
    [save]
  );

  const generate = useCallback(
    async (mode: KitMode, overwriteEdits = false) => {
      const id = jobRef.current;
      if (id === null) return;
      setActionError("");
      setNotice("");
      setConflict(null);
      const saved = await save();
      if (!saved) {
        setActionError("Suas edições ainda não foram salvas. Tente salvar de novo antes de gerar outro pacote.");
        return;
      }
      setGenerating(mode);
      try {
        const res = await api.createKit(id, { mode, overwrite_edits: overwriteEdits });
        if (jobRef.current !== id) return;
        kitRef.current = res.kit;
        setKit(res.kit);
        onHasKitRef.current?.(id, true);
        setWarnings(res.warnings || []);
        setAiErrorKind(res.ai_error_kind || "");
        setSaveState("idle");
      } catch (err) {
        if (jobRef.current !== id) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (err instanceof ApiError && err.status === 409 && err.body.has_edits === true) {
          setConflict({ mode, message: msg });
        } else if (err instanceof ApiError && err.status === 409 && err.body.ai_error_kind === "busy") {
          setNotice(BUSY_NOTICE);
        } else if (err instanceof ApiError && err.status === 429) {
          setNotice(msg || "Aguarde alguns segundos para gerar de novo com IA nesta vaga.");
        } else {
          setActionError(msg);
        }
      } finally {
        if (jobRef.current === id) setGenerating(null);
      }
    },
    [save]
  );

  /** Apaga o pacote salvo desta vaga (DELETE) e descarta edições pendentes dele. */
  const remove = useCallback(async () => {
    const id = jobRef.current;
    if (id === null) return false;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    dirtyRef.current = false;
    try {
      await api.deleteKit(id);
      if (jobRef.current !== id) return true;
      kitRef.current = null;
      setKit(null);
      setSaveState("idle");
      onHasKitRef.current?.(id, false);
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      return false;
    }
  }, []);

  return {
    kit,
    remove,
    loaded,
    loadError,
    generating,
    warnings,
    aiErrorKind,
    actionError,
    conflict,
    notice,
    dismissConflict: () => setConflict(null),
    saveState,
    saveError,
    edit,
    flush,
    generate,
  };
}

export type ApplicationKitState = ReturnType<typeof useApplicationKit>;
