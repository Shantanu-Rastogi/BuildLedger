import { NextResponse } from "next/server";
import { z } from "zod";
import { getState, mutateState, newId } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { computeInventoryStatus } from "@/lib/inventory";
import { recordAuditLog } from "@/lib/audit";
import { buildInventoryDTOs, buildInventoryUsageLogDTOs } from "@/lib/view-models";
import { round2 } from "@/lib/format";
import { STOCK_STATUS_LABEL } from "@/lib/status";
import type { StockStatus } from "@/lib/types";

const patchInventorySchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("QUICK_FLAG"),
    /** OUT_OF_STOCK = "Over" (quantity becomes 0), OVERFULL = yard is over capacity, AUTO = clear the flag. */
    flag: z.enum(["OUT_OF_STOCK", "LOW_STOCK", "OPTIMAL", "OVERFULL", "AUTO"]),
    note: z.string().max(300).optional(),
  }),
  z.object({
    mode: z.literal("ADJUST_STOCK"),
    action: z.enum(["STOCK_IN", "STOCK_OUT", "AUDIT_ADJUST"]),
    quantity: z.number().min(0),
    note: z.string().max(300).optional(),
    usedBy: z.string().max(120).optional(),
  }),
]);

function label(status: string): string {
  return STOCK_STATUS_LABEL[status as StockStatus] ?? status;
}

export async function PATCH(request: Request, context: { params: { id: string } }) {
  const { user, error } = await requireApiRole(["ADMIN", "INVENTORY"], "Update site inventory");
  if (error || !user) return error!;

  const body = await request.json().catch(() => null);
  const parsed = patchInventorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Please check the stock details and try again." }, { status: 400 });
  }
  const input = parsed.data;
  const now = new Date();

  const result = mutateState((state) => {
    const item = state.inventoryItems.find((i) => i.id === context.params.id);
    if (!item) return { failure: { status: 404, message: "Material not found." } } as const;

    const previousQty = item.currentQty;
    const previousStatus = item.status;
    let newQty = previousQty;
    let override = item.manualOverrideStatus;
    let logAction = "STATUS_FLAG";

    if (input.mode === "QUICK_FLAG") {
      if (input.flag === "AUTO") {
        override = null;
      } else {
        override = input.flag;
        if (input.flag === "OUT_OF_STOCK") newQty = 0;
      }
    } else {
      // A real quantity change always returns the item to automatic status.
      override = null;
      logAction = input.action;
      if (input.action === "STOCK_IN") {
        newQty = round2(previousQty + input.quantity);
      } else if (input.action === "STOCK_OUT") {
        if (input.quantity > previousQty) {
          return {
            failure: {
              status: 400,
              message: `Only ${previousQty} ${item.unit} in stock, so ${input.quantity} cannot be issued.`,
            },
          } as const;
        }
        newQty = round2(previousQty - input.quantity);
      } else {
        newQty = round2(input.quantity);
      }
    }

    const delta = round2(newQty - previousQty);
    const newStatus = computeInventoryStatus(newQty, item.minThreshold, item.maxCapacity, override);
    const rawNote = input.note?.trim() || "";
    const extraBy = input.mode === "ADJUST_STOCK" ? input.usedBy?.trim() || "" : "";
    const combinedNote = rawNote && extraBy ? `${rawNote} (${extraBy})` : rawNote || extraBy;
    const note =
      combinedNote ||
      (input.mode === "QUICK_FLAG"
        ? input.flag === "AUTO"
          ? "Flag cleared. Status now follows the stock quantity."
          : `Marked ${label(newStatus)} by ${user.name}.`
        : `${logAction === "STOCK_IN" ? "Delivery received" : logAction === "STOCK_OUT" ? "Material used on site" : "Stock count corrected"} (${delta >= 0 ? "+" : ""}${delta} ${item.unit}).`);

    item.currentQty = newQty;
    item.status = newStatus;
    item.manualOverrideStatus = override;
    item.managerNote = note;
    item.lastUpdatedById = user.id;
    item.updatedAt = now;

    state.inventoryLogs.push({
      id: newId("ilog"),
      itemId: item.id,
      userId: user.id,
      action: logAction,
      quantityDelta: delta,
      previousQty,
      newQty,
      previousStatus,
      newStatus,
      note,
      createdAt: now,
    });

    const project = state.projects.find((p) => p.id === item.projectId);
    return {
      id: item.id,
      name: item.name,
      unit: item.unit,
      siteLabel: project ? `${project.name} ${project.tower}` : "site",
      previousQty,
      newQty,
      previousStatus,
      newStatus,
      note,
    } as const;
  });

  if ("failure" in result && result.failure) {
    return NextResponse.json({ error: result.failure.message }, { status: result.failure.status });
  }

  const summary =
    input.mode === "QUICK_FLAG"
      ? input.flag === "AUTO"
        ? `Cleared the flag on ${result.name} at ${result.siteLabel}.`
        : `Marked ${result.name} as ${label(result.newStatus)} at ${result.siteLabel}.`
      : input.action === "STOCK_OUT"
      ? `Used ${input.quantity} ${result.unit} of ${result.name} at ${result.siteLabel} — ${result.note}`
      : `Updated ${result.name} at ${result.siteLabel}: ${result.previousQty} to ${result.newQty} ${result.unit} (${label(result.newStatus)}).`;

  await recordAuditLog({
    user,
    action: input.mode === "QUICK_FLAG" ? "INVENTORY_FLAG" : "INVENTORY_ADJUSTED",
    entityType: "INVENTORY",
    entityId: result.id,
    summary,
  });

  const latest = getState();
  const item = buildInventoryDTOs(latest).find((i) => i.id === result.id) ?? null;
  return NextResponse.json({ item, logs: buildInventoryUsageLogDTOs(latest) });
}
