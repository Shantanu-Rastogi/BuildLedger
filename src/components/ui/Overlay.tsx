"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keeps an element mounted long enough to play its exit transition. */
function usePresence(open: boolean, exitMs: number): { mounted: boolean; visible: boolean } {
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      let second = 0;
      const first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }
    setVisible(false);
    const timer = window.setTimeout(() => setMounted(false), exitMs);
    return () => window.clearTimeout(timer);
  }, [open, exitMs]);

  return { mounted, visible };
}

let openOverlays = 0;

function useOverlayBehaviour(active: boolean, onClose: () => void, panelRef: React.RefObject<HTMLDivElement>) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!active) return;
    openOverlays += 1;
    document.documentElement.dataset.overlayOpen = "true";

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const focusTimer = window.setTimeout(() => panelRef.current?.focus(), 60);

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key === "Tab" && panelRef.current) {
        const nodes = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
        if (nodes.length === 0) {
          event.preventDefault();
          return;
        }
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKey);
      openOverlays = Math.max(0, openOverlays - 1);
      if (openOverlays === 0) delete document.documentElement.dataset.overlayOpen;
      previouslyFocused?.focus?.();
    };
  }, [active, panelRef]);
}

const DRAWER_WIDTH = {
  sm: "sm:max-w-[420px]",
  md: "sm:max-w-[520px]",
  lg: "sm:max-w-[680px]",
  xl: "sm:max-w-[860px]",
} as const;

/** A panel that slides in from the right, floating a few pixels off the edge of the screen. */
export function Drawer({
  open,
  onClose,
  eyebrow,
  title,
  subtitle,
  headerExtra,
  footer,
  width = "md",
  children,
}: {
  open: boolean;
  onClose: () => void;
  eyebrow?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  headerExtra?: ReactNode;
  footer?: ReactNode;
  width?: keyof typeof DRAWER_WIDTH;
  children: ReactNode;
}) {
  const { mounted, visible } = usePresence(open, 320);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useOverlayBehaviour(mounted, onClose, panelRef);

  if (!mounted || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[80]">
      <div
        className={cn(
          "absolute inset-0 bg-ink-950/35 backdrop-blur-[2px] transition-opacity duration-300",
          visible ? "opacity-100" : "opacity-0"
        )}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          "absolute inset-y-0 right-0 flex w-full flex-col bg-white shadow-pop outline-none",
          "transition-transform duration-[420ms] ease-out-expo sm:inset-y-2 sm:right-2 sm:rounded-3xl",
          DRAWER_WIDTH[width],
          visible ? "translate-x-0" : "translate-x-[calc(100%+24px)]"
        )}
      >
        <header className="flex items-start justify-between gap-4 border-b border-ink-200/70 px-6 py-5">
          <div className="min-w-0">
            {eyebrow && <div className="eyebrow mb-1.5">{eyebrow}</div>}
            <h2 id={titleId} className="truncate text-lg font-semibold tracking-tight text-ink-900">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-sm text-ink-500">{subtitle}</p>}
            {headerExtra && <div className="mt-3">{headerExtra}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="btn btn-ghost btn-sm btn-icon -mr-1.5 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="scroll-area flex-1 overflow-y-auto">{children}</div>
        {footer && <footer className="border-t border-ink-200/70 px-6 py-4">{footer}</footer>}
      </div>
    </div>,
    document.body
  );
}

const MODAL_WIDTH = {
  sm: "max-w-md",
  md: "max-w-xl",
  lg: "max-w-3xl",
} as const;

/** A centred dialog for short, focused tasks. */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  footer,
  width = "sm",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  footer?: ReactNode;
  width?: keyof typeof MODAL_WIDTH;
  children: ReactNode;
}) {
  const { mounted, visible } = usePresence(open, 220);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useOverlayBehaviour(mounted, onClose, panelRef);

  if (!mounted || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-3 sm:items-center sm:p-6">
      <div
        className={cn(
          "absolute inset-0 bg-ink-950/35 backdrop-blur-[2px] transition-opacity duration-200",
          visible ? "opacity-100" : "opacity-0"
        )}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          "relative flex max-h-[90vh] w-full flex-col rounded-3xl bg-white shadow-pop outline-none",
          "transition-[transform,opacity] duration-300 ease-out-expo",
          MODAL_WIDTH[width],
          visible ? "translate-y-0 scale-100 opacity-100" : "translate-y-3 scale-[0.97] opacity-0"
        )}
      >
        <header className="flex items-start justify-between gap-4 px-6 pb-1 pt-5">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-semibold tracking-tight text-ink-900">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-sm text-ink-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="btn btn-ghost btn-sm btn-icon -mr-1.5 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="scroll-area flex-1 overflow-y-auto px-6 py-4">{children}</div>
        {footer && <footer className="flex justify-end gap-2 px-6 pb-5 pt-1">{footer}</footer>}
      </div>
    </div>,
    document.body
  );
}
