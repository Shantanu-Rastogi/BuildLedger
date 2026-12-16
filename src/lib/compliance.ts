/**
 * Indian real-estate statutory & collections helpers:
 * - Section 194-IA (1% TDS on residential properties >= Rs. 50 Lakh, calculated on basic value excl. GST)
 * - RERA delayed-payment interest (simple daily interest on overdue balance at the configured annual rate)
 * - Receivables aging buckets (0-15d, 16-30d, 31-60d, 60+d)
 * - RFC 4180 CSV export safe for Excel and TallyPrime
 */

export const TDS_THRESHOLD_INR = 50_00_000; // Rs. 50 Lakh
export const TDS_RATE_PCT = 1;
export const DEFAULT_LATE_INTEREST_RATE_PCT = 10.5; // Typical RERA SBI MCLR + 2%

const DAY_MS = 86_400_000;

export interface TdsBreakdown {
  applicable: boolean;
  ratePct: number;
  tdsAmount: number;
  /** What the buyer transfers to the builder's RERA escrow (base + GST - 1% TDS on base). */
  netPayableToBuilder: number;
}

/**
 * Under Income Tax Section 194-IA, a buyer purchasing immovable property valued at
 * Rs. 50 Lakh or more deducts 1% TDS on the basic sale consideration (excluding GST)
 * and deposits it with the government via Form 26QB, issuing Form 16B to the builder.
 */
export function computeTdsForDemand(
  contractTotalValue: number,
  baseAmount: number,
  totalAmount: number
): TdsBreakdown {
  const applicable = contractTotalValue >= TDS_THRESHOLD_INR && baseAmount > 0;
  const tdsAmount = applicable ? Math.round((baseAmount * TDS_RATE_PCT) / 100) : 0;
  return {
    applicable,
    ratePct: applicable ? TDS_RATE_PCT : 0,
    tdsAmount,
    netPayableToBuilder: Math.max(0, totalAmount - tdsAmount),
  };
}

export interface OverdueInterest {
  daysOverdue: number;
  accruedInterest: number;
  ratePct: number;
}

/** Simple daily interest on an overdue balance: principal * (rate/100) * (daysOverdue / 365). */
export function computeOverdueInterest(
  outstanding: number,
  dueDate: Date | string,
  annualRatePct: number,
  now: Date = new Date()
): OverdueInterest {
  const due = dueDate instanceof Date ? dueDate : new Date(dueDate);
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const daysOverdue = Math.max(0, Math.round((startOfDay(now) - startOfDay(due)) / DAY_MS));
  const ratePct = Math.max(0, Number.isFinite(annualRatePct) ? annualRatePct : 0);
  if (outstanding <= 0 || daysOverdue <= 0 || ratePct <= 0) {
    return { daysOverdue, accruedInterest: 0, ratePct };
  }
  const accruedInterest = Math.round(outstanding * (ratePct / 100) * (daysOverdue / 365));
  return { daysOverdue, accruedInterest, ratePct };
}

export interface AgingBucket {
  key: "0_15" | "16_30" | "31_60" | "60_PLUS";
  label: string;
  count: number;
  amount: number;
  interest: number;
}

export function computeAgingBuckets(
  items: Array<{ status: string; outstanding: number; daysOverdue: number; accruedInterest: number }>
): AgingBucket[] {
  const buckets: AgingBucket[] = [
    { key: "0_15", label: "1–15 days", count: 0, amount: 0, interest: 0 },
    { key: "16_30", label: "16–30 days", count: 0, amount: 0, interest: 0 },
    { key: "31_60", label: "31–60 days", count: 0, amount: 0, interest: 0 },
    { key: "60_PLUS", label: "60+ days", count: 0, amount: 0, interest: 0 },
  ];
  for (const item of items) {
    if (item.status !== "OVERDUE" || item.outstanding <= 0) continue;
    const days = Math.max(1, item.daysOverdue);
    const bucket =
      days <= 15
        ? buckets[0]
        : days <= 30
        ? buckets[1]
        : days <= 60
        ? buckets[2]
        : buckets[3];
    bucket.count += 1;
    bucket.amount += item.outstanding;
    bucket.interest += item.accruedInterest;
  }
  return buckets;
}

/** Turns DEM-2026-0041 into RCP-2026-0041 so every payment receipt has a clean, predictable number. */
export function receiptNumberFor(demandNumber: string): string {
  if (/^DEM-/i.test(demandNumber)) return demandNumber.replace(/^DEM-/i, "RCP-");
  return `RCP-${demandNumber}`;
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  let text = String(value);
  // Neutralize spreadsheet formula injection (including leading-whitespace formulas) on user-supplied strings.
  if (/^\s*[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** Builds a UTF-8 BOM CSV so Excel on macOS/Windows and TallyPrime import utilities read it cleanly. */
export function buildCsv(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): string {
  const lines = [headers.map(escapeCsvCell).join(","), ...rows.map((r) => r.map(escapeCsvCell).join(","))];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
