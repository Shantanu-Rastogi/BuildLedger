import { NextResponse } from "next/server";
import { z } from "zod";
import { getState, mutateState, newId } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { STANDARD_STAGES } from "@/lib/seed-data";
import { buildAdminProjectDTOs } from "@/lib/view-models";

const createProjectSchema = z.object({
  name: z.string().trim().min(2).max(100),
  tower: z.string().trim().min(1).max(40),
  location: z.string().trim().min(2).max(100),
  reraNumber: z.string().trim().min(4).max(40),
  totalFloors: z.number().int().min(1).max(120),
  totalUnits: z.number().int().min(1).max(2000),
  gstRate: z.number().min(0).max(28).default(5),
  escrowAccountName: z.string().trim().min(3).max(120),
  escrowAccountNo: z.string().trim().min(6).max(30),
  escrowIfsc: z.string().trim().min(6).max(20),
});

function makeProjectCode(name: string, tower: string, existingCodes: Set<string>): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("")
    .slice(0, 3) || "PRJ";
  const towerPart = tower.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 3) || "T1";
  let code = `PRJ-${letters}-${towerPart}`;
  let n = 2;
  while (existingCodes.has(code)) {
    code = `PRJ-${letters}-${towerPart}${n++}`;
  }
  return code;
}

export async function GET() {
  const { error } = await requireApiRole(["ADMIN"], "Manage towers");
  if (error) return error;

  return NextResponse.json({ projects: buildAdminProjectDTOs(getState()) });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiRole(["ADMIN"], "Add tower");
  if (error || !user) return error!;

  const body = await request.json().catch(() => null);
  const parsed = createProjectSchema.safeParse(body);
  if (!parsed.success) {
    const fields = Object.keys(parsed.error.flatten().fieldErrors);
    return NextResponse.json(
      { error: `Please check: ${fields.length > 0 ? fields.join(", ") : "the tower details"}.` },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const now = new Date();
  const created = mutateState((state) => {
    const dup = state.projects.find(
      (p) =>
        p.name.toLowerCase() === input.name.toLowerCase() &&
        p.tower.toLowerCase() === input.tower.toLowerCase()
    );
    if (dup) {
      return { failure: { status: 409, message: `${input.name}, ${input.tower} already exists.` } } as const;
    }

    const id = newId("prj");
    const code = makeProjectCode(input.name, input.tower, new Set(state.projects.map((p) => p.code)));

    state.projects.push({
      id,
      code,
      name: input.name,
      tower: input.tower,
      location: input.location,
      reraNumber: input.reraNumber.toUpperCase(),
      totalFloors: input.totalFloors,
      totalUnits: input.totalUnits,
      gstRate: input.gstRate,
      escrowAccountName: input.escrowAccountName,
      escrowAccountNo: input.escrowAccountNo,
      escrowIfsc: input.escrowIfsc.toUpperCase(),
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    });

    // Provision the standard 8-stage construction-linked payment schedule automatically.
    for (const stage of STANDARD_STAGES) {
      state.milestones.push({
        id: newId("ms"),
        projectId: id,
        orderIndex: stage.order,
        code: stage.code,
        name: stage.name,
        defaultPercent: stage.pct,
        status: stage.order === 1 ? "IN_PROGRESS" : "PENDING",
        completedAt: null,
        certifiedBy: null,
        completionNotes: null,
        createdAt: now,
        updatedAt: now,
      });
    }

    return { id, code } as const;
  });

  if ("failure" in created && created.failure) {
    return NextResponse.json({ error: created.failure.message }, { status: created.failure.status });
  }

  await recordAuditLog({
    user,
    action: "PROJECT_CREATED",
    entityType: "PROJECT",
    entityId: created.id,
    summary: `Added tower ${input.name}, ${input.tower} (${input.location}, RERA ${input.reraNumber.toUpperCase()}) with 8 construction stages.`,
  });

  const project = buildAdminProjectDTOs(getState()).find((p) => p.id === created.id) ?? null;
  return NextResponse.json({ project }, { status: 201 });
}
