"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useIsoLayoutEffect } from "@/lib/hooks";

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  count?: number;
  dotClassName?: string;
}

/** Tabs and filters with a thumb that glides to the selected option. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "md",
  ariaLabel,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<SegmentOption<T>>;
  size?: "sm" | "md";
  ariaLabel?: string;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);

  const measure = useCallback(() => {
    const active = containerRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    if (active) setThumb({ left: active.offsetLeft, width: active.offsetWidth });
    else setThumb(null);
  }, []);

  // Counts change the width of each option, so they are part of the measuring signature.
  const signature = options.map((o) => `${o.value}:${o.count ?? ""}`).join("|");
  useIsoLayoutEffect(measure, [value, signature, measure]);

  useEffect(() => {
    window.addEventListener("resize", measure);
    document.fonts?.ready.then(measure).catch(() => {});
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={cn("relative inline-flex max-w-full items-center rounded-xl bg-ink-100 p-1", className)}
    >
      {thumb && (
        <span
          aria-hidden="true"
          className="absolute bottom-1 left-0 top-1 rounded-lg bg-white shadow-card transition-[transform,width] duration-[420ms] ease-out-expo"
          style={{ width: thumb.width, transform: `translateX(${thumb.left}px)` }}
        />
      )}
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            data-active={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "relative z-10 inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg font-medium transition-colors duration-200",
              size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3.5 text-[13px]",
              active ? "text-ink-900" : "text-ink-500 hover:text-ink-800"
            )}
          >
            {option.dotClassName && <span className={cn("dot", option.dotClassName)} />}
            {option.label}
            {option.count !== undefined && (
              <span className={cn("num text-xs", active ? "text-ink-500" : "text-ink-400")}>{option.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
