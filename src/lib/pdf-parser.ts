import { getDocumentProxy } from "unpdf";

/**
 * Reads a sale / allotment agreement PDF and pulls out the buyer, the property, the money
 * and the construction-linked payment stages.
 *
 * Two rules shape this file:
 *  1. Nothing is invented. A detail that is not in the PDF comes back empty and is listed in
 *     `warnings`, so a person fills it in. Guessing a buyer's email or a payment stage is worse
 *     than leaving it blank.
 *  2. Layout matters. Text is rebuilt into real lines and table columns from the position of
 *     every word on the page, so "label: value" lists, two-column forms and tables all work.
 */

export interface ParsedScheduleRow {
  stageOrder: number;
  stageName: string;
  percentage: number;
  baseAmount: number;
  gstAmount: number;
  totalAmount: number;
}

export interface ParsedContractResult {
  contractNumber: string;
  /** Project and tower as written in the contract, used to suggest which tower it belongs to. */
  projectHint: string;
  unitNumber: string;
  floorNumber: number;
  carpetAreaSqFt: number;
  buyerName: string;
  coApplicantName: string;
  buyerEmail: string;
  buyerWhatsApp: string;
  loanBankName: string;
  loanAccountRef: string;
  bankOfficerEmail: string;
  totalContractValue: number;
  gstRate: number;
  /** YYYY-MM-DD, or "" when the date was not found. */
  agreementDate: string;
  schedule: ParsedScheduleRow[];
  extractionMethod: "GEMINI_AI" | "LOCAL_PARSER";
  /** Share of the expected details that were actually found, 0 to 99. */
  confidence: number;
  /** How many of the details every contract should carry were found in this one. */
  fieldsFound: number;
  fieldsExpected: number;
  /** Plain-language notes about anything missing or doubtful. */
  warnings: string[];
  rawTextPreview: string;
}

const MAX_PAGES = 60;

/* -------------------------------------------------------------------------- */
/*  1. Rebuild lines and columns from the page layout                          */
/* -------------------------------------------------------------------------- */

interface Glyph {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Groups positioned text into lines (same height on the page) and marks wide horizontal
 * gaps with a tab, which is how table columns and side-by-side fields are told apart.
 */
function groupIntoLines(glyphs: Glyph[]): string[] {
  const sorted = [...glyphs].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Glyph[][] = [];
  for (const glyph of sorted) {
    const row = rows[rows.length - 1];
    const tolerance = Math.max(2, glyph.h * 0.45);
    if (row && Math.abs(row[0].y - glyph.y) <= tolerance) row.push(glyph);
    else rows.push([glyph]);
  }

  return rows
    .map((row) => {
      row.sort((a, b) => a.x - b.x);
      let text = "";
      let end = 0;
      row.forEach((glyph, index) => {
        if (index > 0) {
          const gap = glyph.x - end;
          if (gap > Math.max(9, glyph.h * 0.9)) text += "\t";
          else if (gap > glyph.h * 0.12 && !text.endsWith(" ") && !glyph.str.startsWith(" ")) text += " ";
        }
        text += glyph.str;
        end = glyph.x + glyph.w;
      });
      return text
        .replace(/[ \u00A0]+/g, " ")
        .replace(/ ?\t ?/g, "\t")
        .trim();
    })
    .filter(Boolean);
}

/** Every line of text in the PDF, top to bottom, with tabs between table columns. */
export async function extractPdfLines(buffer: Buffer | Uint8Array): Promise<string[]> {
  // pdf.js takes ownership of the bytes it is given, so it always gets its own copy.
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const lines: string[] = [];
  const pageCount = Math.min(pdf.numPages, MAX_PAGES);

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const glyphs: Glyph[] = [];
    for (const item of content.items as Array<{ str?: string; transform?: number[]; width?: number; height?: number }>) {
      if (!item.str || !item.str.trim() || !item.transform) continue;
      glyphs.push({
        str: item.str,
        x: item.transform[4],
        y: item.transform[5],
        w: item.width ?? 0,
        h: Math.abs(item.transform[3]) || item.height || 10,
      });
    }
    lines.push(...groupIntoLines(glyphs));
  }
  return lines;
}

/* -------------------------------------------------------------------------- */
/*  2. Small, strict value readers                                             */
/* -------------------------------------------------------------------------- */

type Raw = string | number | null | undefined;

function text(value: Raw): string {
  return value === null || value === undefined ? "" : String(value).replace(/\s+/g, " ").trim();
}

function cleanName(value: Raw): string {
  return text(value)
    .replace(/^[\s:;,.\-–]+|[\s:;,\-–]+$/g, "")
    .slice(0, 90);
}

