export type UserRole = "ADMIN" | "FINANCE" | "INVENTORY";

export type AppModule = "overview" | "finance" | "inventory" | "admin";

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Owner",
  FINANCE: "Finance",
  INVENTORY: "Site manager",
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  ADMIN: "Sees everything: collections, site inventory, team and settings.",
  FINANCE: "Contracts, milestones, demand letters and payments. No inventory.",
  INVENTORY: "Site materials only. No buyer or financial data.",
};

export const ROLE_HOME_ROUTE: Record<UserRole, string> = {
  ADMIN: "/overview",
  FINANCE: "/finance",
  INVENTORY: "/inventory",
};

const MODULE_PERMISSIONS: Record<AppModule, UserRole[]> = {
  overview: ["ADMIN"],
  finance: ["ADMIN", "FINANCE"],
  inventory: ["ADMIN", "INVENTORY"],
  admin: ["ADMIN"],
};

export function isValidRole(value: string): value is UserRole {
  return value === "ADMIN" || value === "FINANCE" || value === "INVENTORY";
}

export function canAccessModule(role: UserRole, module: AppModule): boolean {
  return MODULE_PERMISSIONS[module].includes(role);
}

function startsWithAny(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Single source of truth for which module guards a page or API path. Used by middleware, pages and APIs. */
export function requiredModuleForPath(pathname: string): AppModule | null {
  if (startsWithAny(pathname, ["/overview", "/api/overview"])) return "overview";
  if (
    startsWithAny(pathname, [
      "/finance",
      "/contracts",
      "/milestones",
      "/demands",
      "/api/finance",
      "/api/contracts",
      "/api/milestones",
      "/api/demands",
      "/api/metrics",
    ])
  ) {
    return "finance";
  }
  if (startsWithAny(pathname, ["/inventory", "/api/inventory"])) return "inventory";
  if (startsWithAny(pathname, ["/admin", "/api/admin"])) return "admin";
  return null;
}

export function canAccessPath(role: UserRole, pathname: string): boolean {
  const mod = requiredModuleForPath(pathname);
  if (!mod) return true;
  return canAccessModule(role, mod);
}
