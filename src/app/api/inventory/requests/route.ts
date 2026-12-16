import { NextResponse } from "next/server";
import { z } from "zod";
import { getState, mutateState, newId } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { buildMaterialRequestDTOs } from "@/lib/view-models";

const createRequestSchema = z.object({
  itemId: z.string().trim().min(1),
  quantity: z.number().positive(),
  neededBy: z.string().trim().min(4),
  note: z.string().trim().max(300).optional(),
});

function nextRequestSequence(state: ReturnType<typeof getState>): number {
  let max = 0;
  for (const r of state.materialRequests ?? []) {
    const m = r.requestNumber.match(/(\d+)$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return max + 1;
}

export async function GET() {
  const { error } = await requireApiRole(["ADMIN", "INVENTORY"], "Site material requests");
  if (error) return error;

  return NextResponse.json({ requests: buildMaterialRequestDTOs(getState()) });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiRole(["ADMIN", "INVENTORY"], "Create material request");
  if (error || !user) return error!;

  const body = await request.json().catch(() => null);
  const parsed = createRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a valid material, quantity, and needed-by date." }, { status: 400 });
  }

  const neededBy = new Date(parsed.data.neededBy);
  if (Number.isNaN(neededBy.getTime())) {
    return NextResponse.json({ error: "Enter a valid needed-by date." }, { status: 400 });
  }

  const now = new Date();
  const created = mutateState((state) => {
    const item = state.inventoryItems.find((i) => i.id === parsed.data.itemId);
    if (!item) return { failure: { status: 404, message: "Material not found." } } as const;
    const project = state.projects.find((p) => p.id === item.projectId);
    const seq = nextRequestSequence(state);
    const requestNumber = `IND-${now.getFullYear()}-${String(seq).padStart(4, "0")}`;
    const id = newId("mreq");

    state.materialRequests.push({
      id,
      requestNumber,
      itemId: item.id,
      projectId: item.projectId,
      quantity: Math.round(parsed.data.quantity * 100) / 100,
      neededBy,
      note: parsed.data.note || null,
      status: "PENDING",
      requestedById: user.id,
      requestedByName: user.name,
      reviewedById: null,
      reviewedByName: null,
      reviewedAt: null,
      reviewNote: null,
      deliveredAt: null,
      challanRef: null,
      createdAt: now,
      updatedAt: now,
    });

    return {
      id,
      requestNumber,
      itemName: item.name,
      unit: item.unit,
      siteLabel: project ? `${project.name} ${project.tower}` : "site",
    } as const;
  });

  if ("failure" in created && created.failure) {
    return NextResponse.json({ error: created.failure.message }, { status: created.failure.status });
  }

  await recordAuditLog({
    user,
    action: "INVENTORY_REQUEST_CREATED",
    entityType: "INVENTORY",
    entityId: created.id,
    summary: `Requested ${parsed.data.quantity} ${created.unit} of ${created.itemName} at ${created.siteLabel} (${created.requestNumber}).`,
  });

  const dto = buildMaterialRequestDTOs(getState()).find((r) => r.id === created.id) ?? null;
  return NextResponse.json({ request: dto }, { status: 201 });
}