/** A reference such as "ALLOT-2026-A704", "A-704" or "HDFC-HL-8841209". */
function cleanToken(value: Raw): string {
  const match = text(value).match(/[A-Za-z0-9][A-Za-z0-9\-\/_.]*/);
  return match ? match[0].replace(/[.\-\/_]+$/, "").toUpperCase() : "";
}

function cleanEmail(value: Raw): string {
  const match = text(value).match(/[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}/i);
  return match ? match[0].toLowerCase() : "";
}

/** Indian mobile numbers become +91XXXXXXXXXX; other countries are kept only when written with a + code. */
function cleanPhone(value: Raw): string {
  const match = text(value).match(/\+?\d[\d\s\-().]{7,17}\d/);
  if (!match) return "";
  const digits = match[0].replace(/\D/g, "");
  if (match[0].trim().startsWith("+") && !digits.startsWith("91")) {
    return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : "";
  }
  const local =
    digits.length === 12 && digits.startsWith("91")
      ? digits.slice(2)
      : digits.length === 11 && digits.startsWith("0")
      ? digits.slice(1)
      : digits;
  return local.length === 10 && /^[6-9]/.test(local) ? `+91${local}` : "";
}

/** "Rs. 1,38,00,000/-", "₹1.38 Cr", "138 Lakhs", "INR 13800000" -> rupees. 0 when nothing usable is found. */
function parseAmount(value: Raw): number {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
  const cleaned = text(value).replace(/(?:Rs\.?|INR|₹|Rupees)/gi, " ");
  const match = cleaned.match(/(\d[\d,]*(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|l)?\b/i);
  if (!match) return 0;
  const number = parseFloat(match[1].replace(/,/g, ""));
  if (!Number.isFinite(number) || number <= 0) return 0;
  const unit = (match[2] ?? "").toLowerCase();
  if (unit.startsWith("cr")) return Math.round(number * 1_00_00_000);
  if (unit.startsWith("l")) return Math.round(number * 1_00_000);
  return Math.round(number);
}

function parsePercent(value: Raw): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
  const match = text(value).match(/(\d{1,3}(?:\.\d{1,2})?)/);
  if (!match) return null;
  const number = parseFloat(match[1]);
  return number >= 0 && number <= 100 ? number : null;
}

function parseInteger(value: Raw): number {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
  const match = text(value).match(/\d[\d,]*/);
  return match ? parseInt(match[0].replace(/,/g, ""), 10) || 0 : 0;
}

function parseFloor(value: Raw): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
  const raw = text(value);
  if (!raw) return null;
  if (/^(?:g|gr|ground|stilt)\b/i.test(raw)) return 0;
  const match = raw.match(/\d{1,3}/);
  return match ? parseInt(match[0], 10) : null;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function isoDate(year: number, month: number, day: number): string {
  if (!(year >= 1990 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31)) return "";
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Understands 2026-08-18, 18/08/2026, 18.08.2026, 18 August 2026, 18th Aug, 2026 and August 18, 2026. */
function parseDate(value: Raw): string {
  const raw = text(value);
  if (!raw) return "";
  let m = raw.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return isoDate(+m[1], +m[2], +m[3]);
  // Indian contracts write the day first.
  m = raw.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (m) return isoDate(+m[3], +m[2], +m[1]);
  m = raw.match(/(\d{1,2})(?:st|nd|rd|th)?[\s\-]+(?:day\s+of\s+)?([A-Za-z]{3,9})\.?,?[\s\-]+(\d{4})/i);
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) return isoDate(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1]);
  m = raw.match(/([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i);
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) return isoDate(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]);
  return "";
}

function cleanBank(value: Raw): string {
  const raw = cleanName(value);
  if (!raw) return "";
  if (/^(?:n\.?\/?a\.?|nil|none|no|not\s+applicable|self|self[\s-]*fund(?:ed|ing)?|own\s+(?:funds?|contribution)|-+)$/i.test(raw)) {
    return "Self-Funded";
  }
  return raw;
}

/* -------------------------------------------------------------------------- */
/*  3. Labelled details                                                        */
/* -------------------------------------------------------------------------- */

type FieldKey =
  | "bankEmail"
  | "buyerEmail"
  | "whatsapp"
  | "phone"
  | "coApplicant"
  | "loanRef"
  | "loanBank"
  | "buyer"
  | "contractNumber"
  | "agreementDate"
  | "totalValue"
  | "project"
  | "tower"
  | "unit"
  | "floor"
  | "carpetArea"
  | "gst";

