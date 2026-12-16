import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { dueLabel, formatINR } from "@/lib/format";
import type { DemandDTO, InventoryItemDTO } from "@/lib/types";
import { CountUp, type CountFormat } from "@/components/ui/Motion";
import { StockStatusPill } from "@/components/ui/Pills";

/** One headline number with a short explanation underneath. */
export function KpiCard({
  label,
  value,
  format = "inr-compact",
  hint,
  tone = "default",
  icon,
  delay = 0,
}: {
  label: string;
  value: number;
  format?: CountFormat;
  hint?: ReactNode;
  tone?: "default" | "good" | "warn" | "bad";
  icon?: ReactNode;
  delay?: number;
}) {
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] font-medium text-ink-500">{label}</span>
        {icon && (
          <span
            className={cn(
              "grid h-8 w-8 shrink-0 place-items-center rounded-xl",
              tone === "good" && "bg-emerald-50 text-emerald-700",
              tone === "warn" && "bg-amber-50 text-amber-700",
              tone === "bad" && "bg-red-50 text-red-600",
              tone === "default" && "bg-brand-50 text-brand-700"
            )}
          >
            {icon}
          </span>
        )}
      </div>
      <div
        className={cn(
          "mt-2.5 text-[28px] font-semibold leading-none tracking-tight",
          tone === "good" && "text-emerald-700",
          tone === "warn" && "text-amber-700",
          tone === "bad" && "text-red-600",
          tone === "default" && "text-ink-900"
        )}
      >
        <CountUp value={value} format={format} delay={delay} />
      </div>
      {hint && <div className="mt-2.5 text-xs text-ink-500">{hint}</div>}
    </div>
  );
}

/** Unpaid demand letters, most urgent first. */
export function OpenDemandsList({ demands, limit = 5 }: { demands: DemandDTO[]; limit?: number }) {
  const open = demands
    .filter((d) => d.status !== "PAID")
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
    .slice(0, limit);

  if (open.length === 0) {
    return <div className="px-6 py-10 text-center text-sm text-ink-500">Every demand letter has been paid.</div>;
  }

  return (
    <ul className="stagger-rows">
      {open.map((d) => {
        const due = dueLabel(d.dueDate);
        return (
          <li key={d.id} className="border-t border-ink-200/60 first:border-t-0">
            <Link
              href={`/demands?open=${encodeURIComponent(d.id)}`}
              className="row-hover flex items-center justify-between gap-4 px-5 py-3.5 sm:px-6"
            >
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-ink-900">
                  {d.buyerName} <span className="ref font-normal text-ink-400">{d.unitNumber}</span>
                </div>
                <div className="truncate text-xs text-ink-500">{d.milestoneName}</div>
              </div>
              <div className="shrink-0 text-right">
                <div className="num text-sm font-semibold text-ink-900">{formatINR(d.outstanding)}</div>
                <div
                  className={cn(
                    "text-xs",
                    due.tone === "late" && "font-medium text-red-600",
                    due.tone === "soon" && "text-amber-700",
                    due.tone === "ok" && "text-ink-500"
                  )}
                >
                  {due.text}
                </div>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Materials the site manager has flagged, or that have dropped below their buffer. */
export function StockAttentionList({ items, limit = 5 }: { items: InventoryItemDTO[]; limit?: number }) {
  const flagged = items.filter((i) => i.status !== "OPTIMAL").slice(0, limit);

  if (flagged.length === 0) {
    return <div className="px-6 py-10 text-center text-sm text-ink-500">All materials are at a healthy level.</div>;
  }

  return (
    <ul className="stagger-rows">
      {flagged.map((item) => (
        <li key={item.id} className="border-t border-ink-200/60 first:border-t-0">
          <Link href="/inventory" className="row-hover flex items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-ink-900">{item.name}</div>
              <div className="num truncate text-xs text-ink-500">
                {item.projectName} {item.tower} · {item.currentQty} of {item.maxCapacity} {item.unit}
              </div>
            </div>
            <StockStatusPill status={item.status} className="shrink-0" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
