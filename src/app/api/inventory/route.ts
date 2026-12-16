import { NextResponse } from "next/server";
import { z } from "zod";
import { getState, mutateState, newId } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { computeInventoryStatus } from "@/lib/inventory";
import { recordAuditLog } from "@/lib/audit";
import { buildInventoryDTOs, buildInventoryUsageLogDTOs, buildSiteOptions } from "@/lib/view-models";

const createInventorySchema = z.object({
  sku: z.string().trim().min(3),
  projectId: z.string().min(1),
  name: z.string().trim().min(2),
  category: z.string().trim().min(2),
  unit: z.string().trim().min(1),
  currentQty: z.number().min(0),
  minThreshold: z.number().min(0),
  maxCapacity: z.number().positive(),
  unitCostInr: z.number().min(0),
  supplierName: z.string().trim().min(2),
  storageZone: z.string().trim().min(2),
  managerNote: z.string().optional().nullable(),
});

export async function GET() {
  const { error } = await requireApiRole(["ADMIN", "INVENTORY"], "Site inventory");
  if (error) return error;

  const state = getState();
  const items = buildInventoryDTOs(state);
  return NextResponse.json({
    items,
    logs: buildInventoryUsageLogDTOs(state),
    projects: buildSiteOptions(state),
    summary: {
      total: items.length,
      outOfStock: items.filter((i) => i.status === "OUT_OF_STOCK").length,
      lowStock: items.filter((i) => i.status === "LOW_STOCK").length,
      optimal: items.filter((i) => i.status === "OPTIMAL").length,
      overfull: items.filter((i) => i.status === "OVERFULL").length,
    },
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiRole(["ADMIN", "INVENTORY"], "Add material");
  if (error || !user) return error!;

  const body = await request.json().catch(() => null);
  const parsed = createInventorySchema.safeParse(body);
  if (!parsed.success) {
    const fields = Object.keys(parsed.error.flatten().fieldErrors);
    return NextResponse.json(
      { error: `Please check: ${fields.length > 0 ? fields.join(", ") : "the material details"}.` },
      { status: 400 }
    );
  }
  const d = parsed.data;
  if (d.minThreshold >= d.maxCapacity) {
    return NextResponse.json(
      { error: "The low-stock alert level must be smaller than the yard capacity." },
      { status: 400 }
    );
  }

  const sku = d.sku.toUpperCase();
  const now = new Date();

  const result = mutateState((state) => {
    const project = state.projects.find((p) => p.id === d.projectId);
    if (!project) return { failure: { status: 404, message: "The selected site was not found." } } as const;
    if (state.inventoryItems.some((i) => i.sku.toUpperCase() === sku)) {
      return { failure: { status: 409, message: `SKU ${sku} already exists.` } } as const;
    }

    const status = computeInventoryStatus(d.currentQty, d.minThreshold, d.maxCapacity, null);
    const id = newId("inv");
    state.inventoryItems.push({
      id,
      sku,
      projectId: project.id,
      name: d.name,
      category: d.category,
      unit: d.unit,
      currentQty: d.currentQty,
      minThreshold: d.minThreshold,
      maxCapacity: d.maxCapacity,
      unitCostInr: d.unitCostInr,
      supplierName: d.supplierName,
      storageZone: d.storageZone,
      status,
      manualOverrideStatus: null,
      managerNote: d.managerNote?.trim() || null,
      lastUpdatedById: user.id,
      createdAt: now,
      updatedAt: now,
    });
    state.inventoryLogs.push({
      id: newId("ilog"),
      itemId: id,
      userId: user.id,
      action: "STOCK_IN",
      quantityDelta: d.currentQty,
      previousQty: 0,
      newQty: d.currentQty,
      previousStatus: "OUT_OF_STOCK",
      newStatus: status,
      note: d.managerNote?.trim() || "Material added to site inventory.",
      createdAt: now,
    });
    return { id, siteLabel: `${project.name} ${project.tower}` } as const;
  });

  if ("failure" in result && result.failure) {
    return NextResponse.json({ error: result.failure.message }, { status: result.failure.status });
  }

  await recordAuditLog({
    user,
    action: "INVENTORY_ADDED",
    entityType: "INVENTORY",
    entityId: result.id,
    summary: `Added ${d.name} (${sku}, ${d.currentQty} ${d.unit}) at ${result.siteLabel}.`,
  });

  const item = buildInventoryDTOs(getState()).find((i) => i.id === result.id) ?? null;
  return NextResponse.json({ item }, { status: 201 });
}
