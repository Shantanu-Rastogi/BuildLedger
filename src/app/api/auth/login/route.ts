import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { setSessionCookie, verifyPassword } from "@/lib/auth";
import { isValidRole, ROLE_HOME_ROUTE } from "@/lib/rbac";
import { recordAuditLog } from "@/lib/audit";
import { checkRateLimit, clientIpFromRequest } from "@/lib/rate-limit";

const loginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(200),
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Please enter a valid email and password." }, { status: 400 });
    }

    const email = parsed.data.email.toLowerCase();
    const ip = clientIpFromRequest(request);
    const ipRate = checkRateLimit(`login-ip:${ip}`, 40, 5 * 60_000);
    const accountRate = checkRateLimit(`login:${ip}:${email}`, 20, 5 * 60_000);
    if (!ipRate.allowed || !accountRate.allowed) {
      const retryAfter = Math.max(ipRate.retryAfterSeconds, accountRate.retryAfterSeconds);
      return NextResponse.json(
        { error: "Too many sign-in attempts. Please try again in a few minutes." },
        { status: 429, headers: { "Retry-After": String(retryAfter) } }
      );
    }

    const user = await prisma.user.findUnique({ where: { email } });
    const passwordOk = verifyPassword(parsed.data.password, user?.passwordHash);

    if (!user || !passwordOk) {
      return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
    }

    if (!user.active) {
      return NextResponse.json(
        { error: "This account has been deactivated by the workspace owner." },
        { status: 403 }
      );
    }

    if (!isValidRole(user.role)) {
      return NextResponse.json({ error: "Invalid account role configuration." }, { status: 500 });
    }

    await setSessionCookie({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone,
      active: user.active,
    });

    await recordAuditLog({
      user: { id: user.id, name: user.name, role: user.role },
      action: "USER_LOGIN",
      entityType: "AUTH",
      entityId: user.id,
      summary: `${user.name} (${user.role}) signed in.`,
    });

    return NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      redirectTo: ROLE_HOME_ROUTE[user.role],
    });
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json({ error: "Sign-in failed." }, { status: 500 });
  }
}
