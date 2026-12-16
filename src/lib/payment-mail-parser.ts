import { computeTdsForDemand } from "./compliance";
import { applyDemandPayment } from "./demand-engine";
import { mutateState, newId } from "./prisma";
import { recordAuditLog } from "./audit";
import { deriveDemandStatus } from "./status";
import { formatINR } from "./format";
import type { PaymentEmailRecord } from "./records";
import type { PaymentEmailDTO, PaymentEmailStatus } from "./types";

/* -------------------------------------------------------------------------- */
/*  Email text extraction                                                     */
/* -------------------------------------------------------------------------- */

export interface RawInboundEmail {
  from: string;
  subject: string;
  body: string;
  receivedAt?: Date;
}

export interface ParsedPaymentEmail {
  isPaymentNotice: boolean;
  amount: number | null;
  utr: string | null;
  demandNumber: string | null;
  unitNumber: string | null;
  buyerName: string | null;
  tdsChallanRef: string | null;
  bankName: string | null;
}

const KNOWN_BANKS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bhdfc\b/i, label: "HDFC Bank" },
  { pattern: /\bsbi\b|state\s+bank\s+of\s+india/i, label: "State Bank of India" },
  { pattern: /\bicici\b/i, label: "ICICI Bank" },
  { pattern: /\baxis\b/i, label: "Axis Bank" },
  { pattern: /\bkotak\b/i, label: "Kotak Mahindra Bank" },
  { pattern: /\bbank\s+of\s+baroda|\bbob\b/i, label: "Bank of Baroda" },
  { pattern: /\bpnb\b|punjab\s+national/i, label: "Punjab National Bank" },
];

/** Reduces raw HTML emails to clean readable plain text without external deps. */
export function stripHtml(input: string): string {
  return input
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#8377;|&\#x20b9;/gi, "₹")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parseIndianNumber(raw: string, suffix?: string): number | null {
  const cleaned = raw.replace(/,/g, "").replace(/\/-$/, "").trim();
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n <= 0) return null;
  const s = (suffix ?? "").toLowerCase();
  if (s.startsWith("cr")) return Math.round(n * 1_00_00_000);
  if (s.startsWith("lakh") || s === "lac" || s === "lacs" || s === "l") return Math.round(n * 1_00_000);
  return Math.round(n);
}

/** Extracts all currency amounts in the email, scoring each by context so we pick the actual transferred/credited sum. */
function extractBestPaymentAmount(text: string): number | null {
  const re =
    /(?:INR|Rs\.?|₹)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)(?:\/-)?(?:\s*(Cr\.(?!\w)|(?:Cr|Crores?|Lakhs?|Lacs?|L)\b))?/gi;
  const candidates: Array<{ amount: number; score: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const amount = parseIndianNumber(m[1], m[2]);
    if (!amount || amount < 1000) continue;
    const start = Math.max(0, m.index - 55);
    const end = Math.min(text.length, m.index + m[0].length + 45);
    const ctx = text.slice(start, end).toLowerCase();

    let score = 10;
    if (/(credited|received|disburs|transferred|remitted|paid|net\s+transfer|neft|rtgs|imps)/i.test(ctx)) {
      score += 30;
    }
    if (/(net\s+of\s+tds|net\s+amount|credited\s+to)/i.test(ctx)) {
      score += 15;
    }
    // Avoid mistaking 1% TDS amount or total agreement value for the credit amount.
    if (/(tds\s*(?:amount|deducted|@|of|u\/s)|1%\s*tds|form\s*26qb)/i.test(ctx) && !/net\s+of\s+tds/i.test(ctx)) {
      score -= 35;
    }
    if (/(agreement\s+value|total\s+consideration|flat\s+cost|available\s+balance|closing\s+balance)/i.test(ctx)) {
      score -= 40;
    }
    candidates.push({ amount, score });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].amount;
}

