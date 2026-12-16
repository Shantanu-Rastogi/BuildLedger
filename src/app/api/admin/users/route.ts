import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hashPassword, requireApiRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { ROLE_LABELS } from "@/lib/rbac";

const createUserSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(200),
  role: z.enum(["ADMIN", "FINANCE", "INVENTORY"]),
  phone: z.string().max(40).optional().nullable(),
});

const USER_FIELDS = {
  id: true,
  name: true,
  email: true,
  role: true,
  phone: true,
  active: true,
  createdAt: true,
} as const;

export async function GET() {
  const { error } = await requireApiRole(["ADMIN"], "Team members");
  if (error) return error;

  const users = await prisma.user.findMany({
    select: USER_FIELDS,
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
  });

  return NextResponse.json({ users });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiRole(["ADMIN"], "Add team member");
  if (error || !user) return error!;

  const body = await request.json().catch(() => ({}));
  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter a name, a valid work email, a role and a password of at least 8 characters." },
      { status: 400 }
    );
  }

  const email = parsed.data.email.toLowerCase();
  const exists = await prisma.user.findUnique({ where: { email } });
  if (exists) {
    return NextResponse.json({ error: "Someone with this email already has an account." }, { status: 409 });
  }

  const created = await prisma.user.create({
    data: {
      name: parsed.data.name,
      email,
      passwordHash: hashPassword(parsed.data.password),
      role: parsed.data.role,
      phone: parsed.data.phone?.trim() || null,
      active: true,
    },
    select: USER_FIELDS,
  });

  await recordAuditLog({
    user,
    action: "USER_CREATED",
    entityType: "USER",
    entityId: created.id,
    summary: `Added ${created.name} (${created.email}) as ${ROLE_LABELS[parsed.data.role]}.`,
  });

  return NextResponse.json({ user: created }, { status: 201 });
}
