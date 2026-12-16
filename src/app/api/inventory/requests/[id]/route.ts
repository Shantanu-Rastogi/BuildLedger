import { NextResponse } from "next/server";
import { z } from "zod";
import { getState, mutateState, newId } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { computeInventoryStatus } from "@/lib/inventory";
import { buildInventoryDTOs, buildInventoryUsageLogDTOs, buildMaterialRequestDTOs } from "@/lib/view-models";

const patchRequestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("APPROVE"),
    reviewNote: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("DECLINE"),
    reviewNote: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("MARK_DELIVERED"),
    challanRef: z.string().trim().min(2).max(120),
  }),
]);

export async function PATCH(request: Request, context: { params: { id: string } }) {
  const { user, error } = await requireApiRole(["ADMIN", "INVENTORY"], "Update material request");
  if (error || !user) return error!;

  const body = await request.json().catch(() => null);
  const parsed = patchRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Please check the request details and try again." }, { status: 400 });
  }

  const input = parsed.data;
  // Only the Owner can approve or decline a site procurement indent.
  if ((input.action === "APPROVE" || input.action === "DECLINE") && user.role !== "ADMIN") {
    await recordAuditLog({
      user,
      action: "ACCESS_DENIED",
      entityType: "RBAC_GUARD",
      entityId: context.params.id,
      summary: `Blocked ${user.name} (${user.role}) from approving or declining a material request.`,
    });
    return NextResponse.json(
      { error: "Only the owner can approve or decline site restock requests." },
      { status: 403 }
    );
  }

  const now = new Date();
  const res = mutateState((state) => {
    const req = (state.materialRequests ?? []).find((r) => r.id === context.params.id);
    if (!req) return { failure: { status: 404, message: "Material request not found." } } as const;
    const item = state.inventoryItems.find((i) => i.id === req.itemId);
    if (!item) return { failure: { status: 404, message: "Linked material not found." } } as const;

    if (input.action === "APPROVE" || input.action === "DECLINE") {
      if (req.status !== "PENDING") {
        return { failure: { status: 409, message: "This request has already been reviewed." } } as const;
      }
      req.status = input.action === "APPROVE" ? "APPROVED" : "DECLINED";
      req.reviewedById = user.id;
      req.reviewedByName = user.name;
      req.reviewedAt = now;
      req.reviewNote = input.reviewNote || null;
      req.updatedAt = now;
      return {
        kind: "REVIEWED" as const,
        requestNumber: req.requestNumber,
        itemId: item.id,
        itemName: item.name,
        quantity: req.quantity,
        unit: item.unit,
        approved: input.action === "APPROVE",
      };
    }

    // MARK_DELIVERED (GRN): only approved requests can be received, and receiving updates stock automatically.
    if (req.status !== "APPROVED") {
      return {
        failure: { status: 409, message: "Only an approved request can be logged as delivered." },
      } as const;
    }

    const previousQty = item.currentQty;
    const previousStatus = item.status;
    const newQty = Math.round((previousQty + req.quantity) * 100) / 100;
    const newStatus = computeInventoryStatus(newQty, item.minThreshold, item.maxCapacity, null);
    const note = `GRN ${input.challanRef} (${req.requestNumber}) — received ${req.quantity} ${item.unit}.`;

    item.currentQty = newQty;
    item.status = newStatus;
    item.manualOverrideStatus = null;
    item.managerNote = note;
    item.lastUpdatedById = user.id;
    item.updatedAt = now;

    state.inventoryLogs.push({
      id: newId("ilog"),
      itemId: item.id,
      userId: user.id,
      action: "STOCK_IN",
      quantityDelta: req.quantity,
      previousQty,
      newQty,
      previousStatus,
      newStatus,
      note,
      createdAt: now,
    });

    req.status = "DELIVERED";
    req.deliveredAt = now;
    req.challanRef = input.challanRef;
    req.updatedAt = now;

    return {
      kind: "DELIVERED" as const,
      requestNumber: req.requestNumber,
      itemId: item.id,
      itemName: item.name,
      quantity: req.quantity,
      unit: item.unit,
      challanRef: input.challanRef,
    };
  });

  if ("failure" in res && res.failure) {
    return NextResponse.json({ error: res.failure.message }, { status: res.failure.status });
  }

  if (res.kind === "REVIEWED") {
    await recordAuditLog({
      user,
      action: "INVENTORY_REQUEST_REVIEWED",
      entityType: "INVENTORY",
      entityId: context.params.id,
      summary: `${res.approved ? "Approved" : "Declined"} restock request ${res.requestNumber} for ${res.quantity} ${res.unit} of ${res.itemName}.`,
    });
  } else {
    await recordAuditLog({
      user,
      action: "INVENTORY_REQUEST_DELIVERED",
      entityType: "INVENTORY",
      entityId: context.params.id,
      summary: `Logged delivery (Challan ${res.challanRef}) for ${res.requestNumber}: +${res.quantity} ${res.unit} of ${res.itemName}.`,
    });
  }

  const latest = getState();
  const updatedReq = buildMaterialRequestDTOs(latest).find((r) => r.id === context.params.id) ?? null;
  const updatedItem = buildInventoryDTOs(latest).find((i) => i.id === res.itemId) ?? null;
  return NextResponse.json({ request: updatedReq, item: updatedItem, logs: buildInventoryUsageLogDTOs(latest) });
}
