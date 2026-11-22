import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import type { ToastMessage } from "../types";

interface ToastStackProps {
  toasts: ToastMessage[];
}

export function ToastStack({ toasts }: ToastStackProps) {
  return (
    <div
      className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm pointer-events-none"
      aria-live="polite"
    >
      <AnimatePresence>
        {toasts.map((toast) => {
          const Icon =
            toast.type === "success"
              ? CheckCircle2
              : toast.type === "error"
                ? AlertCircle
                : Info;

          const tone =
            toast.type === "success"
              ? {
                  color: "var(--status-success)",
                  bg: "var(--status-success-bg)",
                  border: "var(--status-success)",
                }
              : toast.type === "error"
                ? {
                    color: "var(--status-danger)",
                    bg: "var(--status-danger-bg)",
                    border: "var(--status-danger)",
                  }
                : {
                    color: "var(--accent-link)",
                    bg: "var(--accent-cobalt-soft)",
                    border: "var(--accent-link)",
                  };

          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 16, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.95 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="glass-panel-strong pointer-events-auto relative overflow-hidden flex items-center gap-3 rounded-2xl px-4 py-3 text-sm"
              style={{
                borderLeft: `4px solid ${tone.border}`,
                color: "var(--text-primary)",
              }}
            >
              <span
                className="w-7 h-7 rounded-xl flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: tone.bg,
                  color: tone.color,
                }}
              >
                <Icon className="w-4 h-4" />
              </span>
              <span className="font-medium leading-snug">{toast.text}</span>

              <motion.div
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: 4.2, ease: "linear" }}
                className="absolute bottom-0 left-0 right-0 h-[2px] origin-left"
                style={{ backgroundColor: tone.color }}
              />
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
