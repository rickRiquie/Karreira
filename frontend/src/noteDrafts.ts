/** Rascunhos de anotação por vaga, só em memória e fora da ficha.
 *  O texto fica aqui até o servidor confirmar exatamente aquele texto; trocar de vaga, de modo ou de aba
 *  não o descarta. Cada vaga tem no máximo um salvamento em andamento por vez, então a ordem é garantida. */

export interface NoteDraft {
  text: string;
  /** dirty: aguardando autosave · saving: em andamento · error: a última tentativa falhou. */
  state: "dirty" | "saving" | "error";
}

export type SaveNote = (jobId: number, text: string, opts: { silent: boolean }) => void | Promise<void>;

interface Entry {
  draft: NoteDraft;
  timer: number | null;
  inFlight: Promise<boolean> | null;
  /** Já houve tentativa de salvar: o servidor pode ter recebido um texto diferente do original. */
  attempted: boolean;
  /** Pediram novo salvamento enquanto outro estava em andamento. */
  again: boolean;
  silent: boolean;
}

export const NOTE_AUTOSAVE_MS = 700;

export class NoteDrafts {
  private entries = new Map<number, Entry>();
  private held = new Set<number>();
  private listeners = new Set<() => void>();

  constructor(private save: SaveNote) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get = (jobId: number): NoteDraft | undefined => this.entries.get(jobId)?.draft;

  hasPending = () => this.entries.size > 0;

  /** A falha desta vaga ainda interessa? (não, se ela foi ou está sendo excluída) */
  isActive = (jobId: number) => this.entries.has(jobId) && !this.held.has(jobId);

  /** Registra a edição e agenda o salvamento. `saved` é o texto hoje gravado na vaga. */
  edit(jobId: number, text: string, saved: string) {
    let entry = this.entries.get(jobId);
    if (entry && !entry.attempted && text === saved) {
      this.discard(jobId);
      return;
    }
    if (!entry) {
      if (text === saved) return;
      entry = {
        draft: { text, state: "dirty" },
        timer: null, inFlight: null, attempted: false, again: false, silent: true,
      };
      this.entries.set(jobId, entry);
    }
    this.update(entry, { text, state: entry.inFlight ? "saving" : "dirty" });
    if (entry.timer !== null) window.clearTimeout(entry.timer);
    entry.timer = window.setTimeout(() => void this.flush(jobId), NOTE_AUTOSAVE_MS);
  }

  /** Salva já. Resolve true quando não sobra nada pendente; nunca rejeita. */
  flush(jobId: number, opts: { silent?: boolean } = {}): Promise<boolean> {
    const entry = this.entries.get(jobId);
    if (!entry) return Promise.resolve(true);
    this.clearTimer(entry);
    if (opts.silent === false) entry.silent = false;
    if (entry.inFlight) {
      entry.again = true;
      return entry.inFlight;
    }
    if (this.held.has(jobId)) return Promise.resolve(false);
    entry.inFlight = this.run(jobId, entry);
    return entry.inFlight;
  }

  /** Segura os salvamentos da vaga enquanto a exclusão dela está em andamento. */
  hold(jobId: number) {
    this.held.add(jobId);
    const entry = this.entries.get(jobId);
    if (entry) this.clearTimer(entry);
  }

  /** A exclusão falhou: volta a salvar o que ficou pendente. */
  release(jobId: number) {
    this.held.delete(jobId);
    void this.flush(jobId);
  }

  /** Esquece o rascunho; uma resposta que chegue depois é ignorada. */
  discard(jobId: number) {
    const entry = this.entries.get(jobId);
    if (entry) this.clearTimer(entry);
    this.entries.delete(jobId);
    this.held.delete(jobId);
    this.emit();
  }

  /** Descarta todos os rascunhos em memória (ex.: ao apagar dados e recomeçar). */
  clearAll() {
    for (const entry of this.entries.values()) {
      this.clearTimer(entry);
    }
    this.entries.clear();
    this.held.clear();
    this.emit();
  }

  private async run(jobId: number, entry: Entry): Promise<boolean> {
    for (;;) {
      const sent = entry.draft.text;
      entry.again = false;
      entry.attempted = true;
      const silent = entry.silent;
      entry.silent = true;
      this.update(entry, { text: sent, state: "saving" });
      let ok = true;
      try {
        await this.save(jobId, sent, { silent });
      } catch {
        ok = false; // quem salva já avisou; o texto continua no rascunho
      }
      if (this.entries.get(jobId) !== entry) return ok; // descartado no meio do caminho
      const newer = entry.draft.text !== sent;
      if (ok && !newer) {
        this.clearTimer(entry);
        this.entries.delete(jobId);
        this.emit();
        return true;
      }
      if (newer && entry.again && !this.held.has(jobId)) {
        this.clearTimer(entry);
        continue;
      }
      entry.inFlight = null;
      this.update(entry, { text: entry.draft.text, state: newer ? "dirty" : "error" });
      return false;
    }
  }

  private clearTimer(entry: Entry) {
    if (entry.timer !== null) window.clearTimeout(entry.timer);
    entry.timer = null;
  }

  private update(entry: Entry, draft: NoteDraft) {
    entry.draft = draft;
    this.emit();
  }

  private emit() {
    this.listeners.forEach((l) => l());
  }
}