function extractUtr(text: string): string | null {
  // 1. Explicit UTR / RRN / Transaction reference label
  const labelled = text.match(
    /(?:\bUTR(?:\s*(?:No\.?|Number|Ref\.?))?|\bRRN|\bNEFT\s*(?:Ref\.?|No\.?)|\bRTGS\s*(?:Ref\.?|No\.?)|\bIMPS\s*(?:Ref\.?|No\.?)|\bTransaction\s*(?:Ref\.?|ID|No\.?)|\bBank\s*Ref(?:erence)?)\s*[:#\-]?\s*([A-Z0-9]{10,24})\b/i
  );
  if (labelled?.[1]) return labelled[1].toUpperCase();

  // 2. Recognisable Indian RTGS/NEFT UTR prefixes (HDFCR, SBINR, ICICR, UTIBR, AXISN, NEFTR, BARBR, KKBKR)
  const prefixed = text.match(/\b((?:HDFC|SBIN|ICIC|UTIB|AXIS|NEFT|RTGS|BARB|KKBK|PUNB|CNRB)[A-Z0-9]{8,20})\b/i);
  if (prefixed?.[1]) return prefixed[1].toUpperCase();

  return null;
}

function extractDemandNumber(text: string): string | null {
  const m = text.match(/\b(DEM-\d{4}-\d{3,6})\b/i);
  return m?.[1] ? m[1].toUpperCase() : null;
}

function extractUnitNumber(text: string, knownUnits: string[]): string | null {
  const upper = text.toUpperCase();
  for (const unit of knownUnits) {
    const escaped = unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(?:^|[^A-Z0-9])${escaped}(?:$|[^A-Z0-9])`).test(upper)) {
      return unit;
    }
  }
  const labelled = text.match(/\b(?:Flat|Unit|Apt\.?|Apartment)\s*(?:No\.?|#)?\s*[:\-]?\s*([A-Z]\d?-\d{3,4})\b/i);
  return labelled?.[1] ? labelled[1].toUpperCase() : null;
}

function extractTdsChallan(text: string): string | null {
  const explicit = text.match(/\b(26QB-\d{4}-[A-Z0-9]{4,12})\b/i);
  if (explicit?.[1]) return explicit[1].toUpperCase();
  const labelled = text.match(
    /(?:Form\s*26QB|Form\s*16B|TDS\s*Challan|Challan\s*(?:No\.?|Ref\.?)|Ack(?:nowledgement)?\s*No\.?)\s*[:#\-]?\s*([A-Z0-9\-]{6,24})/i
  );
  if (labelled?.[1] && /\d/.test(labelled[1])) return labelled[1].toUpperCase();
  return null;
}

function extractBank(from: string, text: string): string | null {
  const combined = `${from} ${text}`;
  for (const b of KNOWN_BANKS) {
    if (b.pattern.test(combined)) return b.label;
  }
  return null;
}

function extractBuyerName(text: string, knownBuyers: string[]): string | null {
  const lower = text.toLowerCase();
  for (const name of knownBuyers) {
    if (name.length >= 4 && lower.includes(name.toLowerCase())) return name;
  }
  // Fallback: surname match — if multiple buyers share a surname, return the surname itself
  // so downstream multi-signal scoring can disambiguate instead of picking the first match.
  const surnameMatches: Array<{ name: string; last: string }> = [];
  for (const name of knownBuyers) {
    const parts = name.trim().split(/\s+/);
    const last = parts[parts.length - 1];
    if (last && last.length >= 4 && new RegExp(`\\b${last.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)) {
      surnameMatches.push({ name, last });
    }
  }
  if (surnameMatches.length === 1) return surnameMatches[0].name;
  if (surnameMatches.length > 1) return surnameMatches[0].last;
  const remitter = text.match(/(?:remitter|from\s+buyer|allottee|paid\s+by|customer)\s*[:\-]\s*([A-Za-z][A-Za-z .]{2,45})/i);
  return remitter?.[1]?.trim() ?? null;
}

