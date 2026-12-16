"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { formatINR, formatInt } from "@/lib/format";
import { cn } from "@/lib/cn";

export type CountFormat = "inr" | "inr-compact" | "int" | "pct";

/** Formats an in-between value using the unit of the final value, so "Cr" never flickers to "L" mid-count. */
function formatValue(value: number, format: CountFormat, target: number): string {
  if (format === "inr") return formatINR(Math.round(value));
  if (format === "pct") return `${Math.round(value)}%`;
  if (format === "int") return formatInt(value);

  const abs = Math.abs(target);
  if (abs >= 1_00_00_000) return `₹${(value / 1_00_00_000).toFixed(2)} Cr`;
  if (abs >= 1_00_000) return `₹${(value / 1_00_000).toFixed(2)} L`;
  if (abs >= 1_000) return `₹${(value / 1_000).toFixed(1)} K`;
  return formatINR(Math.round(value));
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Counts up to a number on first paint and glides to the new value whenever it changes.
 * The final value is always in the layout (invisible), so nothing shifts while it animates.
 */
export function CountUp({
  value,
  format = "inr-compact",
  duration = 1100,
  delay = 0,
  className,
}: {
  value: number;
  format?: CountFormat;
  duration?: number;
  delay?: number;
  className?: string;
}) {
  const [display, setDisplay] = useState(0);
  const previous = useRef(0);

  useEffect(() => {
    const from = previous.current;
    const to = value;
    previous.current = value;

    if (from === to || prefersReducedMotion()) {
      setDisplay(to);
      return;
    }

    let raf = 0;
    let startTime = 0;
    const timer = window.setTimeout(() => {
      const tick = (now: number) => {
        if (!startTime) startTime = now;
        const t = Math.min(1, (now - startTime) / duration);
        const eased = 1 - Math.pow(1 - t, 4);
        setDisplay(from + (to - from) * eased);
        if (t < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, delay);

    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [value, duration, delay]);

  const finalText = formatValue(value, format, value);
  return (
    <span className={cn("num relative inline-block whitespace-nowrap", className)}>
      <span className="invisible" aria-hidden="true">
        {finalText}
      </span>
      <span className="absolute inset-0" aria-hidden="true">
        {formatValue(display, format, value)}
      </span>
      <span className="sr-only">{finalText}</span>
    </span>
  );
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

/** A slim bar that grows in from the left, then eases to any new value. */
export function ProgressBar({
  value,
  className,
  barClassName = "bg-ink-900",
  delay = 120,
}: {
  value: number;
  className?: string;
  barClassName?: string;
  delay?: number;
}) {
  const style = {
    width: `${clampPct(value)}%`,
    transition: "width 0.9s var(--ease-out)",
    "--d": `${delay}ms`,
  } as CSSProperties;
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-ink-100", className)}>
      <div className={cn("animate-grow-x h-full rounded-full", barClassName)} style={style} />
    </div>
  );
}

/** Circular progress with anything you like in the middle. */
export function Ring({
  value,
  size = 56,
  stroke = 6,
  trackClassName = "stroke-ink-100",
  barClassName = "stroke-emerald-600",
  children,
  className,
}: {
  value: number;
  size?: number;
  stroke?: number;
  trackClassName?: string;
  barClassName?: string;
  children?: ReactNode;
  className?: string;
}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clampPct(value) / 100);
  const style = { "--ring-from": circumference, "--ring-to": offset } as CSSProperties;

  return (
    <div className={cn("relative shrink-0", className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          className={trackClassName}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          className={cn("ring-progress", barClassName)}
          style={style}
        />
      </svg>
      {children !== undefined && (
        <div className="absolute inset-0 grid place-items-center">{children}</div>
      )}
    </div>
  );
}

/** A check mark that draws itself. */
export function DrawnCheck({ size = 16, className, delay = 0 }: { size?: number; className?: string; delay?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M5 12.5l4.5 4.5L19 7.5"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="check-draw"
        style={{ "--d": `${delay}ms` } as CSSProperties}
      />
    </svg>
  );
}
