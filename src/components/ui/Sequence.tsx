"use client";

import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { sleep } from "@/lib/format";
import { DrawnCheck } from "./Motion";

/**
 * Walks a visible checklist forward while a real request runs.
 * The last step only completes once the request has actually succeeded,
 * and the list stops immediately if the request fails.
 */
export async function playSequence<T>(
  stepCount: number,
  setIndex: (index: number) => void,
  task: Promise<T>,
  stepMs = 560
): Promise<T> {
  let failure: { error: unknown } | null = null;
  const guarded = task.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => {
      failure = { error };
      return { ok: false as const, error };
    }
  );

  for (let i = 0; i < stepCount - 1; i++) {
    setIndex(i);
    await sleep(stepMs);
    if (failure) throw (failure as { error: unknown }).error;
  }
  setIndex(Math.max(0, stepCount - 1));

  const [outcome] = await Promise.all([guarded, sleep(stepMs)]);
  if (!outcome.ok) throw outcome.error;
  setIndex(stepCount);
  return outcome.value;
}

/** The checklist itself: finished steps get a drawn tick, the current one spins, the rest wait. */
export function SequenceList({
  steps,
  activeIndex,
  className,
}: {
  steps: string[];
  activeIndex: number;
  className?: string;
}) {
  return (
    <ol className={cn("space-y-2.5", className)}>
      {steps.map((label, index) => {
        const done = index < activeIndex;
        const running = index === activeIndex;
        return (
          <li
            key={label}
            className={cn(
              "flex items-center gap-3 text-sm transition-all duration-300",
              done || running ? "text-ink-900" : "text-ink-400"
            )}
          >
            <span
              className={cn(
                "grid h-5 w-5 shrink-0 place-items-center rounded-full transition-colors duration-300",
                done && "bg-emerald-500 text-white",
                running && "bg-ink-100 text-ink-700",
                !done && !running && "border border-ink-200"
              )}
            >
              {done && <DrawnCheck size={12} />}
              {running && <Loader2 className="h-3 w-3 animate-spin" />}
            </span>
            <span className={cn(running && "font-medium")}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}
