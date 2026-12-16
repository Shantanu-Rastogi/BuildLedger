import type { CSSProperties } from "react";
import { cn } from "@/lib/cn";
import { formatINR } from "@/lib/format";
import type { PortfolioMetrics } from "@/lib/types";

function pctOf(part: number, total: number): number {
  return total > 0 ? (part / total) * 100 : 0;
}

/** One bar that answers "where is all the money?": collected, awaiting, overdue and not yet billed. */
export function CollectionsSpectrum({ metrics, className }: { metrics: PortfolioMetrics; className?: string }) {
  const total = metrics.scheduledTotal;
  const segments = [
    { key: "collected", label: "Collected", amount: metrics.collected, bar: "bg-emerald-600", dot: "bg-emerald-600" },
    { key: "awaiting", label: "Awaiting payment", amount: metrics.awaiting, bar: "bg-amber-400", dot: "bg-amber-400" },
    { key: "overdue", label: "Overdue", amount: metrics.overdue, bar: "bg-red-500", dot: "bg-red-500" },
    { key: "upcoming", label: "Not yet billed", amount: metrics.upcoming, bar: "bg-ink-200", dot: "bg-ink-300" },
  ];

  return (
    <div className={className}>
      <div className="flex h-3 w-full gap-[3px]" role="img" aria-label="Breakdown of all scheduled payments">
        {segments.map((s, index) =>
          s.amount > 0 ? (
            <div
              key={s.key}
              className={cn("animate-grow-x h-full min-w-[6px] rounded-full", s.bar)}
              style={
                {
                  width: `${pctOf(s.amount, total)}%`,
                  transition: "width 0.9s var(--ease-out)",
                  "--d": `${180 + index * 110}ms`,
                } as CSSProperties
              }
            />
          ) : null
        )}
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        {segments.map((s) => (
          <div key={s.key} className="min-w-0">
            <dt className="flex items-center gap-2 text-xs text-ink-500">
              <span className={cn("dot", s.dot)} />
              <span className="truncate">{s.label}</span>
            </dt>
            <dd className="num mt-1 text-[15px] font-semibold text-ink-900">
              {formatINR(s.amount, { compact: true })}
              <span className="ml-1.5 text-xs font-normal text-ink-400">{Math.round(pctOf(s.amount, total))}%</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