/** Labels as they appear in Indian agreements. More specific wordings come first. */
const LABELS: Array<[FieldKey, string]> = [
  ["bankEmail", String.raw`(?:bank(?:\s+officer)?|lender|loan\s+desk|disbursement)(?:'s)?\s+e-?mail(?:\s+(?:id|address))?`],
  ["buyerEmail", String.raw`(?:(?:buyer|allottee|purchaser|applicant|customer)(?:'s)?\s+)?e-?mail(?:\s+(?:id|address))?`],
  ["whatsapp", String.raw`whats\s?app(?:\s+(?:no\.?|number))?`],
  ["phone", String.raw`(?:mobile|phone|contact|cell|telephone)(?:\s+(?:no\.?|number))?`],
  ["coApplicant", String.raw`(?:co[-\s]?applicant|co[-\s]?allottee|co[-\s]?buyer|co[-\s]?purchaser|joint\s+(?:buyer|allottee|applicant|holder)|second\s+(?:applicant|allottee))(?:'s)?(?:\s+name)?`],
  ["loanRef", String.raw`loan\s+(?:account|a\/c|ref(?:erence)?|sanction|application)(?:\s+(?:no\.?|number|ref\.?|id))?`],
  ["loanBank", String.raw`(?:home\s+loan\s+(?:bank|provider|lender)|loan\s+bank|lender(?:\s+bank)?|financier|financing\s+bank|housing\s+finance(?:\s+company)?|name\s+of\s+(?:the\s+)?bank|bank\s+name)`],
  ["buyer", String.raw`(?:name\s+of\s+(?:the\s+)?)?(?:primary\s+|first\s+|sole\s+)?(?:buyer|allottee|purchaser|applicant|customer)(?:'s)?(?:\s+name)?`],
  ["contractNumber", String.raw`(?:contract|allotment|agreement|booking|application)\s+(?:no\.?|number|ref\.?|reference|id)`],
  ["agreementDate", String.raw`(?:agreement|allotment|booking|execution)\s+date|date\s+of\s+(?:the\s+)?(?:agreement|allotment|execution|booking)`],
  ["totalValue", String.raw`(?:total\s+)?(?:agreement|contract|sale|purchase)\s+(?:value|consideration|price|amount)|total\s+(?:sale\s+)?consideration|consideration\s+(?:amount|value)|total\s+(?:value|price|cost)`],
  ["project", String.raw`(?:name\s+of\s+(?:the\s+)?)?project(?:\s+name)?`],
  ["tower", String.raw`(?:tower|wing|building|block)(?:\s+(?:no\.?|name))?`],
  ["unit", String.raw`(?:unit|flat|apartment)(?:\s+(?:no\.?|number))?`],
  ["floor", String.raw`floor(?:\s+(?:no\.?|number))?`],
  ["carpetArea", String.raw`(?:rera\s+)?carpet\s+area`],
  ["gst", String.raw`(?:applicable\s+)?gst(?:\s+rate)?`],
];

/** A label counts only when it is followed by a colon, an equals sign, a spaced dash or a column gap. */
const LABEL_RE = new RegExp(
  String.raw`(?<![A-Za-z-])(?:` +
    LABELS.map(([key, source]) => `(?<${key}>${source})`).join("|") +
    String.raw`)[ ]*(?:[:：=]|\t|[ ][-–][ ])[ \t]*`,
  "gi"
);

interface Candidate {
  /** What follows the label. */
  value: string;
  /** The label exactly as written, e.g. "Allottee Email ID". */
  label: string;
  /** Where in the document it was found. */
  at: number;
}

type Labelled = Partial<Record<FieldKey, Candidate[]>>;

/**
 * Finds every known label and takes what follows it, up to the next label, the next column
 * or the end of the line. If the value sits on the line below its label, that line is used.
 * Every occurrence is kept, in order, so the caller can tell a letterhead from the buyer's details.
 */
function readLabelledFields(fullText: string): Labelled {
  const matches: Array<{ key: FieldKey; label: string; start: number; end: number }> = [];
  for (const match of fullText.matchAll(LABEL_RE)) {
    const key = (Object.keys(match.groups ?? {}) as FieldKey[]).find((k) => match.groups?.[k] !== undefined);
    if (key && match.index !== undefined) {
      matches.push({ key, label: match.groups?.[key] ?? "", start: match.index, end: match.index + match[0].length });
    }
  }

  const found: Labelled = {};
  matches.forEach((match, index) => {
    const nextLabel = matches[index + 1]?.start ?? fullText.length;
    const lineEnd = fullText.indexOf("\n", match.end);
    const cellEnd = fullText.indexOf("\t", match.end);
    const stops = [nextLabel, lineEnd < 0 ? fullText.length : lineEnd, cellEnd < 0 ? fullText.length : cellEnd];
    let value = fullText.slice(match.end, Math.min(...stops)).trim();

    if (!value && lineEnd >= 0 && lineEnd < nextLabel) {
      // "Buyer Name:" on one line and the name on the next.
      const nextLineEnd = fullText.indexOf("\n", lineEnd + 1);
      const below = fullText.slice(lineEnd + 1, Math.min(nextLineEnd < 0 ? fullText.length : nextLineEnd, nextLabel));
      value = below.split("\t")[0].trim();
    }
    if (value) (found[match.key] ??= []).push({ value, label: match.label, at: match.start });
  });
  return found;
}

