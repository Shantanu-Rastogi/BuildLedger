import { NextResponse } from "next/server";
import { clearSessionCookie, getCurrentUser } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";

export async function POST() {
  const user = await getCurrentUser();
  if (user) {
    await recordAuditLog({
      user,
      action: "USER_LOGOUT",
      entityType: "AUTH",
      entityId: user.id,
      summary: `${user.name} (${user.role}) signed out.`,
    });
  }
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
