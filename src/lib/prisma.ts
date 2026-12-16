import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { buildInitialSeedState } from "./seed-data";
import type {
  AuditLogRecord,
  CompanySettingRecord,
  DatabaseState,
  UserRecord,
} from "./records";

// BUILDLEDGER_DATA_FILE lets tests or staging deployments isolate storage from the primary database.
// On serverless runtimes with read-only project roots (e.g. Vercel), fall back automatically to os.tmpdir().
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DB_FILE = process.env.BUILDLEDGER_DATA_FILE?.trim()
  ? path.resolve(process.env.BUILDLEDGER_DATA_FILE.trim())
  : IS_SERVERLESS
  ? path.join(os.tmpdir(), "buildledger-db.json")
  : path.join(process.cwd(), "data", "buildledger-db.json");
const DATA_DIR = path.dirname(DB_FILE);

const DATE_FIELDS = new Set([
  "createdAt",
  "updatedAt",
  "completedAt",
  "agreementDate",
  "dueDate",
  "paidAt",
  "sentAt",
  "tdsVerifiedAt",
  "neededBy",
  "reviewedAt",
  "deliveredAt",
  "receivedAt",
]);

function reviveDates<T>(obj: T): T {
  if (obj === null || obj === undefined) return obj;
  if (Array.isArray(obj)) return obj.map((v) => reviveDates(v)) as unknown as T;
  if (typeof obj === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (DATE_FIELDS.has(k) && typeof v === "string") {
        out[k] = new Date(v);
      } else {
        out[k] = reviveDates(v);
      }
    }
    return out as T;
  }
  return obj;
}

function genId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
}

function loadState(): DatabaseState {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const seeded = buildInitialSeedState();
    saveState(seeded);
    return seeded;
  }
  const raw = fs.readFileSync(DB_FILE, "utf8");
  const parsed = reviveDates(JSON.parse(raw) as DatabaseState);
  if (!Array.isArray(parsed.materialRequests)) parsed.materialRequests = [];
  if (!Array.isArray(parsed.paymentEmails)) parsed.paymentEmails = [];
  return parsed;
}

function saveState(state: DatabaseState): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state), "utf8");
  fs.renameSync(tmpFile, DB_FILE);
}

/** Read-only snapshot of everything in the store. Used by pages and view-model builders. */
export function getState(): DatabaseState {
  return loadState();
}

/**
 * Load, change and save in one synchronous step. Node runs this without interruption,
 * so two requests can never interleave inside a single mutation.
 */
export function mutateState<T>(fn: (state: DatabaseState) => T): T {
  const state = loadState();
  const result = fn(state);
  saveState(state);
  return result;
}

export function newId(prefix: string): string {
  return genId(prefix);
}

type OrderBySpec = Record<string, "asc" | "desc"> | Array<Record<string, "asc" | "desc">>;
type SelectSpec<T> = Partial<Record<keyof T, boolean>>;

function compareValues(a: unknown, b: unknown, dir: "asc" | "desc"): number {
  const mult = dir === "desc" ? -1 : 1;
  if (a instanceof Date && b instanceof Date) return (a.getTime() - b.getTime()) * mult;
  if (typeof a === "number" && typeof b === "number") return (a - b) * mult;
  return String(a ?? "").localeCompare(String(b ?? "")) * mult;
}

function applyOrderBy<T extends object>(rows: T[], orderBy?: OrderBySpec): T[] {
  if (!orderBy) return [...rows];
  const specs = Array.isArray(orderBy) ? orderBy : [orderBy];
  return [...rows].sort((a, b) => {
    for (const spec of specs) {
      for (const [field, dir] of Object.entries(spec)) {
        const cmp = compareValues(
          (a as Record<string, unknown>)[field],
          (b as Record<string, unknown>)[field],
          dir
        );
        if (cmp !== 0) return cmp;
      }
    }
    return 0;
  });
}

function applySelect<T extends object>(row: T, select?: SelectSpec<T>): T {
  if (!select) return { ...row };
  const out: Partial<T> = {};
  for (const key of Object.keys(select) as Array<keyof T>) {
    if (select[key] === true) {
      out[key] = row[key];
    }
  }
  return out as T;
}