/**
 * The buyer's email. An address labelled as the buyer's wins; otherwise the first one written
 * after the buyer's name. An unlabelled address above the buyer's name is the developer's
 * letterhead, so it is never used. If the document names no buyer at all, a lone address is
 * offered but flagged for checking.
 */
function pickBuyerEmail(labelled: Labelled, bankEmail: string): { value: string; doubtful: boolean } {
  const candidates = (labelled.buyerEmail ?? []).filter((c) => {
    const email = cleanEmail(c.value);
    return email !== "" && email !== bankEmail;
  });
  const explicit = candidates.find((c) => /buyer|allottee|purchaser|applicant|customer/i.test(c.label));
  if (explicit) return { value: explicit.value, doubtful: false };
  const buyerAt = labelled.buyer?.[0]?.at;
  if (buyerAt !== undefined) {
    const afterBuyer = candidates.find((c) => c.at > buyerAt);
    return { value: afterBuyer?.value ?? "", doubtful: false };
  }
  return candidates[0] ? { value: candidates[0].value, doubtful: true } : { value: "", doubtful: false };
}

/** The first usable mobile number, preferring one written after the buyer's name (not the office line). */
function pickPhone(candidates: Candidate[] | undefined, buyerAt: number | undefined): string {
  const valid = (candidates ?? []).filter((c) => cleanPhone(c.value) !== "");
  const afterBuyer = buyerAt === undefined ? undefined : valid.find((c) => c.at > buyerAt);
  return (afterBuyer ?? valid[0])?.value ?? "";
}

/* -------------------------------------------------------------------------- */
/*  4. Payment stages                                                          */
/* -------------------------------------------------------------------------- */

interface RawStage {
  name: Raw;
  pct: Raw;
  amount: Raw;
}

const SCHEDULE_HEADING =
  /payment\s+(?:schedule|plan|milestones?)|schedule\s+of\s+payments?|construction[\s-]*linked|stage[\s-]*wise\s+payment|instal?lment\s+(?:schedule|plan)/i;
const PERCENT = /(\d{1,3}(?:\.\d{1,2})?)\s*(?:%|per\s?cent\b)/i;
const MONEY = /(?:Rs\.?|INR|₹)\s*(\d[\d,]*(?:\.\d+)?)/i;
/** Lines that carry a percentage but are not a payment stage. */
const NOT_A_STAGE =
  /^(?:applicable\s+)?(?:gst|tds|tax(?:es)?|interest|stamp|registration\s+(?:charges?|fees?)|penalt|brokerage|maintenance|total|sub-?total|grand|delay|cancellation|forfeit)|per\s+annum|\bp\.a\.|\binterest\b/i;
