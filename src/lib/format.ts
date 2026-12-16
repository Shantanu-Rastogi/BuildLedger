const IN_INT = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const IN_QTY = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatQty(value: number): string {
  return Number.isFinite(value) ? IN_QTY.format(value) : "0";
}

export function formatInt(value: number): string {
  return Number.isFinite(value) ? IN_INT.format(Math.round(value)) : "0";
}

export function formatINR(amount: number, opts?: { compact?: boolean; decimals?: number }): string {
  if (!Number.isFinite(amount)) return "₹0";
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);

  if (opts?.compact) {
    if (abs >= 1_00_00_000) return `${sign}₹${(abs / 1_00_00_000).toFixed(2)} Cr`;
    if (abs >= 1_00_000) return `${sign}₹${(abs / 1_00_000).toFixed(2)} L`;
    if (abs >= 1_000) return `${sign}₹${(abs / 1_000).toFixed(1)} K`;
  }

  return (
    sign +
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: opts?.decimals ?? 0,
      minimumFractionDigits: opts?.decimals ?? 0,
    }).format(abs)
  );
}

export function formatINRAscii(amount: number): string {
  if (!Number.isFinite(amount)) return "Rs. 0";
  return `Rs. ${IN_INT.format(Math.round(amount))}`;
}

function toDate(input: Date | string | null | undefined): Date | null {
  if (!input) return null;
  const date = typeof input === "string" ? new Date(input) : input;
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateIN(dateInput: Date | string | null | undefined): string {
  const date = toDate(dateInput);
  if (!date) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function formatDateTimeIN(dateInput: Date | string | null | undefined): string {
  const date = toDate(dateInput);
  if (!date) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatTimeIN(dateInput: Date | string | null | undefined): string {
  const date = toDate(dateInput);
  if (!date) return "—";
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }).format(date);
}

/** Whole calendar days from `from` to `to` (positive when `to` is later). */
export function calendarDaysBetween(from: Date, to: Date): number {
  const a = new Date(from);
  a.setHours(0, 0, 0, 0);
  const b = new Date(to);
  b.setHours(0, 0, 0, 0);
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** "Today", "Yesterday", "5 days ago", or the date for anything older than a month. */
export function relativeDay(dateInput: Date | string | null | undefined, now: Date = new Date()): string {
  const date = toDate(dateInput);
  if (!date) return "—";
  const days = calendarDaysBetween(date, now);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days > 1 && days <= 30) return `${days} days ago`;
  if (days === -1) return "Tomorrow";
  if (days < -1 && days >= -30) return `In ${Math.abs(days)} days`;
  return formatDateIN(date);
}

/** Human due-date wording for an unpaid demand. */
export function dueLabel(
  dueDateInput: Date | string,
  now: Date = new Date()
): { text: string; tone: "late" | "soon" | "ok" } {
  const due = toDate(dueDateInput);
  if (!due) return { text: "—", tone: "ok" };
  const days = calendarDaysBetween(now, due);
  if (days < 0) {
    const late = Math.abs(days);
    return { text: `${late} day${late === 1 ? "" : "s"} overdue`, tone: "late" };
  }
  if (days === 0) return { text: "Due today", tone: "soon" };
  if (days === 1) return { text: "Due tomorrow", tone: "soon" };
  return { text: `Due in ${days} days`, tone: days <= 5 ? "soon" : "ok" };
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

export function shortCompanyName(name: string): string {
  return name.replace(/\s+(pvt\.?|private)\s+(ltd\.?|limited)\s*$/i, "").trim();
}

const SINGULAR_UNIT_MAP: Record<string, string> = {
  bags: "bag",
  boxes: "box",
  brass: "brass",
  coils: "coil",
  "cubic meters": "cubic meter",
  litres: "litre",
  "metric tons": "metric ton",
  nos: "unit",
  pieces: "piece",
  "running feet": "running foot",
  sheets: "sheet",
  "sq.ft": "sq.ft",
  tons: "ton",
  units: "unit",
};

export function singularUnit(unit: string): string {
  const key = unit.trim().toLowerCase();
  return SINGULAR_UNIT_MAP[key] ?? key.replace(/ies$/, "y").replace(/s$/, "");
}

export function greeting(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function normalizeIndianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  if (raw.trim().startsWith("+")) return `+${digits}`;
  return digits ? `+${digits}` : "";
}

/** "+919820114502" -> "+91 98201 14502" for display. */
export function prettyPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return raw;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
