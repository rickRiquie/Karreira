import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true"
  );
}

let openOverlayCount = 0;
/** Pilha de overlays abertos: só o do topo trata Esc/Tab (ex.: pacote de candidatura sobre a gaveta da vaga).
 *  O fundo do overlay do topo já cobre a tela, então o de baixo não recebe cliques. */
const overlayStack: Array<RefObject<HTMLElement | null>> = [];

/** Há modal ou gaveta aberta? Quem está embaixo não deve reagir ao Esc. */
export function hasOpenOverlay(): boolean {
  return overlayStack.length > 0;
}

function useOverlayAccessibility({
  open,
  onClose,
  panelRef,
  initialFocusRef,
  ignoreEscInFields = false,
}: {
  open: boolean;
  onClose: () => void;
  panelRef: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Esc dentro de um campo não fecha (ficha com anotações). */
  ignoreEscInFields?: boolean;
}) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const appShell = document.getElementById("app-shell");

    openOverlayCount += 1;
    overlayStack.push(panelRef);
    const prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (appShell) {
      appShell.setAttribute("inert", "");
    }

    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      if (initialFocusRef?.current) {
        initialFocusRef.current.focus();
        return;
      }
      if (panel.contains(document.activeElement)) return;
      const focusable = getFocusableElements(panel);
      if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        panel.focus();
      }
    }, 0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (overlayStack[overlayStack.length - 1] !== panelRef) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        if (
          ignoreEscInFields &&
          e.target instanceof Element &&
          e.target.closest('input, textarea, select, [contenteditable="true"]')
        ) {
          return;
        }
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = getFocusableElements(panel);
      if (focusable.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!active || active === first || !panel.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !panel.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown, true);
      const idx = overlayStack.lastIndexOf(panelRef);
      if (idx >= 0) overlayStack.splice(idx, 1);
      openOverlayCount = Math.max(0, openOverlayCount - 1);
      if (openOverlayCount === 0) {
        document.body.style.overflow = prevBodyOverflow;
        if (appShell) {
          appShell.removeAttribute("inert");
        }
      } else {
        document.body.style.overflow = prevBodyOverflow;
      }
      if (previousFocus && document.contains(previousFocus)) {
        previousFocus.focus();
      }
    };
  }, [open, panelRef, initialFocusRef, ignoreEscInFields]);
}

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  role?: "dialog" | "alertdialog";
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  /** true = abre/fecha em 0ms (ex.: CommandPalette acionada por teclado, emil-design-eng). */
  instant?: boolean;
  align?: "center" | "top";
  maxWidthClass?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

export function ModalDialog({
  open,
  onClose,
  role = "dialog",
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  instant = false,
  align = "center",
  maxWidthClass = "sm:max-w-xl",
  initialFocusRef,
  children,
}: ModalDialogProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useOverlayAccessibility({ open, onClose, panelRef, initialFocusRef });

  if (!open) return null;

  // Portal no <body>: o overlay fica fora do #app-shell, que recebe `inert` enquanto ele está aberto.
  return createPortal(
    <div
      data-instant={instant ? "true" : undefined}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={`k-backdrop fixed inset-0 z-50 flex justify-center ${
        align === "top"
          ? "items-start pt-12 sm:pt-20 px-3 sm:px-4"
          : "items-end sm:items-center p-0 sm:p-4"
      }`}
    >
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        tabIndex={-1}
        data-instant={instant ? "true" : undefined}
        className={`k-modal-panel w-full ${maxWidthClass} max-h-[92dvh] overflow-y-auto k-scroll outline-none ${
          align === "top" ? "rounded-2xl" : "rounded-t-2xl sm:rounded-2xl"
        }`}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}

interface SlideDrawerProps {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  children: ReactNode;
}

export function SlideDrawer({ open, onClose, ariaLabel, children }: SlideDrawerProps) {
  const panelRef = useRef<HTMLElement | null>(null);
  useOverlayAccessibility({ open, onClose, panelRef, ignoreEscInFields: true });

  if (!open) return null;

  return createPortal(
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="k-backdrop fixed inset-0 z-50 flex justify-end"
    >
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        tabIndex={-1}
        className="k-drawer-panel w-full max-w-2xl h-full overflow-y-auto overflow-x-hidden k-scroll outline-none p-4 sm:p-6"
      >
        {children}
      </aside>
    </div>,
    document.body
  );
}
