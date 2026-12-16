import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { ROLE_LABELS, isValidRole } from "@/lib/rbac";

const patchUserSchema = z
  .object({
    role: z.enum(["ADMIN", "FINANCE", "INVENTORY"]).optional(),
    active: z.boolean().optional(),
  })
  .refine((v) => v.role !== undefined || v.active !== undefined, { message: "Nothing to update" });

export async function PATCH(request: Request, context: { params: { id: string } }) {
  const { user, error } = await requireApiRole(["ADMIN"], "Change team access");
  if (error || !user) return error!;

  const { id } = context.params;
  const body = await request.json().catch(() => ({}));
  const parsed = patchUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose a role or an access change to apply." }, { status: 400 });
  }

  if (id === user.id && (parsed.data.active === false || (parsed.data.role && parsed.data.role !== "ADMIN"))) {
    return NextResponse.json(
      { error: "You cannot remove your own owner access. Ask another owner to do it." },
      { status: 400 }
    );
  }

  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) {
    return NextResponse.json({ error: "Team member not found." }, { status: 404 });
  }

  const updated = await prisma.user.update({
    where: { id },
    data: {
      role: parsed.data.role ?? target.role,
      active: parsed.data.active ?? target.active,
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      phone: true,
      active: true,
      createdAt: true,
    },
  });

  const roleLabel = isValidRole(updated.role) ? ROLE_LABELS[updated.role] : updated.role;
  const changes: string[] = [];
  if (parsed.data.role && parsed.data.role !== target.role) changes.push(`role is now ${roleLabel}`);
  if (parsed.data.active !== undefined && parsed.data.active !== target.active) {
    changes.push(updated.active ? "access restored" : "access switched off");
  }

  await recordAuditLog({
    user,
    action: "USER_ACCESS_UPDATED",
    entityType: "USER",
    entityId: updated.id,
    summary: `Updated ${updated.name}: ${changes.length > 0 ? changes.join(", ") : "no change"}.`,
  });

  return NextResponse.json({ user: updated });
}
