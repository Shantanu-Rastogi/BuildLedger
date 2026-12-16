import crypto from "crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { prisma } from "./prisma";
import { recordAccessDenied, recordAuditLog } from "./audit";
import { isValidRole, ROLE_LABELS, type UserRole } from "./rbac";
import { getAuthSecret, SESSION_COOKIE_NAME } from "./session-config";

const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days
const DUMMY_PASSWORD_HASH =
  "00000000000000000000000000000000:" +
  "00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000";

export interface SessionPayload {
  userId: string;
  role: UserRole;
  email: string;
  name: string;
  exp: number;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  phone: string | null;
  active: boolean;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  const candidate = storedHash ?? DUMMY_PASSWORD_HASH;
  const parts = candidate.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== keyBuf.length) return false;
  const equal = crypto.timingSafeEqual(derived, keyBuf);
  return Boolean(storedHash) && equal;
}

export function signSessionToken(payload: Omit<SessionPayload, "exp">): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const signature = crypto
    .createHmac("sha256", getAuthSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${signature}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;

  let secret: string;
  try {
    secret = getAuthSecret();
  } catch {
    return null;
  }

  const expected = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SessionPayload;
    if (!parsed.userId || !isValidRole(parsed.role) || !parsed.exp) return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Defaults to Secure in production (HTTPS staging/live) unless COOKIE_SECURE="false"
 * is explicitly set for local HTTP previews. Also honors x-forwarded-proto="https".
 */
function shouldUseSecureCookie(): boolean {
  if (process.env.COOKIE_SECURE === "true") return true;
  if (process.env.COOKIE_SECURE === "false") return false;
  const forwardedProto = headers().get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (forwardedProto === "https") return true;
  return process.env.NODE_ENV === "production";
}

export async function setSessionCookie(user: AuthUser): Promise<void> {
  const token = signSessionToken({
    userId: user.id,
    role: user.role,
    email: user.email,
    name: user.name,
  });
  const cookieStore = cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    path: "/",
    maxAge: 0,
  });
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const cookieStore = cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const dbUser = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      phone: true,
      active: true,
    },
  });

  if (!dbUser || !dbUser.active || !isValidRole(dbUser.role)) {
    return null;
  }

  return {
    ...dbUser,
    role: dbUser.role,
  };
}

export async function requirePageRole(allowedRoles: UserRole[]): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  if (!allowedRoles.includes(user.role)) {
    await recordAccessDenied(user, "restricted page");
    redirect("/access-denied");
  }
  return user;
}

export async function requireApiRole(
  allowedRoles: UserRole[],
  resourceLabel?: string
): Promise<{ user: AuthUser; error: null } | { user: null; error: NextResponse }> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      user: null,
      error: NextResponse.json(
        { error: "Authentication required. Please sign in." },
        { status: 401 }
      ),
    };
  }
  if (!allowedRoles.includes(user.role)) {
    await recordAuditLog({
      user: { id: user.id, name: user.name, role: user.role },
      action: "ACCESS_DENIED",
      entityType: "RBAC_GUARD",
      summary: `Blocked ${ROLE_LABELS[user.role]} account (${user.name}) from accessing ${resourceLabel ?? "restricted API"}.`,
    });
    return {
      user: null,
      error: NextResponse.json(
        {
          error: `Your role (${ROLE_LABELS[user.role]}) does not have access to ${resourceLabel ?? "this module"}.`,
          code: "RBAC_FORBIDDEN",
          role: user.role,
        },
        { status: 403 }
      ),
    };
  }
  return { user, error: null };
}
