import { cn } from "@/lib/cn";
import { formatQty } from "@/lib/format";
import type { InventoryItemDTO, StockStatus } from "@/lib/types";

const BAR_COLOR: Record<StockStatus, string> = {
  OUT_OF_STOCK: "bg-red-500",
  LOW_STOCK: "bg-amber-500",
  OPTIMAL: "bg-emerald-600",
  OVERFULL: "bg-blue-600",
};

export const INVENTORY_LOG_LABEL: Record<string, string> = {
  STOCK_IN: "Delivery added",
  STOCK_OUT: "Used on site",
  AUDIT_ADJUST: "Count updated",
  STATUS_FLAG: "Status changed",
};

/** Visual bar showing how full the yard is, with a tick at the low-stock alert line. */
export function StockMeter({ item, className }: { item: InventoryItemDTO; className?: string }) {
  const fill = Math.min(100, Math.max(0, (item.currentQty / Math.max(1, item.maxCapacity)) * 100));
  const alertAt = Math.min(100, Math.max(0, (item.minThreshold / Math.max(1, item.maxCapacity)) * 100));
  return (
    <div className={cn("relative h-1.5 w-full rounded-full bg-ink-100", className)}>
      <div
        className={cn("h-full rounded-full transition-[width,background-color] duration-700 ease-out-expo", BAR_COLOR[item.status])}
        style={{ width: `${item.currentQty > 0 ? Math.max(3, fill) : 0}%` }}
      />
      <span
        className="absolute -top-[3px] h-3 w-px bg-ink-400"
        style={{ left: `${alertAt}%` }}
        title={`Low-stock alert at ${formatQty(item.minThreshold)} ${item.unit}`}
      />
    </div>
  );
}
