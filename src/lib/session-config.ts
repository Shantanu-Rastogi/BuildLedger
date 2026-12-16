/**
 * Edge-safe session configuration shared between middleware and server auth.
 *
 * In production, AUTH_SECRET must be explicitly set to a strong (>= 32 char)
 * non-placeholder secret; otherwise token signing and verification fail closed.
 */
export const SESSION_COOKIE_NAME = "buildledger_session";

const DEV_FALLBACK_SECRET = "buildledger-local-development-only-secret-do-not-use-in-prod";
const PLACEHOLDER_PATTERNS = [/change-in-production/i, /^changeme$/i, /^secret$/i];

export function getAuthSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim() ?? "";
  if (configured.length >= 32 && !PLACEHOLDER_PATTERNS.some((re) => re.test(configured))) {
    return configured;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "AUTH_SECRET must be set to a random string of at least 32 characters in production."
    );
  }

  return configured || DEV_FALLBACK_SECRET;
}
