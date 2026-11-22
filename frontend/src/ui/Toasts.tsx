import type { ToastMessage } from "../types";

export function Toasts({ toasts }: { toasts: ToastMessage[] }) {
  return (
    <div className="k-toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`k-toast k-rise${t.type === "error" ? " error" : ""}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
