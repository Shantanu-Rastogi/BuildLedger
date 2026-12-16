import { getState, prisma } from "./prisma";
import type { AuthUser } from "./auth";
import { ROLE_LABELS, requiredModuleForPath, type AppModule } from "./rbac";

export async function recordAuditLog(params: {
  user: { id: string | null; name: string; role: string };
  action: string;
  entityType: string;
  entityId?: string;
  summary: string;
  metadata?: Record<string, unknown>;
}) {
  return prisma.auditLog.create({
    data: {
      userId: params.user.id,
      userName: params.user.name,
      userRole: params.user.role,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId ?? null,
      summary: params.summary,
      metadataJson: params.metadata ? JSON.stringify(params.metadata) : null,
    },
  });
}

const MODULE_NAMES: Record<AppModule, string> = {
  overview: "the Owner overview",
  finance: "Collections",
  inventory: "Site Inventory",
  admin: "Team & Settings",
};

/**
 * Writes a blocked-access entry the owner can see in Team & Settings > Activity.
 * Repeats of the same attempt within a few seconds (page refreshes) are logged once.
 */
export async function recordAccessDenied(
  user: Pick<AuthUser, "id" | "name" | "role">,
  attemptedPath: string
): Promise<void> {
  try {
    const safePath = attemptedPath.replace(/[^\w\-./\[\]]/g, "").slice(0, 120) || "/";
    const mod = requiredModuleForPath(safePath);
    const area = mod ? MODULE_NAMES[mod] : "a restricted area";
    const summary = `Blocked ${ROLE_LABELS[user.role]} account (${user.name}) from opening ${area} at ${safePath}.`;

    const cutoff = Date.now() - 10_000;
    const duplicate = getState().auditLogs.some(
      (l) =>
        l.action === "ACCESS_DENIED" &&
        l.userId === user.id &&
        l.summary === summary &&
        l.createdAt.getTime() >= cutoff
    );
    if (duplicate) return;

    await recordAuditLog({
      user,
      action: "ACCESS_DENIED",
      entityType: "RBAC_GUARD",
      summary,
    });
  } catch {
    // Logging must never turn a clean "access denied" into a server error.
  }
}