export function parsePaymentEmail(
  email: RawInboundEmail,
  hints: { knownUnits: string[]; knownBuyers: string[] }
): ParsedPaymentEmail {
  const body = stripHtml(email.body);
  const full = `${email.subject}\n${body}`;

  const paymentSignal =
    /\b(credited|credit\s+alert|neft|rtgs|imps|utr|rrn|disbursement|disbursed|remittance|transferred|payment\s+(?:made|received|confirmed|done)|paid\s+(?:rs|₹|inr))\b/i.test(
      full
    );
  const debitOnly = /\bdebited\s+from\s+your\b/i.test(full) && !/\bcredited\s+to\b/i.test(full);

  const amount = extractBestPaymentAmount(full);
  const utr = extractUtr(full);
  const demandNumber = extractDemandNumber(full);
  const unitNumber = extractUnitNumber(full, hints.knownUnits);
  const buyerName = extractBuyerName(full, hints.knownBuyers);
  const tdsChallanRef = extractTdsChallan(full);
  const bankName = extractBank(email.from, full);

  const isPaymentNotice = paymentSignal && !debitOnly && (amount !== null || utr !== null);
  return {
    isPaymentNotice,
    amount,
    utr,
    demandNumber,
    unitNumber,
    buyerName,
    tdsChallanRef,
    bankName,
  };
}

/* -------------------------------------------------------------------------- */
/*  Matching & Auto-Reconciliation                                            */
/* -------------------------------------------------------------------------- */

export const AUTO_RECONCILE_THRESHOLD = 85;

export interface ReconcileActor {
  id: string | null;
  name: string;
  role: string;
}

export function toPaymentEmailDTO(r: PaymentEmailRecord): PaymentEmailDTO {
  const status: PaymentEmailStatus =
    r.status === "AUTO_APPLIED" ||
    r.status === "CONFIRMED" ||
    r.status === "IGNORED" ||
    r.status === "DUPLICATE"
      ? r.status
      : "NEEDS_REVIEW";

  return {
    id: r.id,
    source: r.source,
    fromAddress: r.fromAddress,
    subject: r.subject,
    bodyText: r.bodyText,
    receivedAt: r.receivedAt.toISOString(),
    extractedAmount: r.extractedAmount,
    extractedUtr: r.extractedUtr,
    extractedDemandNumber: r.extractedDemandNumber,
    extractedUnitNumber: r.extractedUnitNumber,
    extractedBuyerName: r.extractedBuyerName,
    extractedTdsRef: r.extractedTdsRef,
    extractedBankName: r.extractedBankName,
    matchedDemandId: r.matchedDemandId,
    matchedDemandNumber: r.matchedDemandNumber,
    matchedBuyerName: r.matchedBuyerName,
    matchedUnitNumber: r.matchedUnitNumber,
    confidence: r.confidence,
    matchReasons: r.matchReasons ?? [],
    status,
    appliedAmount: r.appliedAmount,
    tdsDeducted: r.tdsDeducted,
    note: r.note,
    createdAt: r.createdAt.toISOString(),
  };
}

/**
 * Parses an inbound email, scores it against all open demand letters, and when
 * auto-reconcile is enabled and confidence >= 85% with a unique UTR, automatically
 * marks the demand letter Paid (or Part-Paid) and verifies Form 16B if quoted.
 */
