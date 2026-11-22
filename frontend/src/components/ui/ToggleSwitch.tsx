import { motion } from "framer-motion";

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
}

export function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: ToggleSwitchProps) {
  return (
    <div
      className={`flex items-center justify-between gap-3 select-none ${
        disabled ? "opacity-55 cursor-not-allowed" : "cursor-pointer"
      }`}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
    >
      {(label || description) && (
        <div className="min-w-0 flex-1">
          {label && (
            <div className="text-sm font-medium leading-snug" style={{ color: "var(--text-primary)" }}>
              {label}
            </div>
          )}
          {description && (
            <div className="text-xs leading-snug mt-0.5" style={{ color: "var(--text-muted)" }}>
              {description}
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label || "Alternar opção"}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) onChange(!checked);
        }}
        className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
        style={{
          backgroundColor: checked ? "var(--accent-emerald)" : "var(--bg-subtle)",
          border: checked
            ? "1px solid var(--accent-emerald)"
            : "1px solid var(--border-strong)",
        }}
      >
        <motion.span
          initial={false}
          animate={{ x: checked ? 20 : 0 }}
          transition={{ type: "spring", stiffness: 520, damping: 32 }}
          className="inline-block h-4.5 w-4.5 rounded-full shadow-xs"
          style={{
            backgroundColor: checked ? "#ffffff" : "var(--text-muted)",
          }}
        />
      </button>
    </div>
  );
}
