import { AnimatePresence, motion } from "framer-motion";
import type { ToastMessage } from "../types";

export function Toasts({ toasts }: { toasts: ToastMessage[] }) {
  return (
    <div
      className="fixed bottom-20 md:bottom-5 right-4 sm:right-5 z-50 flex flex-col gap-2 max-w-[calc(100vw-2rem)] sm:max-w-sm pointer-events-none"
      role="status"
      aria-live="polite"
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className={`pointer-events-auto px-4 py-2.5 rounded-xl text-xs font-semibold shadow-lg flex items-center gap-2 border ${
              t.type === "error"
                ? "bg-[var(--k-danger-soft)] text-[var(--k-danger)] border-[var(--k-danger)] backdrop-blur-md"
                : "bg-[var(--k-primary)] text-[var(--k-on-primary)] border-[var(--k-border-strong)]"
            }`}
          >
            <span aria-hidden="true">{t.type === "error" ? "!" : "✦"}</span>
            <span>{t.text}</span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