const SERIAL =
  /^\s*(?:(?:stage|milestone|instal?lment|ms|sr\.?|s\.?\s?no\.?)\s*[-#.]?\s*)?(?:\(?\d{1,2}\)?|\(?[ivx]{1,4}\)|\(?[a-h]\))(?=[\s.):\-–]|$)[.):\-–]?\s*/i;

function stripSerial(value: string): string {
  return value.replace(SERIAL, "");
}

function tidyStageName(value: string): string {
  const name = value
    .replace(/^[\s|:;,\-–—@=]+/, "")
    .replace(/[\s|:;,\-–—@=(]+$/, "")
    .replace(/\s+(?:of|being|equal\s+to|i\.e\.?|at)$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return name ? name[0].toUpperCase() + name.slice(1) : "";
}

function isAmountCell(cell: string): boolean {
  return /^(?:Rs\.?|INR|₹)?\s*\d[\d,]*(?:\.\d+)?(?:\s*\/-)?$/i.test(cell);
}

/** What may follow the percentage on a genuine plan row: nothing, a separator, an amount, or "of the agreement value". */
const AFTER_PERCENT_ON_A_ROW = /^\s*(?:$|[-–—:|,;.(]|of\b|on\b|at\b|upon\b|within\b|Rs\b|INR\b|₹)/i;

/**
 * One line of a payment plan: "1. Booking | 10% | Rs. 13,80,000", a table row, or "On plinth - 15%".
 * With `strict`, the line must also be shaped like a plan row, which keeps ordinary sentences that
 * happen to contain a percentage ("audit completed with 95% compliance") out of the plan.
 */
function readStageLine(line: string, strict = false): RawStage | null {
  const percent = PERCENT.exec(line);
  if (!percent) return null;
  const pct = parseFloat(percent[1]);
  if (!(pct > 0 && pct <= 100)) return null;

  const cells = line
    .split(/\t|\|/)
    .map((cell) => cell.trim())
    .filter(Boolean);

  if (strict && cells.length < 2) {
    const startsWithPercent = stripSerial(line.slice(0, percent.index)).trim() === "";
    const after = line.slice(percent.index + percent[0].length);
    if (!startsWithPercent && !AFTER_PERCENT_ON_A_ROW.test(after)) return null;
  }

  let name = "";
  if (cells.length >= 2) {
    name =
      cells
        .map((cell) => stripSerial(cell))
        .find((cell) => /[A-Za-z]{3,}/.test(cell) && !PERCENT.test(cell) && !isAmountCell(cell)) ?? "";
  }
  if (!name) {
    const before = stripSerial(line.slice(0, percent.index));
    const after = line.slice(percent.index + percent[0].length).replace(MONEY, " ");
    name = /[A-Za-z]{3,}/.test(before) ? before : after;
  }
  name = tidyStageName(name.replace(/[\t|]/g, " "));
  if (name.length < 3 || name.length > 90 || NOT_A_STAGE.test(name)) return null;

  // The rupee amount, if the row states one (never the percentage or the serial number).
  const withoutPercent = line.slice(0, percent.index) + " " + line.slice(percent.index + percent[0].length);
  const money = MONEY.exec(withoutPercent);
  let amount: number | null = money ? parseAmount(money[1]) : null;
  if (amount === null) {
    const bare = cells.find((cell) => isAmountCell(cell) && cell.replace(/\D/g, "").length >= 4);
    amount = bare ? parseAmount(bare) : null;
  }
  return { name, pct, amount };
}

function collectStages(lines: string[], strict = false): RawStage[] {
  const stages: RawStage[] = [];
  let running = 0;
  for (const line of lines) {
    const stage = readStageLine(line, strict);
    if (!stage) continue;
    stages.push(stage);
    running += Number(stage.pct);
    // A complete plan ends at 100%; later percentages (interest, penalties) are not stages.
    if (running >= 99.5) break;
  }
  return stages;
}

/** Looks under a "payment schedule" style heading first, then anywhere in the document. */
function readSchedule(lines: string[]): RawStage[] {
  const headings = lines
    .map((line, index) => (SCHEDULE_HEADING.test(line) && !PERCENT.test(line) ? index : -1))
    .filter((index) => index >= 0)
    .reverse();
  for (const heading of headings) {
    const stages = collectStages(lines.slice(heading + 1));
    if (stages.length >= 2) return stages;
  }
  // No heading to go by: only accept lines shaped like plan rows, and never a lone one.
  const loose = collectStages(lines, true);
  return loose.length >= 2 ? loose : [];
}

/* -------------------------------------------------------------------------- */
/*  5. Putting a result together                                               */
/* -------------------------------------------------------------------------- */

interface RawContract {
  contractNumber: Raw;
  agreementDate: Raw;
  project: Raw;
  tower: Raw;
  unit: Raw;
  floor: Raw;
  carpetArea: Raw;
  buyer: Raw;
  coApplicant: Raw;
  buyerEmail: Raw;
  /** True when the only email found is not labelled as the buyer's and sits above the buyer's name. */
  buyerEmailDoubtful?: boolean;
  whatsapp: Raw;
  /** A number labelled "Phone" or "Mobile", used only when no WhatsApp number is given. */
  phone: Raw;
  loanBank: Raw;
  loanRef: Raw;
  bankEmail: Raw;
  totalValue: Raw;
  gst: Raw;
  stages: RawStage[];
}

function formatRupees(value: number): string {
  return `Rs. ${new Intl.NumberFormat("en-IN").format(Math.round(value))}`;
}

function assemble(
  raw: RawContract,
  method: ParsedContractResult["extractionMethod"],
  rawText: string,
  extraWarnings: string[] = []
): ParsedContractResult {
  const warnings: string[] = [...extraWarnings];
  const missing: string[] = [];
  let found = 0;
  const check = (ok: boolean, label: string) => {
    if (ok) found += 1;
    else missing.push(label);
  };

  const contractNumber = cleanToken(raw.contractNumber);
  const agreementDate = parseDate(raw.agreementDate);
  const project = cleanName(raw.project);
  const tower = cleanName(raw.tower);
  const projectHint = project && tower && !project.toLowerCase().includes(tower.toLowerCase()) ? `${project} ${tower}` : project || tower;
  const unitNumber = cleanToken(raw.unit);
  const carpetAreaSqFt = parseInteger(raw.carpetArea);
  const buyerName = cleanName(raw.buyer);
  const coApplicantName = cleanName(raw.coApplicant);
  const bankOfficerEmail = cleanEmail(raw.bankEmail);
  const buyerEmail = cleanEmail(raw.buyerEmail);
  if (buyerEmail && raw.buyerEmailDoubtful) {
    warnings.push(`The email ${buyerEmail} is not labelled as the buyer's. Check that it is not the developer's own address.`);
  }
  const loanBankName = cleanBank(raw.loanBank) || "Self-Funded";
  const loanAccountRef = loanBankName === "Self-Funded" ? "" : cleanToken(raw.loanRef);

  let floorNumber = parseFloor(raw.floor);
  const floorWasRead = floorNumber !== null;
  if (floorNumber === null) {
    // "A-704" is on the 7th floor, "T1-1101" on the 11th: the usual numbering convention.
    const digits = unitNumber.match(/(\d{3,4})[A-Z]?$/);
    floorNumber = digits ? Math.floor(parseInt(digits[1], 10) / 100) : 0;
  }

  let buyerWhatsApp = cleanPhone(raw.whatsapp);
  if (!buyerWhatsApp) {
    buyerWhatsApp = cleanPhone(raw.phone);
    if (buyerWhatsApp) {
      warnings.push("The WhatsApp number was taken from the phone number in the contract. Check that the buyer uses WhatsApp on it.");
    }
  }

  const gstRead = parsePercent(raw.gst);
  const gstRate = gstRead ?? 5;

  // Payment stages: keep only rows with a real name and a real percentage.
  const stages = raw.stages
    .map((stage) => ({
      name: tidyStageName(text(stage.name)),
      pct: parsePercent(stage.pct) ?? 0,
      amount: parseAmount(stage.amount),
    }))
    .filter((stage) => stage.name.length >= 3 && stage.pct > 0);
  const pctTotal = stages.reduce((sum, stage) => sum + stage.pct, 0);
  const scheduleComplete = stages.length >= 2 && Math.abs(pctTotal - 100) <= 0.5;
  const statedAmounts = stages.every((stage) => stage.amount > 0) ? stages.reduce((sum, stage) => sum + stage.amount, 0) : 0;

  let totalContractValue = parseAmount(raw.totalValue);
  const totalWasRead = totalContractValue > 0;
  if (!totalWasRead && scheduleComplete && statedAmounts > 0) {
    totalContractValue = statedAmounts;
    warnings.push(`The agreement value was not stated, so it was added up from the stage amounts: ${formatRupees(statedAmounts)}.`);
  }

  const schedule: ParsedScheduleRow[] = stages.map((stage, index) => {
    const baseAmount = stage.amount > 0 ? stage.amount : Math.round((totalContractValue * stage.pct) / 100);
    const gstAmount = Math.round((baseAmount * gstRate) / 100);
    return {
      stageOrder: index + 1,
      stageName: stage.name,
      percentage: Number(stage.pct.toFixed(2)),
      baseAmount,
      gstAmount,
      totalAmount: baseAmount + gstAmount,
    };
  });

  check(Boolean(buyerName), "buyer name");
  check(Boolean(unitNumber), "unit number");
  check(Boolean(projectHint), "project or tower");
  check(totalWasRead, "agreement value");
  check(Boolean(buyerEmail), "buyer email");
  check(Boolean(buyerWhatsApp), "WhatsApp number");
  check(Boolean(contractNumber), "contract number");
  check(Boolean(agreementDate), "agreement date");
  check(floorWasRead, "floor");
  check(carpetAreaSqFt > 0, "carpet area");
  check(gstRead !== null, "GST rate");
  check(scheduleComplete, "payment stages");

  // "payment stages" gets its own, more useful sentence below.
  const missingDetails = missing.filter((label) => label !== "payment stages" && label !== "GST rate" && label !== "floor");
  if (missingDetails.length > 0) {
    warnings.push(`Not found in the PDF: ${missingDetails.join(", ")}. Please fill ${missingDetails.length === 1 ? "it" : "them"} in.`);
  }
  if (!floorWasRead && unitNumber) {
    warnings.push(`The floor was not stated, so it was worked out from the unit number (${unitNumber}).`);
  }
  if (gstRead === null) {
    warnings.push("The GST rate was not found, so the usual 5% is filled in.");
  }
  if (stages.length === 0) {
    warnings.push("No payment stages were found in this PDF. Add them below, or use the tower's standard stages.");
  } else if (!scheduleComplete) {
    warnings.push(
      `The payment stages add up to ${pctTotal.toFixed(pctTotal % 1 === 0 ? 0 : 1)}%, not 100%. A stage may be missing or misread.`
    );
  } else if (totalWasRead && statedAmounts > 0 && Math.abs(statedAmounts - totalContractValue) > Math.max(10, totalContractValue * 0.005)) {
    warnings.push(
      `The stage amounts add up to ${formatRupees(statedAmounts)}, but the agreement value is ${formatRupees(totalContractValue)}.`
    );
  }

  const fieldsExpected = 12;
  return {
    contractNumber,
    projectHint,
    unitNumber,
    floorNumber,
    carpetAreaSqFt,
    buyerName,
    coApplicantName,
    buyerEmail,
    buyerWhatsApp,
    loanBankName,
    loanAccountRef,
    bankOfficerEmail,
    totalContractValue,
    gstRate,
    agreementDate,
    schedule,
    extractionMethod: method,
    confidence: Math.min(99, Math.round((found / fieldsExpected) * 100)),
    fieldsFound: found,
    fieldsExpected,
    warnings,
    rawTextPreview: rawText.slice(0, 4000),
  };
}

/** The built-in reader: works on any PDF with a text layer and labelled details. */
export function parseContractLines(lines: string[], extraWarnings: string[] = []): ParsedContractResult {
  const fullText = lines.join("\n");
  const labelled = readLabelledFields(fullText);
  const first = (key: FieldKey): string => labelled[key]?.[0]?.value ?? "";
  const flat = fullText.replace(/\t/g, " ");
  const buyerAt = labelled.buyer?.[0]?.at;
  const bankEmail = first("bankEmail");
  const buyerEmail = pickBuyerEmail(labelled, cleanEmail(bankEmail));

  // A few details are often written inside a sentence rather than as a labelled field.
  const inline = (pattern: RegExp): string => pattern.exec(flat)?.[1]?.trim() ?? "";
  const unit =
    first("unit") ||
    inline(/\b(?:flat|unit|apartment)\s+(?:bearing\s+)?(?:no\.?|number)\s*[:\-]?\s*([A-Z]{0,3}\d?-?\d{2,4}[A-Z]?)\b/i);
  const totalValue =
    first("totalValue") ||
    inline(/(?:total\s+)?(?:sale\s+)?consideration\s+of\s+((?:Rs\.?|INR|₹)\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:crores?|cr|lakhs?|lacs?))?)/i);
  const agreementDate =
    first("agreementDate") ||
    inline(/(?:made|executed|entered\s+into)\s+(?:at\s+[A-Za-z]+\s+)?(?:on\s+)?(?:this\s+)?(\d{1,2}.{3,28}?\d{4})/i);
  const gst = first("gst") || inline(/\bgst\s*(?:@|at|of)?\s*(\d{1,2}(?:\.\d+)?\s*%)/i);
  const carpetArea =
    first("carpetArea") ||
    inline(/carpet\s+area\s+(?:of|admeasuring|measuring|being)?\s*(?:about\s+|approximately\s+)?(\d[\d,]*(?:\.\d+)?)\s*(?:sq|square)/i);
  const floor = first("floor") || inline(/\bon\s+the\s+(\d{1,2})(?:st|nd|rd|th)\s+floor\b/i);
  const project = first("project") || inline(/\bproject\s+(?:known|named|called)\s+as\s+["“']?([^,.;"”'\n]{3,60})/i);
  const tower = first("tower") || inline(/\b((?:tower|wing|building|block)\s+[A-Z0-9]{1,3})\b/i);

  return assemble(
    {
      contractNumber: first("contractNumber"),
      agreementDate,
      project,
      tower,
      unit,
      floor,
      carpetArea,
      buyer: first("buyer"),
      coApplicant: first("coApplicant"),
      buyerEmail: buyerEmail.value,
      buyerEmailDoubtful: buyerEmail.doubtful,
      whatsapp: pickPhone(labelled.whatsapp, buyerAt),
      phone: pickPhone(labelled.phone, buyerAt),
      loanBank: first("loanBank"),
      loanRef: first("loanRef"),
      bankEmail,
      totalValue,
      gst,
      stages: readSchedule(lines),
    },
    "LOCAL_PARSER",
    fullText,
    extraWarnings
  );
}

/* -------------------------------------------------------------------------- */
/*  6. Gemini (optional): reads any layout, including scanned pages            */
/* -------------------------------------------------------------------------- */

const GEMINI_PROMPT = `You are reading an Indian real-estate sale agreement or allotment letter with a construction-linked payment plan.
Return ONE JSON object with exactly these keys. Use null for anything that is not written in the document. Never guess.
{
  "contractNumber": string | null,
  "agreementDate": string | null,          // as written, e.g. "18 August 2026"
  "project": string | null,                // project name
  "tower": string | null,                  // tower, wing or building
  "unit": string | null,                   // flat / unit number
  "floor": string | number | null,
  "carpetArea": string | number | null,    // in square feet
  "buyer": string | null,                  // first / primary buyer's full name
  "coApplicant": string | null,
  "buyerEmail": string | null,             // the buyer's email, not the developer's or the bank's
  "whatsapp": string | null,               // the buyer's WhatsApp number, if one is labelled as such
  "phone": string | null,                  // the buyer's mobile number
  "loanBank": string | null,               // home-loan lender, or null if self-funded
  "loanRef": string | null,                // loan account or sanction reference
  "bankEmail": string | null,              // the lender's email for disbursement requests
  "totalValue": string | number | null,    // total agreement value / consideration in rupees, excluding GST
  "gst": string | number | null,           // GST rate in percent
  "stages": [ { "name": string, "pct": number, "amount": number | null } ]   // payment stages in order; pct is percent of the agreement value
}`;

async function readWithGemini(pdfBytes: Uint8Array, rawText: string): Promise<{ result: ParsedContractResult | null; error: string | null }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return { result: null, error: null };
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                // The PDF itself is sent, so scanned pages can be read as well as typed ones.
                { inlineData: { mimeType: "application/pdf", data: Buffer.from(pdfBytes).toString("base64") } },
                { text: GEMINI_PROMPT },
              ],
            },
          ],
          generationConfig: { responseMimeType: "application/json", temperature: 0 },
        }),
      }
    );
    if (!response.ok) return { result: null, error: `Gemini answered with status ${response.status}` };

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const jsonText = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
    if (!jsonText.trim()) return { result: null, error: "Gemini returned an empty answer" };

    const parsed = JSON.parse(jsonText) as Partial<RawContract> & { stages?: unknown };
    const stages = Array.isArray(parsed.stages)
      ? (parsed.stages as Array<Partial<RawStage>>).map((stage) => ({ name: stage?.name, pct: stage?.pct, amount: stage?.amount }))
      : [];
    const result = assemble(
      {
        contractNumber: parsed.contractNumber,
        agreementDate: parsed.agreementDate,
        project: parsed.project,
        tower: parsed.tower,
        unit: parsed.unit,
        floor: parsed.floor,
        carpetArea: parsed.carpetArea,
        buyer: parsed.buyer,
        coApplicant: parsed.coApplicant,
        buyerEmail: parsed.buyerEmail,
        whatsapp: parsed.whatsapp,
        phone: parsed.phone,
        loanBank: parsed.loanBank,
        loanRef: parsed.loanRef,
        bankEmail: parsed.bankEmail,
        totalValue: parsed.totalValue,
        gst: parsed.gst,
        stages,
      },
      "GEMINI_AI",
      rawText
    );
    return { result, error: null };
  } catch (err) {
    const reason = err instanceof Error && err.name === "AbortError" ? "Gemini took too long to answer" : "Gemini could not be reached";
    return { result: null, error: reason };
  } finally {
    clearTimeout(timer);
  }
}

/* -------------------------------------------------------------------------- */
/*  7. Entry point                                                             */
/* -------------------------------------------------------------------------- */

export async function parseContractPdfBuffer(buffer: Buffer | Uint8Array): Promise<ParsedContractResult> {
  const bytes = new Uint8Array(buffer);

  let lines: string[];
  try {
    lines = await extractPdfLines(bytes);
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (/password/i.test(message)) {
      throw new Error("This PDF is password-protected. Remove the password and upload it again.");
    }
    throw new Error("This file could not be opened as a PDF. It may be damaged.");
  }
  const rawText = lines.join("\n");
  const hasText = rawText.replace(/\s/g, "").length >= 40;

  const gemini = await readWithGemini(bytes, rawText);
  if (gemini.result) return gemini.result;

  if (!hasText) {
    throw new Error(
      gemini.error
        ? `This PDF has no text layer (it looks like a scan) and ${gemini.error.toLowerCase()}. Please try again, or upload the typed PDF.`
        : "This PDF has no text layer, so it looks like a scan. Connect Gemini under Team & settings to read scanned contracts, or upload the typed PDF."
    );
  }

  return parseContractLines(
    lines,
    gemini.error ? [`${gemini.error}, so the built-in reader was used instead.`] : []
  );
}