export async function processInboundPaymentEmail(
  raw: RawInboundEmail,
  opts: {
    source: "WEBHOOK" | "GMAIL" | "MANUAL_PASTE";
    autoApplyOverride?: boolean;
    actor: ReconcileActor;
    now?: Date;
  }
): Promise<{ record: PaymentEmailDTO; appliedDemandId: string | null }> {
  const now = opts.now ?? new Date();
  const cleanBody = stripHtml(raw.body);

  const outcome = mutateState((state) => {
    const knownUnits = state.contracts.map((c) => c.unitNumber);
    const knownBuyers = state.contracts.map((c) => c.buyerName);
    const parsed = parsePaymentEmail({ ...raw, body: cleanBody }, { knownUnits, knownBuyers });
    const setting = state.companySettings.find((c) => c.id === "default");
    const autoApply = opts.autoApplyOverride ?? (setting?.autoReconcilePaymentEmails ?? true);

    const recordId = newId("pmail");

    // 1. Non-payment email (inquiry, brochure request, etc.) -> ignore cleanly.
    if (!parsed.isPaymentNotice || parsed.amount === null) {
      const rec: PaymentEmailRecord = {
        id: recordId,
        source: opts.source,
        fromAddress: raw.from.trim(),
        subject: raw.subject.trim(),
        bodyText: cleanBody,
        receivedAt: raw.receivedAt ?? now,
        extractedAmount: parsed.amount,
        extractedUtr: parsed.utr,
        extractedDemandNumber: parsed.demandNumber,
        extractedUnitNumber: parsed.unitNumber,
        extractedBuyerName: parsed.buyerName,
        extractedTdsRef: parsed.tdsChallanRef,
        extractedBankName: parsed.bankName,
        matchedDemandId: null,
        matchedDemandNumber: null,
        matchedBuyerName: null,
        matchedUnitNumber: null,
        confidence: 0,
        matchReasons: ["No bank credit or payment confirmation detected."],
        status: "IGNORED",
        appliedAmount: null,
        tdsDeducted: false,
        note: "Ignored automatically (not a payment notification).",
        createdAt: now,
      };
      state.paymentEmails.push(rec);
      return { rec, auditSummary: null as string | null, appliedDemandId: null as string | null };
    }

    // 2. Duplicate UTR guard: never credit the same UTR twice.
    if (parsed.utr) {
      const utrUpper = parsed.utr.toUpperCase();
      const dupDemand = state.demandNotices.find((d) => d.paymentRef?.toUpperCase() === utrUpper);
      const dupEmail = state.paymentEmails.find(
        (e) =>
          e.extractedUtr?.toUpperCase() === utrUpper &&
          (e.status === "AUTO_APPLIED" || e.status === "CONFIRMED")
      );
      if (dupDemand || dupEmail) {
        const dupContract = dupDemand
          ? state.contracts.find((c) => c.id === dupDemand.contractId)
          : null;
        const rec: PaymentEmailRecord = {
          id: recordId,
          source: opts.source,
          fromAddress: raw.from.trim(),
          subject: raw.subject.trim(),
          bodyText: cleanBody,
          receivedAt: raw.receivedAt ?? now,
          extractedAmount: parsed.amount,
          extractedUtr: parsed.utr,
          extractedDemandNumber: parsed.demandNumber,
          extractedUnitNumber: parsed.unitNumber,
          extractedBuyerName: parsed.buyerName,
          extractedTdsRef: parsed.tdsChallanRef,
          extractedBankName: parsed.bankName,
          matchedDemandId: dupDemand?.id ?? dupEmail?.matchedDemandId ?? null,
          matchedDemandNumber: dupDemand?.demandNumber ?? dupEmail?.matchedDemandNumber ?? null,
          matchedBuyerName: dupContract?.buyerName ?? dupEmail?.matchedBuyerName ?? null,
          matchedUnitNumber: dupContract?.unitNumber ?? dupEmail?.matchedUnitNumber ?? null,
          confidence: 100,
          matchReasons: [`UTR ${parsed.utr} was already recorded on ${dupDemand?.demandNumber ?? dupEmail?.matchedDemandNumber ?? "an earlier payment"}.`],
          status: "DUPLICATE",
          appliedAmount: null,
          tdsDeducted: false,
          note: "Skipped to prevent double-crediting.",
          createdAt: now,
        };
        state.paymentEmails.push(rec);
        return { rec, auditSummary: null as string | null, appliedDemandId: null as string | null };
      }
    }

    // 3. Score against every open demand letter.
    const contractById = new Map(state.contracts.map((c) => [c.id, c]));
    const openDemands = state.demandNotices.filter((d) => deriveDemandStatus(d, now) !== "PAID");

    interface ScoredCandidate {
      demand: (typeof openDemands)[number];
      contract: NonNullable<ReturnType<typeof contractById.get>>;
      outstanding: number;
      tdsNet: number;
      tdsApplicable: boolean;
      tdsDeducted: boolean;
      score: number;
      reasons: string[];
    }

    const candidates: ScoredCandidate[] = [];
    for (const d of openDemands) {
      const contract = contractById.get(d.contractId);
      if (!contract) continue;
      const outstanding = Math.max(0, d.totalAmount - d.paidAmount);
      if (outstanding <= 0) continue;

      const tds = computeTdsForDemand(contract.totalContractValue, d.baseAmount, d.totalAmount);
      let score = 0;
      const reasons: string[] = [];
      let tdsDeducted = false;

      if (parsed.demandNumber && d.demandNumber.toUpperCase() === parsed.demandNumber.toUpperCase()) {
        score += 55;
        reasons.push(`Exact demand reference (${d.demandNumber})`);
      }
      if (parsed.unitNumber && contract.unitNumber.toUpperCase() === parsed.unitNumber.toUpperCase()) {
        score += 25;
        reasons.push(`Unit ${contract.unitNumber} matched`);
      }
      if (parsed.buyerName) {
        const pn = parsed.buyerName.toLowerCase();
        const cn = contract.buyerName.toLowerCase();
        if (pn === cn) {
          score += 20;
          reasons.push(`Buyer ${contract.buyerName} matched`);
        } else if (cn.includes(pn) || pn.includes(cn.split(" ").pop() ?? "___")) {
          score += 12;
          reasons.push(`Buyer surname matched (${contract.buyerName})`);
        }
      }

      if (Math.abs(parsed.amount - outstanding) <= 1) {
        score += 30;
        reasons.push("Amount matches full balance due");
      } else if (tds.applicable && d.paidAmount === 0 && Math.abs(parsed.amount - tds.netPayableToBuilder) <= 1) {
        score += 30;
        tdsDeducted = true;
        reasons.push(
          parsed.tdsChallanRef
            ? `Amount matches net after 1% TDS + Form 26QB (${parsed.tdsChallanRef})`
            : "Amount matches net payable after 1% Sec 194-IA TDS"
        );
      } else if (parsed.amount > 0 && parsed.amount < outstanding) {
        score += 12;
        reasons.push("Part payment within open balance");
      } else if (parsed.amount > outstanding + 1) {
        score -= 40;
        reasons.push("Amount exceeds balance due");
      }

      if (parsed.utr) {
        score += 10;
        reasons.push(`UTR ${parsed.utr} extracted`);
      }

      if (score > 0) {
        candidates.push({
          demand: d,
          contract,
          outstanding,
          tdsNet: tds.netPayableToBuilder,
          tdsApplicable: tds.applicable,
          tdsDeducted,
          score: Math.min(100, Math.max(0, score)),
          reasons,
        });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0] ?? null;
    const runnerUp = candidates[1] ?? null;
    const ambiguous = Boolean(best && runnerUp && best.score - runnerUp.score < 12);

    const canAutoApply =
      autoApply &&
      best !== null &&
      !ambiguous &&
      best.score >= AUTO_RECONCILE_THRESHOLD &&
      Boolean(parsed.utr) &&
      parsed.amount <= best.outstanding + 1 &&
      // If buyer paid 99% net of 1% TDS without a Form 26QB ref, let Finance review or confirm net credit.
      (!best.tdsDeducted || Boolean(parsed.tdsChallanRef));

    if (canAutoApply && best && parsed.utr) {
      const creditAmount =
        best.tdsDeducted && parsed.tdsChallanRef ? best.outstanding : Math.min(best.outstanding, parsed.amount);
      const applied = applyDemandPayment(state, {
        demandId: best.demand.id,
        amount: creditAmount,
        paymentRef: parsed.utr,
        tdsChallanRef: parsed.tdsChallanRef ?? undefined,
        now,
      });
      if (applied.ok) {
        const rec: PaymentEmailRecord = {
          id: recordId,
          source: opts.source,
          fromAddress: raw.from.trim(),
          subject: raw.subject.trim(),
          bodyText: cleanBody,
          receivedAt: raw.receivedAt ?? now,
          extractedAmount: parsed.amount,
          extractedUtr: parsed.utr,
          extractedDemandNumber: parsed.demandNumber,
          extractedUnitNumber: parsed.unitNumber,
          extractedBuyerName: parsed.buyerName,
          extractedTdsRef: parsed.tdsChallanRef,
          extractedBankName: parsed.bankName,
          matchedDemandId: best.demand.id,
          matchedDemandNumber: best.demand.demandNumber,
          matchedBuyerName: best.contract.buyerName,
          matchedUnitNumber: best.contract.unitNumber,
          confidence: best.score,
          matchReasons: best.reasons,
          status: "AUTO_APPLIED",
          appliedAmount: creditAmount,
          tdsDeducted: best.tdsDeducted,
          note: parsed.tdsChallanRef
            ? `Auto-marked ${applied.fullyPaid ? "Paid" : "Part-paid"} and verified Form 16B (${parsed.tdsChallanRef}).`
            : `Auto-marked ${applied.fullyPaid ? "Paid" : "Part-paid"} from bank email.`,
          createdAt: now,
        };
        state.paymentEmails.push(rec);

        const summary = `Auto-reconciled ${formatINR(creditAmount)} for ${best.contract.buyerName} (${best.contract.unitNumber}) on ${best.demand.demandNumber} from bank email (UTR ${parsed.utr}).`;
        return { rec, auditSummary: summary, appliedDemandId: best.demand.id };
      }
    }

    // Hold safely for 1-click Finance review.
    const reviewNote = !best
      ? "Could not match to an open demand letter. Select the right buyer below."
      : ambiguous
      ? "Matched more than one open demand letter. Please confirm which one to credit."
      : !parsed.utr
      ? "Bank UTR reference was missing — verify and confirm manually."
      : best.tdsDeducted && !parsed.tdsChallanRef
      ? "Amount matches 99% net of 1% TDS, without a Form 26QB ref. Confirm to apply."
      : !autoApply
      ? "Auto-reconcile is off. Review and click Confirm to apply."
      : "Medium confidence match (partial or missing demand ref). Confirm to apply.";

    const rec: PaymentEmailRecord = {
      id: recordId,
      source: opts.source,
      fromAddress: raw.from.trim(),
      subject: raw.subject.trim(),
      bodyText: cleanBody,
      receivedAt: raw.receivedAt ?? now,
      extractedAmount: parsed.amount,
      extractedUtr: parsed.utr,
      extractedDemandNumber: parsed.demandNumber,
      extractedUnitNumber: parsed.unitNumber,
      extractedBuyerName: parsed.buyerName,
      extractedTdsRef: parsed.tdsChallanRef,
      extractedBankName: parsed.bankName,
      matchedDemandId: best?.demand.id ?? null,
      matchedDemandNumber: best?.demand.demandNumber ?? null,
      matchedBuyerName: best?.contract.buyerName ?? null,
      matchedUnitNumber: best?.contract.unitNumber ?? null,
      confidence: best?.score ?? 25,
      matchReasons: best?.reasons ?? ["Payment amount found, awaiting manual match."],
      status: "NEEDS_REVIEW",
      appliedAmount: null,
      tdsDeducted: best?.tdsDeducted ?? false,
      note: reviewNote,
      createdAt: now,
    };
    state.paymentEmails.push(rec);
    return { rec, auditSummary: null as string | null, appliedDemandId: null as string | null };
  });

  if (outcome.auditSummary) {
    await recordAuditLog({
      user: opts.actor,
      action: "AUTO_PAYMENT_RECONCILED",
      entityType: "DEMAND",
      entityId: outcome.appliedDemandId ?? undefined,
      summary: outcome.auditSummary,
    });
  }

  return {
    record: toPaymentEmailDTO(outcome.rec),
    appliedDemandId: outcome.appliedDemandId,
  };
}
