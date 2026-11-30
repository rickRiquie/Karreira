import { Check, ChevronDown } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";

export interface FilterSelectOption {
  value: string;
  label: string;
}

export interface FilterSelectProps {
  ariaLabel: string;
  value: string;
  options: FilterSelectOption[];
  onChange: (value: string) => void;
  /** Alinhamento preferencial do menu; ajusta automaticamente se encostar na borda da tela. */
  align?: "left" | "right";
  /** Destaca o botão quando um valor não-vazio está selecionado. */
  highlightActive?: boolean;
}

/** Picklist acessível (listbox) no sistema visual Pedra & Areia / Sálvia Quieta. */
export function FilterSelect({
  ariaLabel,
  value,
  options,
  onChange,
  align = "left",
  highlightActive = false,
}: FilterSelectProps) {
  const listboxId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const listboxRef = useRef<HTMLUListElement | null>(null);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);

  const [open, setOpen] = useState(false);
  const [resolvedAlign, setResolvedAlign] = useState<"left" | "right">(align);

  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const [activeIndex, setActiveIndex] = useState(selectedIndex);

  const selectedOption = options[selectedIndex] ?? options[0];
  const isFiltered = highlightActive && value !== "";

  const computeAlign = useCallback((): "left" | "right" => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect || typeof window === "undefined" || window.innerWidth <= 0) return align;
    const estimatedMenuWidth = Math.max(rect.width, 220);
    if (align === "right") {
      return rect.right - estimatedMenuWidth < 12 ? "left" : "right";
    }
    return rect.left + estimatedMenuWidth > window.innerWidth - 12 ? "right" : "left";
  }, [align]);

  const openMenu = useCallback(
    (initialIndex?: number) => {
      if (options.length === 0) return;
      const idx =
        typeof initialIndex === "number"
          ? Math.max(0, Math.min(options.length - 1, initialIndex))
          : selectedIndex;
      setResolvedAlign(computeAlign());
      setActiveIndex(idx);
      setOpen(true);
    },
    [computeAlign, options.length, selectedIndex]
  );

  const closeMenu = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) {
      buttonRef.current?.focus();
    }
  }, []);

  const selectOption = useCallback(
    (nextValue: string) => {
      if (nextValue !== value) {
        onChange(nextValue);
      }
      closeMenu(true);
    },
    [closeMenu, onChange, value]
  );

  useEffect(() => {
    if (!open) return;
    listboxRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerOutside = (e: MouseEvent | PointerEvent) => {
      const target = e.target as Node | null;
      if (target && rootRef.current?.contains(target)) return;
      setOpen(false);
    };
    /* Captura Esc antes de JobDetail/SlideDrawer para fechar apenas o picklist. */
    const onKeyDownCapture = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
    };
    document.addEventListener("pointerdown", onPointerOutside);
    document.addEventListener("mousedown", onPointerOutside);
    document.addEventListener("keydown", onKeyDownCapture, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerOutside);
      document.removeEventListener("mousedown", onPointerOutside);
      document.removeEventListener("keydown", onKeyDownCapture, true);
    };
  }, [closeMenu, open]);

  const handleButtonKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      openMenu(selectedIndex);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      openMenu(selectedIndex);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (open) closeMenu(true);
      else openMenu(selectedIndex);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
    }
  };

  const handleListboxKeyDown = (e: React.KeyboardEvent<HTMLUListElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % options.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + options.length) % options.length);
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActiveIndex(options.length - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const opt = options[activeIndex];
      if (opt) selectOption(opt.value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  const activeOptionId = open && options[activeIndex] ? `${listboxId}-opt-${activeIndex}` : undefined;

  return (
    <div ref={rootRef} className="relative inline-block max-w-full" data-filter-select>
      <button
        ref={buttonRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => (open ? closeMenu(false) : openMenu(selectedIndex))}
        onKeyDown={handleButtonKeyDown}
        className={`k-press inline-flex items-center justify-between gap-2 min-h-11 sm:min-h-[34px] px-3 py-1.5 rounded-xl text-sm sm:text-[0.8125rem] max-w-full cursor-pointer border ${
          isFiltered
            ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-text)] font-semibold"
            : open
              ? "bg-[var(--k-surface-2)] border-[var(--k-border-strong)] text-[var(--k-ink)] font-medium"
              : "bg-[var(--k-surface-2)] border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)] font-medium"
        }`}
      >
        <span className="truncate">{selectedOption?.label ?? ""}</span>
        <ChevronDown
          size={14}
          strokeWidth={2}
          aria-hidden="true"
          className={`shrink-0 text-[var(--k-ink-muted)] transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <ul
          ref={listboxRef}
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          tabIndex={-1}
          aria-activedescendant={activeOptionId}
          onKeyDown={handleListboxKeyDown}
          className={`k-popover absolute top-full mt-1.5 z-40 rounded-xl p-1 list-none m-0 min-w-full w-max max-w-[calc(100vw-2rem)] max-h-72 overflow-y-auto k-scroll focus:outline-none ${
            resolvedAlign === "right" ? "right-0" : "left-0"
          }`}
        >
          {options.map((opt, idx) => {
            const selected = opt.value === value;
            const active = idx === activeIndex;
            return (
              <li
                key={opt.value || "__all__"}
                ref={(el) => {
                  optionRefs.current[idx] = el;
                }}
                id={`${listboxId}-opt-${idx}`}
                role="option"
                aria-selected={selected}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => selectOption(opt.value)}
                className={`flex items-center justify-between gap-3 min-h-11 sm:min-h-9 px-3 py-2 sm:py-1.5 rounded-lg text-sm sm:text-[0.8125rem] cursor-pointer select-none transition-colors ${
                  selected
                    ? "bg-[var(--k-primary-soft)] text-[var(--k-primary-text)] font-semibold"
                    : active
                      ? "bg-[var(--k-surface-hover)] text-[var(--k-ink)] font-medium"
                      : "text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)] font-normal"
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {selected && (
                  <Check
                    size={14}
                    strokeWidth={2.2}
                    aria-hidden="true"
                    className="shrink-0 text-[var(--k-primary-text)]"
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
