import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import type { ToastMessage } from "../types";

export function Toasts({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss?: (id: number) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-20 md:bottom-5 right-3 sm:right-5 z-50 flex flex-col gap-2 max-w-[calc(100vw-1.5rem)] sm:max-w-md pointer-events-none"
      aria-label="Notificações"
    >
      {toasts.map((t) => {
        const isError = t.type === "error";
        const Icon = isError ? AlertCircle : t.type === "success" ? CheckCircle2 : Info;
        return (
          <div
            key={t.id}
            role={isError ? "alert" : "status"}
            aria-live={isError ? "assertive" : "polite"}
            className={`pointer-events-auto px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-3 border shadow-[var(--k-shadow-dialog)] ${
              isError
                ? "bg-[var(--k-surface)] text-[var(--k-danger-text)] border-[var(--k-danger-text)]"
                : "bg-[var(--k-surface)] text-[var(--k-ink)] border-[var(--k-border-strong)]"
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Icon
                size={15}
                strokeWidth={1.9}
                aria-hidden="true"
                className={isError ? "text-[var(--k-danger-text)] shrink-0" : "text-[var(--k-primary-text)] shrink-0"}
              />
              <span className="leading-snug">{t.text}</span>
            </span>

            <span className="flex items-center gap-1.5 shrink-0">
              {t.action && (
                <button
                  type="button"
                  onClick={() => {
                    t.action?.onClick();
                    onDismiss?.(t.id);
                  }}
                  className="k-press px-2.5 py-1 rounded-full text-xs font-bold cursor-pointer bg-[var(--k-primary-soft)] border border-[var(--k-border-strong)] text-[var(--k-primary-text)]"
                >
                  {t.action.label}
                </button>
              )}
              {onDismiss && (
                <button
                  type="button"
                  aria-label="Fechar notificação"
                  onClick={() => onDismiss(t.id)}
                  className="k-press min-w-7 min-h-7 rounded-lg inline-flex items-center justify-center cursor-pointer bg-transparent border-0 text-[var(--k-ink-muted)] hover:text-[var(--k-ink)]"
                >
                  <X size={14} strokeWidth={1.9} aria-hidden="true" />
                </button>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
