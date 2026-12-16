"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { CircleAlert, Info, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { DrawnCheck } from "./Motion";

type ToastTone = "success" | "error" | "info";

interface ToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
}

interface ToastItem extends ToastInput {
  id: number;
  tone: ToastTone;
  leaving: boolean;
}

type ToastFn = (input: ToastInput | string) => void;

const ToastContext = createContext<ToastFn>(() => {});

/** Call `toast("Saved")` or `toast({ title, description, tone })` from any client component. */
export function useToast(): ToastFn {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const [ready, setReady] = useState(false);
  const nextId = useRef(0);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    setReady(true);
    const pending = timers.current;
    return () => pending.forEach((t) => window.clearTimeout(t));
  }, []);

  const dismiss = useCallback((id: number) => {
    setItems((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    timers.current.push(
      window.setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), 280)
    );
  }, []);

  const push = useCallback<ToastFn>(
    (input) => {
      const id = ++nextId.current;
      const base: ToastInput = typeof input === "string" ? { title: input } : input;
      const item: ToastItem = { ...base, id, tone: base.tone ?? "success", leaving: false };
      setItems((list) => [...list.slice(-2), item]);
      timers.current.push(window.setTimeout(() => dismiss(id), item.tone === "error" ? 7000 : 4200));
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={push}>
      {children}
      {ready &&
        createPortal(
          <div
            className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex flex-col items-center gap-2 p-4 sm:items-end sm:p-6"
            role="status"
            aria-live="polite"
          >
            {items.map((t) => (
              <div
                key={t.id}
                className={cn(
                  "pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl bg-ink-900 px-4 py-3.5 text-white shadow-pop",
                  "transition-[opacity,transform] duration-300 ease-out-expo",
                  t.leaving ? "translate-y-2 opacity-0" : "animate-rise"
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full",
                    t.tone === "success" && "bg-emerald-500 text-white",
                    t.tone === "error" && "bg-red-500 text-white",
                    t.tone === "info" && "bg-white/15 text-white"
                  )}
                >
                  {t.tone === "success" && <DrawnCheck size={12} delay={120} />}
                  {t.tone === "error" && <CircleAlert className="h-3.5 w-3.5" />}
                  {t.tone === "info" && <Info className="h-3.5 w-3.5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium leading-snug">{t.title}</div>
                  {t.description && (
                    <div className="mt-0.5 text-[13px] leading-snug text-white/65">{t.description}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(t.id)}
                  aria-label="Dismiss"
                  className="-mr-1 rounded-md p-1 text-white/50 transition hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>,
          document.body
        )}
    </ToastContext.Provider>
  );
}
