import { NextRequest, NextResponse } from "next/server";
import { canAccessPath, isValidRole, type UserRole } from "./lib/rbac";
import { getAuthSecret, SESSION_COOKIE_NAME } from "./lib/session-config";

const PUBLIC_PATHS = [
  "/",
  "/login",
  "/access-denied",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/me",
  "/api/integrations/email-webhook",
];

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(input: string): string {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
  return atob(padded);
}

/** Constant-time comparison so signature checks do not leak timing. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyTokenEdge(
  token: string | undefined
): Promise<{ userId: string; role: UserRole } | null> {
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

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(encoded));
  const expected = toBase64Url(new Uint8Array(sigBuf));

  if (!safeEqual(expected, signature)) return null;

  try {
    const parsed = JSON.parse(fromBase64Url(encoded)) as {
      userId?: string;
      role?: string;
      exp?: number;
    };
    if (!parsed.userId || !parsed.role || !isValidRole(parsed.role) || !parsed.exp) return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return { userId: parsed.userId, role: parsed.role };
  } catch {
    return null;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    pathname.endsWith(".ico") ||
    pathname.endsWith(".svg") ||
    pathname.endsWith(".png")
  ) {
    return NextResponse.next();
  }

  // Let server pages handle `/` and `/login` so deactivated users are verified against
  // live DB state instead of looping on an edge cookie check.
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || (p !== "/" && pathname.startsWith(`${p}/`)));
  if (isPublic) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifyTokenEdge(token);

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    return NextResponse.redirect(loginUrl);
  }

  // Authenticated API calls are verified against live DB active/role state and audited in
  // requireApiRole() inside every API handler (host/proxy-independent, no fragile rewrites).
  if (pathname.startsWith("/api/")) {
    return NextResponse.next();
  }

  if (!canAccessPath(session.role, pathname)) {
    const deniedUrl = request.nextUrl.clone();
    deniedUrl.pathname = "/access-denied";
    deniedUrl.search = "";
    deniedUrl.searchParams.set("attempted", pathname);
    return NextResponse.redirect(deniedUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
