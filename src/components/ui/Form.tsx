"use client";

import type { ReactNode } from "react";
import { CircleAlert, Search, X } from "lucide-react";
import { cn } from "@/lib/cn";

/** Shared labelled form field wrapper (use as="div" for custom non-input controls like Select). */
export function Field({
  label,
  hint,
  children,
  className,
  as: Tag = "label",
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
  as?: "label" | "div";
}) {
  return (
    <Tag className={cn("block", className)}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-400">{hint}</span>}
    </Tag>
  );
}

/** Shared inline error banner for forms, drawers, and modals. */
export function FormError({ message, className }: { message: string | null | undefined; className?: string }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className={cn(
        "animate-pop flex items-start gap-2.5 rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-700",
        className
      )}
    >
      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

/** Shared search input with leading magnifying glass and optional clear button. */
export function SearchInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className,
  inputClassName,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  className?: string;
  inputClassName?: string;
}) {
  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={cn("input pl-9", value && "pr-8", inputClassName)}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label={`Clear ${ariaLabel.toLowerCase()}`}
          className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-ink-400 transition hover:bg-ink-100 hover:text-ink-900"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
