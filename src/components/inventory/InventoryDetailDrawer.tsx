"use client";

import type { FormEvent } from "react";
import { CircleAlert, ClipboardPlus, Loader2 } from "lucide-react";
import { formatDateTimeIN, formatINR, formatQty, relativeDay, round2, singularUnit } from "@/lib/format";
import { computeInventoryStatus } from "@/lib/inventory";
import { STOCK_STATUS_LABEL } from "@/lib/status";
import type { InventoryItemDTO } from "@/lib/types";
import { Field } from "@/components/ui/Form";
import { Drawer } from "@/components/ui/Overlay";
import { StockStatusPill } from "@/components/ui/Pills";
import { Segmented } from "@/components/ui/Segmented";
import { INVENTORY_LOG_LABEL, StockMeter } from "@/components/inventory/StockMeter";

export type AdjustAction = "STOCK_OUT" | "STOCK_IN" | "AUDIT_ADJUST";

export function InventoryDetailDrawer({
  open,
  onClose,
  item,
  action,
  onActionChange,
  amount,
  onAmountChange,
  note,
  onNoteChange,
  adjustError,
  busy,
  onSubmit,
  onRequestOrder,
}: {
  open: boolean;
  onClose: () => void;
  item: InventoryItemDTO | null;
  action: AdjustAction;
  onActionChange: (next: AdjustAction) => void;
  amount: string;
  onAmountChange: (value: string) => void;
  note: string;
  onNoteChange: (value: string) => void;
  adjustError: string | null;
  busy: boolean;
  onSubmit: (event: FormEvent) => void;
  onRequestOrder: (item: InventoryItemDTO) => void;
}) {
  const amountValue = Number(amount);
  const amountValid = amount.trim() !== "" && Number.isFinite(amountValue) && amountValue >= 0;
  const projectedQty =
    item && amountValid
      ? action === "STOCK_IN"
        ? item.currentQty + amountValue
        : action === "STOCK_OUT"
        ? item.currentQty - amountValue
        : amountValue
      : null;
  const projectedStatus =
    item && projectedQty !== null && projectedQty >= 0
      ? computeInventoryStatus(projectedQty, item.minThreshold, item.maxCapacity, null)
      : null;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="md"
      eyebrow={
        item ? (
          <span className="normal-case tracking-normal">
            <span className="ref">{item.sku}</span> · {item.category}
          </span>
        ) : undefined
      }
      title={item?.name ?? ""}
      subtitle={item ? `${item.projectName}, ${item.tower} · ${item.storageZone}` : undefined}
      headerExtra={item && <StockStatusPill status={item.status} />}
    >
      {item && (
        <div className="space-y-7 px-6 py-6">
          <div>
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="text-xs text-ink-500">Left in stock</div>
                <div className="num mt-1 text-[34px] font-semibold leading-none tracking-tight text-ink-900">
                  {formatQty(item.currentQty)} <span className="text-base font-normal text-ink-400">{item.unit}</span>
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-ink-500">Approx. value</div>
                <div className="num mt-1 text-[15px] font-semibold text-ink-900">
                  {formatINR(item.currentQty * item.unitCostInr, { compact: true })}
                </div>
              </div>
            </div>
            <StockMeter item={item} className="mt-4 h-2" />
            <div className="num mt-2 flex justify-between text-xs text-ink-500">
              <span>
                Low alert below {formatQty(item.minThreshold)} {item.unit}
              </span>
              <span>
                Yard capacity {formatQty(item.maxCapacity)} {item.unit}
              </span>
            </div>
            {(item.status === "OUT_OF_STOCK" || item.status === "LOW_STOCK") && (
              <button
                type="button"
                className="btn btn-secondary btn-sm mt-3.5"
                onClick={() => onRequestOrder(item)}
              >
                <ClipboardPlus className="h-3.5 w-3.5 text-brand-600" />
                Request order from owner
              </button>
            )}
          </div>

          <form onSubmit={onSubmit} className="rounded-2xl border border-ink-200/80 p-4">
            <div className="mb-3 text-[13px] font-semibold text-ink-900">Quick update for this material</div>
            <Segmented<AdjustAction>
              size="sm"
              ariaLabel="Type of stock change"
              className="w-full [&>button]:flex-1 [&>button]:justify-center"
              value={action}
              onChange={onActionChange}
              options={[
                { value: "STOCK_OUT", label: "Used" },
                { value: "STOCK_IN", label: "Received" },
                { value: "AUDIT_ADJUST", label: "Exact count" },
              ]}
            />
            <div className="mt-4 grid grid-cols-[140px_1fr] gap-3">
              <Field label={action === "AUDIT_ADJUST" ? "Counted" : "Quantity"}>
                <input
                  className="input num pr-3"
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => onAmountChange(e.target.value)}
                  placeholder="0"
                />
              </Field>
              <Field label={action === "STOCK_OUT" ? "Used for (reason)" : "Note"}>
                <input
                  className="input"
                  value={note}
                  onChange={(e) => onNoteChange(e.target.value)}
                  placeholder={action === "STOCK_OUT" ? "e.g. 5th floor slab" : "Bill no. or supplier"}
                />
              </Field>
            </div>

            <div className="mt-3 min-h-[20px] text-[13px]">
              {adjustError ? (
                <span className="flex items-center gap-2 text-red-600">
                  <CircleAlert className="h-4 w-4" />
                  {adjustError}
                </span>
              ) : projectedQty !== null && projectedQty >= 0 && projectedStatus ? (
                <span className="text-ink-500">
                  New stock:{" "}
                  <span className="num font-medium text-ink-900">
                    {formatQty(round2(projectedQty))} {item.unit}
                  </span>{" "}
                  ({STOCK_STATUS_LABEL[projectedStatus]}).
                </span>
              ) : projectedQty !== null && projectedQty < 0 ? (
                <span className="text-red-600">
                  That is more than the {formatQty(item.currentQty)} {item.unit} left in stock.
                </span>
              ) : (
                <span className="text-ink-400">Enter a quantity to preview the updated count.</span>
              )}
            </div>

            <button type="submit" className="btn btn-brand mt-3 w-full" disabled={busy || !amountValid}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Save entry
            </button>
          </form>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
            <div>
              <dt className="text-xs text-ink-500">Supplier</dt>
              <dd className="mt-0.5 text-ink-900">{item.supplierName}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-500">Rate per {singularUnit(item.unit)}</dt>
              <dd className="num mt-0.5 text-ink-900">{formatINR(item.unitCostInr)}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-ink-500">Last updated</dt>
              <dd className="mt-0.5 text-ink-900">
                {relativeDay(item.updatedAt)}
                {item.lastUpdatedByName ? ` by ${item.lastUpdatedByName}` : ""}
              </dd>
            </div>
          </dl>

          <div>
            <h3 className="eyebrow mb-3">Usage &amp; stock history</h3>
            <ol className="overflow-hidden rounded-2xl border border-ink-200/80">
              {item.logs.map((log) => (
                <li key={log.id} className="border-t border-ink-200/60 px-4 py-3 first:border-t-0">
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="text-[13px] font-medium text-ink-900">
                      {INVENTORY_LOG_LABEL[log.action] ?? log.action}
                      <span className="num ml-2 font-normal text-ink-500">
                        {formatQty(log.previousQty)} → {formatQty(log.newQty)} {item.unit}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-ink-400">{formatDateTimeIN(log.createdAt)}</span>
                  </div>
                  {log.note && <p className="mt-1 text-xs leading-relaxed text-ink-600">{log.note}</p>}
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </Drawer>
  );
}