export const prisma = {
  user: {
    async findUnique(args: {
      where: { id?: string; email?: string };
      select?: SelectSpec<UserRecord>;
    }): Promise<UserRecord | null> {
      const state = loadState();
      const found =
        state.users.find(
          (u) =>
            (args.where.id !== undefined && u.id === args.where.id) ||
            (args.where.email !== undefined && u.email === args.where.email)
        ) ?? null;
      return found ? applySelect(found, args.select) : null;
    },
    async findMany(args?: {
      select?: SelectSpec<UserRecord>;
      orderBy?: OrderBySpec;
    }): Promise<UserRecord[]> {
      const state = loadState();
      return applyOrderBy(state.users, args?.orderBy).map((u) => applySelect(u, args?.select));
    },
    async create(args: {
      data: Omit<UserRecord, "id" | "createdAt" | "updatedAt"> & { id?: string };
      select?: SelectSpec<UserRecord>;
    }): Promise<UserRecord> {
      const state = loadState();
      const now = new Date();
      const rec: UserRecord = {
        id: args.data.id ?? genId("usr"),
        name: args.data.name,
        email: args.data.email,
        passwordHash: args.data.passwordHash,
        role: args.data.role,
        phone: args.data.phone ?? null,
        active: args.data.active ?? true,
        createdAt: now,
        updatedAt: now,
      };
      state.users.push(rec);
      saveState(state);
      return applySelect(rec, args.select);
    },
    async update(args: {
      where: { id: string };
      data: Partial<UserRecord>;
      select?: SelectSpec<UserRecord>;
    }): Promise<UserRecord> {
      const state = loadState();
      const idx = state.users.findIndex((u) => u.id === args.where.id);
      if (idx === -1) throw new Error("User not found");
      state.users[idx] = { ...state.users[idx], ...args.data, updatedAt: new Date() };
      saveState(state);
      return applySelect(state.users[idx], args.select);
    },
  },

  companySetting: {
    async upsert(args: {
      where: { id: string };
      create: Partial<CompanySettingRecord> & { id: string };
      update: Partial<CompanySettingRecord>;
    }): Promise<CompanySettingRecord> {
      const state = loadState();
      const idx = state.companySettings.findIndex((c) => c.id === args.where.id);
      const now = new Date();
      if (idx === -1) {
        const rec: CompanySettingRecord = {
          id: args.create.id,
          companyName: args.create.companyName ?? "Meridian Buildcon Pvt. Ltd.",
          gstin: args.create.gstin ?? "27AABCM8492K1Z5",
          reraRegPrefix: args.create.reraRegPrefix ?? "P521000",
          registeredAddress: args.create.registeredAddress ?? "",
          supportEmail: args.create.supportEmail ?? "",
          supportPhone: args.create.supportPhone ?? "",
          defaultPaymentDays: args.create.defaultPaymentDays ?? 15,
          lateInterestRatePct: args.create.lateInterestRatePct ?? 10.5,
          autoReconcilePaymentEmails: args.create.autoReconcilePaymentEmails ?? true,
          ccLoanBankByDefault: args.create.ccLoanBankByDefault ?? true,
          updatedAt: now,
        };
        state.companySettings.push(rec);
        saveState(state);
        return rec;
      }
      state.companySettings[idx] = { ...state.companySettings[idx], ...args.update, updatedAt: now };
      saveState(state);
      return state.companySettings[idx];
    },
  },

  auditLog: {
    async create(args: {
      data: Omit<AuditLogRecord, "id" | "createdAt" | "entityId" | "metadataJson" | "userId"> & {
        userId?: string | null;
        entityId?: string | null;
        metadataJson?: string | null;
      };
    }): Promise<AuditLogRecord> {
      const state = loadState();
      const rec: AuditLogRecord = {
        id: genId("aud"),
        userId: args.data.userId ?? null,
        userName: args.data.userName,
        userRole: args.data.userRole,
        action: args.data.action,
        entityType: args.data.entityType,
        entityId: args.data.entityId ?? null,
        summary: args.data.summary,
        metadataJson: args.data.metadataJson ?? null,
        createdAt: new Date(),
      };
      state.auditLogs.push(rec);
      saveState(state);
      return rec;
    },
  },
};
