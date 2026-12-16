import crypto from "crypto";
import { DEFAULT_LATE_INTEREST_RATE_PCT, TDS_THRESHOLD_INR } from "./compliance";
import { computeInventoryStatus } from "./inventory";
import {
  renderDemandEmail,
  renderDemandWhatsApp,
  sandboxEmailResult,
  sandboxWhatsAppResult,
  type DemandMessageContext,
} from "./notifications";
import type {
  AuditLogRecord,
  CompanySettingRecord,
  ContractRecord,
  DatabaseState,
  DemandNoticeRecord,
  InventoryItemRecord,
  InventoryLogRecord,
  MaterialRequestRecord,
  MilestoneRecord,
  NotificationLogRecord,
  PaymentEmailRecord,
  PaymentScheduleItemRecord,
  ProjectRecord,
  UserRecord,
} from "./records";

/**
 * Initial starter portfolio created when no datastore file exists yet.
 *
 * Every date is expressed relative to "now", so the data always looks current:
 * there is always something overdue, something due this week, and a payment received today.
 */

const DAY = 86_400_000;
const HOUR = 3_600_000;
const GST_RATE = 5;
const PAYMENT_WINDOW_DAYS = 15;

export const STANDARD_STAGES = [
  { order: 1, code: "MS-01", name: "Booking & Allotment", pct: 10 },
  { order: 2, code: "MS-02", name: "Excavation & Plinth Completion", pct: 15 },
  { order: 3, code: "MS-03", name: "2nd Floor Slab Casting", pct: 10 },
  { order: 4, code: "MS-04", name: "5th Floor Slab Casting", pct: 15 },
  { order: 5, code: "MS-05", name: "8th Floor Slab Casting", pct: 15 },
  { order: 6, code: "MS-06", name: "Brickwork & Internal Plastering", pct: 15 },
  { order: 7, code: "MS-07", name: "Flooring, MEP & Finishing", pct: 10 },
  { order: 8, code: "MS-08", name: "Final Possession & Handover", pct: 10 },
] as const;

function hashSeedPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function daysAgo(now: Date, days: number, hour: number, minute = 0): Date {
  const d = new Date(now.getTime() - days * DAY);
  d.setHours(hour, minute, 0, 0);
  return d;
}

function hoursAgo(now: Date, hours: number): Date {
  return new Date(now.getTime() - hours * HOUR);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY);
}

function ymd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

function bankPrefix(bank: string | null): string {
  const name = (bank ?? "").toLowerCase();
  if (name.includes("hdfc")) return "HDFCR";
  if (name.includes("sbi")) return "SBINR";
  if (name.includes("icici")) return "ICICR";
  if (name.includes("axis")) return "UTIBR";
  return "NEFTR";
}

function utr(bank: string | null, paidAt: Date, n: number): string {
  return `${bankPrefix(bank)}${ymd(paidAt)}${100000 + ((n * 48271) % 899999)}`;
}

/* ------------------------------- Projects -------------------------------- */

type ProjectKey = "a" | "b" | "c";

interface ProjectSpec {
  key: ProjectKey;
  id: string;
  code: string;
  name: string;
  tower: string;
  location: string;
  rera: string;
  floors: number;
  units: number;
  escrowName: string;
  escrowNo: string;
  ifsc: string;
  /** Days ago each completed stage was certified, in stage order. The next stage is in progress. */
  completed: number[];
  certifier: string;
}

const PROJECTS: ProjectSpec[] = [
  {
    key: "a",
    id: "prj_mha",
    code: "PRJ-MH-A",
    name: "Meridian Heights",
    tower: "Tower A",
    location: "Baner, Pune",
    rera: "P52100048291",
    floors: 12,
    units: 48,
    escrowName: "Meridian Buildcon - Heights Tower A RERA Escrow",
    escrowNo: "50200074819204",
    ifsc: "HDFC0000148",
    completed: [185, 120, 40],
    certifier: "Ar. Sameer Gokhale (Structural Consultant)",
  },
  {
    key: "b",
    id: "prj_veb",
    code: "PRJ-VE-B",
    name: "Veranda Enclave",
    tower: "Wing B",
    location: "Wakad, Pune",
    rera: "P52100051408",
    floors: 8,
    units: 32,
    escrowName: "Meridian Buildcon - Veranda Wing B RERA Escrow",
    escrowNo: "39481029485102",
    ifsc: "SBIN0013529",
    completed: [150, 12],
    certifier: "Er. Nitin Bhosale (Project Engineer)",
  },
  {
    key: "c",
    id: "prj_aur",
    code: "PRJ-AR-1",
    name: "Aurum Residences",
    tower: "Tower 1",
    location: "Kharadi, Pune",
    rera: "P52100039774",
    floors: 14,
    units: 56,
    escrowName: "Meridian Buildcon - Aurum Tower 1 RERA Escrow",
    escrowNo: "000405118726",
    ifsc: "ICIC0000004",
    completed: [430, 360, 300, 230, 160, 75],
    certifier: "Ar. Sameer Gokhale (Structural Consultant)",
  },
];

/* ------------------------------- Contracts ------------------------------- */

/** When a completed stage was paid: days after certification, "hours ago", or null if still unpaid. */
type PaySpec = number | { hoursAgo: number } | null;

interface ContractSpec {
  id: string;
  project: ProjectKey;
  contractNumber: string;
  unit: string;
  floor: number;
  area: number;
  buyer: string;
  co: string | null;
  email: string;
  whatsapp: string;
  bank: string;
  loanRef: string | null;
  bankEmail: string | null;
  value: number;
  sourceFile: string;
  pay: PaySpec[];
}

const CONTRACTS: ContractSpec[] = [
  // Meridian Heights, Tower A: 3 stages certified, 5th floor slab in progress
  {
    id: "ctr_a301",
    project: "a",
    contractNumber: "ALLOT-2026-A301",
    unit: "A-301",
    floor: 3,
    area: 1480,
    buyer: "Aarav Joshi",
    co: "Kavita Joshi",
    email: "aarav.joshi@example.in",
    whatsapp: "+919820114502",
    bank: "HDFC Home Loans",
    loanRef: "HDFC-HL-6620194",
    bankEmail: "disbursements.baner@hdfc-bank.example",
    value: 1_45_00_000,
    sourceFile: "Sale-Agreement-A301-Joshi.pdf",
    pay: [7, 9, 8],
  },
  {
    id: "ctr_a402",
    project: "a",
    contractNumber: "ALLOT-2026-A402",
    unit: "A-402",
    floor: 4,
    area: 1320,
    buyer: "Sneha Patwardhan",
    co: null,
    email: "sneha.patwardhan@example.in",
    whatsapp: "+919764192830",
    bank: "SBI Home Finance",
    loanRef: "SBI-HL-3109482",
    bankEmail: "racpc.pune@sbi-bank.example",
    value: 1_28_00_000,
    sourceFile: "Allotment-A402-Patwardhan.pdf",
    pay: [12, 14, null],
  },
  {
    id: "ctr_a601",
    project: "a",
    contractNumber: "ALLOT-2026-A601",
    unit: "A-601",
    floor: 6,
    area: 1760,
    buyer: "Vikrant Sharma",
    co: "Anjali Sharma",
    email: "vikrant.sharma@example.in",
    whatsapp: "+919890551234",
    bank: "ICICI Bank Home Loans",
    loanRef: "ICICI-HL-9941280",
    bankEmail: "hl.pune@icici-bank.example",
    value: 1_72_00_000,
    sourceFile: "Sale-Agreement-A601-Sharma.pdf",
    pay: [5, 6, 10],
  },
  {
    id: "ctr_a803",
    project: "a",
    contractNumber: "ALLOT-2026-A803",
    unit: "A-803",
    floor: 8,
    area: 1610,
    buyer: "Farhan Qureshi",
    co: "Sana Qureshi",
    email: "farhan.qureshi@example.in",
    whatsapp: "+919011246780",
    bank: "Axis Bank Home Loans",
    loanRef: "AXIS-HL-7730415",
    bankEmail: "loans.baner@axis-bank.example",
    value: 1_56_00_000,
    sourceFile: "Sale-Agreement-A803-Qureshi.pdf",
    pay: [9, 11, 13],
  },

  // Veranda Enclave, Wing B: plinth certified 12 days ago, payments arriving now
  {
    id: "ctr_b204",
    project: "b",
    contractNumber: "ALLOT-2026-B204",
    unit: "B-204",
    floor: 2,
    area: 1120,
    buyer: "Devika Rao",
    co: "Suresh Rao",
    email: "devika.rao@example.in",
    whatsapp: "+919922883410",
    bank: "Axis Bank Home Loans",
    loanRef: "AXIS-HL-5589012",
    bankEmail: "loans.wakad@axis-bank.example",
    value: 94_00_000,
    sourceFile: "Allotment-B204-Rao.pdf",
    pay: [10, null],
  },
  {
    id: "ctr_b401",
    project: "b",
    contractNumber: "ALLOT-2026-B401",
    unit: "B-401",
    floor: 4,
    area: 1290,
    buyer: "Prashant Iyer",
    co: null,
    email: "prashant.iyer@example.in",
    whatsapp: "+919823440912",
    bank: "Self-Funded",
    loanRef: null,
    bankEmail: null,
    value: 1_08_00_000,
    sourceFile: "Sale-Agreement-B401-Iyer.pdf",
    pay: [6, { hoursAgo: 3 }],
  },
  {
    id: "ctr_b102",
    project: "b",
    contractNumber: "ALLOT-2026-B102",
    unit: "B-102",
    floor: 1,
    area: 1045,
    buyer: "Nikhil Bhave",
    co: "Rutuja Bhave",
    email: "nikhil.bhave@example.in",
    whatsapp: "+919860317754",
    bank: "HDFC Home Loans",
    loanRef: "HDFC-HL-7102266",
    bankEmail: "disbursements.wakad@hdfc-bank.example",
    value: 88_00_000,
    sourceFile: "Allotment-B102-Bhave.pdf",
    pay: [8, 11],
  },

  // Aurum Residences, Tower 1: six stages certified, finishing in progress
  {
    id: "ctr_c1101",
    project: "c",
    contractNumber: "ALLOT-2025-T1-1101",
    unit: "T1-1101",
    floor: 11,
    area: 2140,
    buyer: "Ananya Reddy",
    co: "Kiran Reddy",
    email: "ananya.reddy@example.in",
    whatsapp: "+919845012276",
    bank: "SBI Home Finance",
    loanRef: "SBI-HL-2204871",
    bankEmail: "racpc.kharadi@sbi-bank.example",
    value: 2_10_00_000,
    sourceFile: "Sale-Agreement-T1-1101-Reddy.pdf",
    pay: [6, 7, 5, 8, 6, 9],
  },
  {
    id: "ctr_c0903",
    project: "c",
    contractNumber: "ALLOT-2025-T1-0903",
    unit: "T1-0903",
    floor: 9,
    area: 1985,
    buyer: "Rahul Mehta",
    co: null,
    email: "rahul.mehta@example.in",
    whatsapp: "+919819300417",
    bank: "ICICI Bank Home Loans",
    loanRef: "ICICI-HL-6617320",
    bankEmail: "hl.kharadi@icici-bank.example",
    value: 1_92_00_000,
    sourceFile: "Sale-Agreement-T1-0903-Mehta.pdf",
    pay: [10, 9, 12, 11, 10, 14],
  },
  {
    id: "ctr_c0702",
    project: "c",
    contractNumber: "ALLOT-2025-T1-0702",
    unit: "T1-0702",
    floor: 7,
    area: 1830,
    buyer: "Ishita Banerjee",
    co: "Arnab Banerjee",
    email: "ishita.banerjee@example.in",
    whatsapp: "+919830455190",
    bank: "HDFC Home Loans",
    loanRef: "HDFC-HL-5540938",
    bankEmail: "disbursements.kharadi@hdfc-bank.example",
    value: 1_78_00_000,
    sourceFile: "Sale-Agreement-T1-0702-Banerjee.pdf",
    pay: [8, 10, 9, 13, 12, null],
  },
];

/* ------------------------------- Inventory ------------------------------- */

interface InventorySpec {
  id: string;
  sku: string;
  project: ProjectKey;
  name: string;
  category: string;
  unit: string;
  qty: number;
  min: number;
  max: number;
  cost: number;
  supplier: string;
  zone: string;
  override: string | null;
  note: string | null;
  updatedHoursAgo: number;
}

const INVENTORY: InventorySpec[] = [
  {
    id: "inv_cem_opc53",
    sku: "MAT-CEM-OPC53",
    project: "a",
    name: "UltraTech OPC 53 Grade Cement",
    category: "Cement & Concrete",
    unit: "Bags",
    qty: 0,
    min: 250,
    max: 1200,
    cost: 415,
    supplier: "Sahyadri Building Supplies",
    zone: "Yard A · Covered Shed 1",
    override: "OUT_OF_STOCK",
    note: "Finished during 4th slab column concreting. Need 600 bags before the 5th slab pour.",
    updatedHoursAgo: 2,
  },
  {
    id: "inv_stl_16mm",
    sku: "MAT-STL-16MM",
    project: "a",
    name: "Tata Tiscon 16mm Fe-550D TMT Bars",
    category: "Steel & Rebar",
    unit: "Metric Tons",
    qty: 4.5,
    min: 8,
    max: 35,
    cost: 64500,
    supplier: "Deccan Steel Corp",
    zone: "Yard A · Open Rebar Rack",
    override: null,
    note: "Below buffer for 5th slab beam binding.",
    updatedHoursAgo: 20,
  },
  {
    id: "inv_snd_riv",
    sku: "MAT-SND-RIV",
    project: "a",
    name: "Washed River Sand (Plaster Grade)",
    category: "Aggregates & Sand",
    unit: "Brass",
    qty: 46,
    min: 10,
    max: 35,
    cost: 7800,
    supplier: "Konkan Aggregates",
    zone: "Yard A · Bay 3",
    override: "OVERFULL",
    note: "Spilling onto the crane access road. Hold deliveries for 10 days.",
    updatedHoursAgo: 5,
  },
  {
    id: "inv_aac_600",
    sku: "MAT-AAC-600",
    project: "a",
    name: "Siporex AAC Blocks (600 x 200 x 150)",
    category: "Masonry & Blocks",
    unit: "Pieces",
    qty: 2400,
    min: 800,
    max: 4000,
    cost: 68,
    supplier: "BG Shirke Masonry",
    zone: "Yard A · Pallet Zone B",
    override: null,
    note: null,
    updatedHoursAgo: 70,
  },
  {
    id: "inv_stl_10mm",
    sku: "MAT-STL-10MM",
    project: "b",
    name: "JSW Neosteel 10mm Stirrup Rebar",
    category: "Steel & Rebar",
    unit: "Metric Tons",
    qty: 14,
    min: 5,
    max: 25,
    cost: 62800,
    supplier: "Deccan Steel Corp",
    zone: "Wing B · Rebar Yard",
    override: null,
    note: null,
    updatedHoursAgo: 50,
  },
  {
    id: "inv_agg_20m",
    sku: "MAT-AGG-20M",
    project: "b",
    name: "Crushed Basalt Aggregate 20mm",
    category: "Aggregates & Sand",
    unit: "Brass",
    qty: 7,
    min: 12,
    max: 40,
    cost: 4600,
    supplier: "Konkan Aggregates",
    zone: "Wing B · Batching Bay",
    override: null,
    note: "Order 15 brass before the next RMC batch.",
    updatedHoursAgo: 28,
  },
  {
    id: "inv_pvc_110",
    sku: "MAT-PVC-110",
    project: "b",
    name: "Astral 110mm SWR Drainage Pipes",
    category: "Electrical & Plumbing",
    unit: "Pieces",
    qty: 185,
    min: 60,
    max: 300,
    cost: 490,
    supplier: "Metro Sanitary & Pipes",
    zone: "Wing B · Plumbing Rack",
    override: null,
    note: null,
    updatedHoursAgo: 96,
  },
  {
    id: "inv_wtp_drf",
    sku: "MAT-WTP-DRF",
    project: "b",
    name: "Dr. Fixit Pidiproof LW+ Waterproofing",
    category: "Cement & Concrete",
    unit: "Litres",
    qty: 35,
    min: 60,
    max: 250,
    cost: 185,
    supplier: "Sahyadri Building Supplies",
    zone: "Wing B · Chemical Shed",
    override: null,
    note: "Low before sunken-slab waterproofing.",
    updatedHoursAgo: 44,
  },
  {
    id: "inv_til_vit",
    sku: "MAT-TIL-VIT",
    project: "c",
    name: "Kajaria Vitrified Floor Tiles (2 x 2 Ivory)",
    category: "Finishing & Tiles",
    unit: "Boxes",
    qty: 540,
    min: 100,
    max: 400,
    cost: 1120,
    supplier: "Poona Ceramic House",
    zone: "Tower 1 · Basement Store",
    override: "OVERFULL",
    note: "Bulk shipment arrived early. Basement store is at 135%.",
    updatedHoursAgo: 26,
  },
  {
    id: "inv_wir_25m",
    sku: "MAT-WIR-25M",
    project: "c",
    name: "Polycab 2.5 sq.mm FR-LSH Copper Wire",
    category: "Electrical & Plumbing",
    unit: "Coils",
    qty: 0,
    min: 25,
    max: 120,
    cost: 2150,
    supplier: "Apex Electricals Pune",
    zone: "Tower 1 · Lock-up Store",
    override: "OUT_OF_STOCK",
    note: "Finished after conduit pulling on floors 9 to 12.",
    updatedHoursAgo: 8,
  },
  {
    id: "inv_pnt_emul",
    sku: "MAT-PNT-EMUL",
    project: "c",
    name: "Asian Paints Tractor Emulsion (White)",
    category: "Finishing & Tiles",
    unit: "Litres",
    qty: 620,
    min: 200,
    max: 900,
    cost: 240,
    supplier: "Shree Paints & Hardware",
    zone: "Tower 1 · Paint Store",
    override: null,
    note: null,
    updatedHoursAgo: 120,
  },
  {
    id: "inv_cpf_jaq",
    sku: "MAT-CPF-JAQ",
    project: "c",
    name: "Jaquar Continental CP Fittings Set",
    category: "Electrical & Plumbing",
    unit: "Pieces",
    qty: 96,
    min: 40,
    max: 160,
    cost: 6400,
    supplier: "Metro Sanitary & Pipes",
    zone: "Tower 1 · Lock-up Store",
    override: null,
    note: null,
    updatedHoursAgo: 150,
  },
];

/* --------------------------------- Build --------------------------------- */

export function buildInitialSeedState(now: Date = new Date()): DatabaseState {
  const company: CompanySettingRecord = {
    id: "default",
    companyName: "Meridian Buildcon Pvt. Ltd.",
    gstin: "27AABCM8492K1Z5",
    reraRegPrefix: "P521000",
    registeredAddress: "401, Meridian Chambers, Baner Road, Pune, Maharashtra 411045",
    supportEmail: "collections@meridianbuildcon.in",
    supportPhone: "+91 20 6724 8900",
    defaultPaymentDays: PAYMENT_WINDOW_DAYS,
    lateInterestRatePct: DEFAULT_LATE_INTEREST_RATE_PCT,
    autoReconcilePaymentEmails: true,
    ccLoanBankByDefault: true,
    updatedAt: daysAgo(now, 30, 10),
  };

  const customAdmin = process.env.SEED_ADMIN_PASSWORD?.trim();
  const customFinance = process.env.SEED_FINANCE_PASSWORD?.trim();
  const customInventory = process.env.SEED_INVENTORY_PASSWORD?.trim();
  const lockedStagingBootstrap = Boolean(customAdmin);

  const adminPassword = customAdmin || "admin123";
  const financePassword =
    customFinance || (lockedStagingBootstrap ? crypto.randomBytes(24).toString("base64url") : "finance123");
  const inventoryPassword =
    customInventory || (lockedStagingBootstrap ? crypto.randomBytes(24).toString("base64url") : "inventory123");

  const admin: UserRecord = {
    id: "usr_admin",
    name: "Vikram Deshpande",
    email: "owner@meridianbuildcon.in",
    passwordHash: hashSeedPassword(adminPassword),
    role: "ADMIN",
    phone: "+919822011001",
    active: true,
    createdAt: daysAgo(now, 440, 9),
    updatedAt: daysAgo(now, 30, 10),
  };
  const financeUser: UserRecord = {
    id: "usr_finance",
    name: "Priya Menon",
    email: "finance@meridianbuildcon.in",
    passwordHash: hashSeedPassword(financePassword),
    role: "FINANCE",
    phone: "+919822011002",
    active: !lockedStagingBootstrap || Boolean(customFinance),
    createdAt: daysAgo(now, 438, 9),
    updatedAt: daysAgo(now, 30, 10),
  };
  const inventoryUser: UserRecord = {
    id: "usr_inventory",
    name: "Rajesh Sawant",
    email: "inventory@meridianbuildcon.in",
    passwordHash: hashSeedPassword(inventoryPassword),
    role: "INVENTORY",
    phone: "+919822011003",
    active: !lockedStagingBootstrap || Boolean(customInventory),
    createdAt: daysAgo(now, 435, 9),
    updatedAt: daysAgo(now, 30, 10),
  };

  const projects: ProjectRecord[] = [];
  const milestones: MilestoneRecord[] = [];
  const specByKey = new Map<ProjectKey, ProjectSpec>();

  for (const spec of PROJECTS) {
    specByKey.set(spec.key, spec);
    const createdAt = daysAgo(now, spec.completed[0] + 30, 9);
    projects.push({
      id: spec.id,
      code: spec.code,
      name: spec.name,
      tower: spec.tower,
      location: spec.location,
      reraNumber: spec.rera,
      totalFloors: spec.floors,
      totalUnits: spec.units,
      gstRate: GST_RATE,
      escrowAccountName: spec.escrowName,
      escrowAccountNo: spec.escrowNo,
      escrowIfsc: spec.ifsc,
      status: "ACTIVE",
      createdAt,
      updatedAt: now,
    });

    for (const stage of STANDARD_STAGES) {
      const doneDaysAgo = spec.completed[stage.order - 1];
      const isDone = doneDaysAgo !== undefined;
      const isActive = !isDone && stage.order === spec.completed.length + 1;
      const completedAt = isDone ? daysAgo(now, doneDaysAgo, 16, 30) : null;
      milestones.push({
        id: `ms_${spec.key}_${stage.order}`,
        projectId: spec.id,
        orderIndex: stage.order,
        code: stage.code,
        name: stage.name,
        defaultPercent: stage.pct,
        status: isDone ? "COMPLETED" : isActive ? "IN_PROGRESS" : "PENDING",
        completedAt,
        certifiedBy: isDone ? spec.certifier : null,
        completionNotes: isDone ? "Site inspection cleared and certified per MahaRERA Form 1." : null,
        createdAt,
        updatedAt: completedAt ?? createdAt,
      });
    }
  }

  const contracts: ContractRecord[] = [];
  const paymentScheduleItems: PaymentScheduleItemRecord[] = [];

  interface PendingDemand {
    contract: ContractSpec;
    project: ProjectSpec;
    milestone: MilestoneRecord;
    scheduleItemId: string;
    baseAmount: number;
    gstAmount: number;
    totalAmount: number;
    dueDate: Date;
    paidAt: Date | null;
    paymentRef: string | null;
  }
  const pendingDemands: PendingDemand[] = [];

  CONTRACTS.forEach((spec, contractIndex) => {
    const project = specByKey.get(spec.project)!;
    const agreementDate = daysAgo(now, project.completed[0] + 5, 12);

    contracts.push({
      id: spec.id,
      contractNumber: spec.contractNumber,
      projectId: project.id,
      unitNumber: spec.unit,
      floorNumber: spec.floor,
      carpetAreaSqFt: spec.area,
      buyerName: spec.buyer,
      coApplicantName: spec.co,
      buyerEmail: spec.email,
      buyerWhatsApp: spec.whatsapp,
      loanBankName: spec.bank,
      loanAccountRef: spec.loanRef,
      bankOfficerEmail: spec.bankEmail,
      totalContractValue: spec.value,
      gstRate: GST_RATE,
      agreementDate,
      sourceFileName: spec.sourceFile,
      extractedRawText: null,
      extractionMethod: "LOCAL_PARSER",
      status: "ACTIVE",
      createdAt: agreementDate,
      updatedAt: agreementDate,
    });

    const projectMilestones = milestones.filter((m) => m.projectId === project.id);
    projectMilestones.forEach((ms, stageIndex) => {
      const baseAmount = Math.round((spec.value * ms.defaultPercent) / 100);
      const gstAmount = Math.round((baseAmount * GST_RATE) / 100);
      const totalAmount = baseAmount + gstAmount;
      const scheduleItemId = `psi_${spec.id}_${ms.orderIndex}`;

      let status = "UPCOMING";
      let dueDate: Date | null = null;
      let paidAt: Date | null = null;
      let paymentRef: string | null = null;

      if (ms.completedAt) {
        dueDate = addDays(ms.completedAt, PAYMENT_WINDOW_DAYS);
        const pay = spec.pay[stageIndex] ?? null;
        if (pay === null) {
          status = "DEMANDED";
        } else {
          if (typeof pay === "number") {
            const jitter = (2 + ((contractIndex + stageIndex) % 5)) * HOUR + ((contractIndex * 17 + stageIndex * 11) % 50) * 60_000;
            paidAt = new Date(ms.completedAt.getTime() + pay * DAY - jitter);
          } else {
            paidAt = hoursAgo(now, pay.hoursAgo);
          }
          if (paidAt.getTime() > now.getTime()) paidAt = hoursAgo(now, 2);
          status = "PAID";
          paymentRef = utr(spec.bank, paidAt, contractIndex * 31 + stageIndex * 7 + 3);
        }

        pendingDemands.push({
          contract: spec,
          project,
          milestone: ms,
          scheduleItemId,
          baseAmount,
          gstAmount,
          totalAmount,
          dueDate,
          paidAt,
          paymentRef,
        });
      }

      paymentScheduleItems.push({
        id: scheduleItemId,
        contractId: spec.id,
        milestoneId: ms.id,
        stageOrder: ms.orderIndex,
        stageName: ms.name,
        percentage: ms.defaultPercent,
        baseAmount,
        gstAmount,
        totalAmount,
        status,
        dueDate,
        paidAmount: status === "PAID" ? totalAmount : 0,
        paidAt,
        paymentRef,
      });
    });
  });

  // Number demand letters in the order they were actually issued.
  pendingDemands.sort(
    (x, y) =>
      x.milestone.completedAt!.getTime() - y.milestone.completedAt!.getTime() ||
      x.contract.unit.localeCompare(y.contract.unit)
  );

  const demandNotices: DemandNoticeRecord[] = [];
  const notificationLogs: NotificationLogRecord[] = [];

  pendingDemands.forEach((pd, index) => {
    const seq = index + 1;
    const sentAt = pd.milestone.completedAt!;
    const demandNumber = `DEM-${sentAt.getFullYear()}-${String(seq).padStart(4, "0")}`;
    const demandId = `dem_${String(seq).padStart(4, "0")}`;
    const isPaid = pd.paidAt !== null;

    const ctx: DemandMessageContext = {
      demandNumber,
      companyName: company.companyName,
      projectName: pd.project.name,
      tower: pd.project.tower,
      unitNumber: pd.contract.unit,
      buyerName: pd.contract.buyer,
      buyerEmail: pd.contract.email,
      buyerWhatsApp: pd.contract.whatsapp,
      bankOfficerEmail: pd.contract.bankEmail,
      ccLoanBank: Boolean(pd.contract.bankEmail),
      milestoneName: pd.milestone.name,
      milestoneCode: pd.milestone.code,
      stagePercentage: pd.milestone.defaultPercent,
      baseAmount: pd.baseAmount,
      gstAmount: pd.gstAmount,
      gstRate: GST_RATE,
      totalAmount: pd.totalAmount,
      dueDate: pd.dueDate,
      escrowAccountName: pd.project.escrowName,
      escrowAccountNo: pd.project.escrowNo,
      escrowIfsc: pd.project.ifsc,
    };

    const tdsApplicable = pd.contract.value >= TDS_THRESHOLD_INR;
    const tdsVerified =
      tdsApplicable && isPaid && pd.paidAt !== null && now.getTime() - pd.paidAt.getTime() > 5 * DAY;

    demandNotices.push({
      id: demandId,
      demandNumber,
      contractId: pd.contract.id,
      milestoneId: pd.milestone.id,
      scheduleItemId: pd.scheduleItemId,
      baseAmount: pd.baseAmount,
      gstAmount: pd.gstAmount,
      totalAmount: pd.totalAmount,
      dueDate: pd.dueDate,
      status: isPaid ? "PAID" : "SENT",
      emailStatus: "SANDBOX",
      whatsappStatus: "SANDBOX",
      bankCcStatus: pd.contract.bankEmail ? "SANDBOX" : "SKIPPED",
      sentAt,
      paidAmount: isPaid ? pd.totalAmount : 0,
      paidAt: pd.paidAt,
      paymentRef: pd.paymentRef,
      tdsStatus: !tdsApplicable ? "NOT_APPLICABLE" : tdsVerified ? "VERIFIED" : "PENDING",
      tdsChallanRef: tdsVerified ? `26QB-${sentAt.getFullYear()}-${String(410000 + seq * 137).slice(0, 6)}` : null,
      tdsVerifiedAt: tdsVerified && pd.paidAt ? addDays(pd.paidAt, 3) : null,
    });

    const email = sandboxEmailResult(renderDemandEmail(ctx), `sample-email-${seq}`);
    const wa = sandboxWhatsAppResult(renderDemandWhatsApp(ctx), pd.contract.whatsapp, `sample-wamid.${seq}`);
    for (const result of [email, wa]) {
      notificationLogs.push({
        id: `nlog_${result.channel === "EMAIL" ? "em" : "wa"}_${String(seq).padStart(4, "0")}`,
        demandNoticeId: demandId,
        channel: result.channel,
        mode: result.mode,
        recipient: result.recipient,
        subject: result.subject ?? null,
        bodyPreview: result.bodyPreview,
        payloadJson: result.payloadJson,
        status: result.status,
        providerRef: result.providerRef ?? null,
        errorMessage: null,
        createdAt: sentAt,
      });
    }
  });

  const inventoryItems: InventoryItemRecord[] = [];
  const inventoryLogs: InventoryLogRecord[] = [];

  for (const item of INVENTORY) {
    const project = specByKey.get(item.project)!;
    const status = computeInventoryStatus(item.qty, item.min, item.max, item.override);
    const updatedAt = hoursAgo(now, item.updatedHoursAgo);
    inventoryItems.push({
      id: item.id,
      sku: item.sku,
      projectId: project.id,
      name: item.name,
      category: item.category,
      unit: item.unit,
      currentQty: item.qty,
      minThreshold: item.min,
      maxCapacity: item.max,
      unitCostInr: item.cost,
      supplierName: item.supplier,
      storageZone: item.zone,
      status,
      manualOverrideStatus: item.override,
      managerNote: item.note,
      lastUpdatedById: inventoryUser.id,
      createdAt: daysAgo(now, 90, 9),
      updatedAt,
    });

    const deliveredQty = Math.round(item.max * 0.6 * 100) / 100;
    inventoryLogs.push({
      id: `ilog_${item.id}_in`,
      itemId: item.id,
      userId: inventoryUser.id,
      action: "STOCK_IN",
      quantityDelta: deliveredQty,
      previousQty: 0,
      newQty: deliveredQty,
      previousStatus: "OUT_OF_STOCK",
      newStatus: "OPTIMAL",
      note: `Delivery received from ${item.supplier}.`,
      createdAt: hoursAgo(now, item.updatedHoursAgo + 24 * 9),
    });
    inventoryLogs.push({
      id: `ilog_${item.id}_now`,
      itemId: item.id,
      userId: inventoryUser.id,
      action: item.override ? "STATUS_FLAG" : "AUDIT_ADJUST",
      quantityDelta: Math.round((item.qty - deliveredQty) * 100) / 100,
      previousQty: deliveredQty,
      newQty: item.qty,
      previousStatus: "OPTIMAL",
      newStatus: status,
      note: item.note ?? "Stock count verified on site.",
      createdAt: updatedAt,
    });
  }

  // Realistic site material usage entries with explicit reasons for the Usage Log.
  const seededUsage: Array<{
    id: string;
    itemId: string;
    usedQty: number;
    afterQty: number;
    note: string;
    hoursBack: number;
  }> = [
    {
      id: "ilog_use_01",
      itemId: "inv_stl_16mm",
      usedQty: 3.5,
      afterQty: 4.5,
      note: "5th floor slab beam reinforcement — Tower A (Contractor: Patil Infra)",
      hoursBack: 2.5,
    },
    {
      id: "ilog_use_02",
      itemId: "inv_cem_opc53",
      usedQty: 140,
      afterQty: 0,
      note: "Final columns & lift core pouring on 4th floor — Tower A",
      hoursBack: 5,
    },
    {
      id: "ilog_use_03",
      itemId: "inv_agg_20m",
      usedQty: 5,
      afterQty: 7,
      note: "Wing B plinth PCC concrete batching (Batching Plant)",
      hoursBack: 8,
    },
    {
      id: "ilog_use_04",
      itemId: "inv_wtp_drf",
      usedQty: 25,
      afterQty: 35,
      note: "Wing B podium bathroom waterproofing first coat",
      hoursBack: 14,
    },
    {
      id: "ilog_use_05",
      itemId: "inv_aac_600",
      usedQty: 450,
      afterQty: 2400,
      note: "4th floor internal partition walls — Flats A-401 & A-402",
      hoursBack: 22,
    },
  ];
  for (const u of seededUsage) {
    const it = inventoryItems.find((x) => x.id === u.itemId);
    if (!it) continue;
    inventoryLogs.push({
      id: u.id,
      itemId: u.itemId,
      userId: inventoryUser.id,
      action: "STOCK_OUT",
      quantityDelta: -u.usedQty,
      previousQty: Math.round((u.afterQty + u.usedQty) * 100) / 100,
      newQty: u.afterQty,
      previousStatus: "OPTIMAL",
      newStatus: it.status,
      note: u.note,
      createdAt: hoursAgo(now, u.hoursBack),
    });
  }

  const materialRequests: MaterialRequestRecord[] = [
    {
      id: "mreq_0001",
      requestNumber: `IND-${now.getFullYear()}-0001`,
      itemId: "inv_cem_opc53",
      projectId: "prj_mha",
      quantity: 600,
      neededBy: addDays(now, 2),
      note: "Needed before 5th floor slab column & beam concreting.",
      status: "PENDING",
      requestedById: inventoryUser.id,
      requestedByName: inventoryUser.name,
      reviewedById: null,
      reviewedByName: null,
      reviewedAt: null,
      reviewNote: null,
      deliveredAt: null,
      challanRef: null,
      createdAt: hoursAgo(now, 2),
      updatedAt: hoursAgo(now, 2),
    },
    {
      id: "mreq_0002",
      requestNumber: `IND-${now.getFullYear()}-0002`,
      itemId: "inv_stl_16mm",
      projectId: "prj_mha",
      quantity: 15,
      neededBy: addDays(now, 3),
      note: "5th floor slab beam binding reinforcement.",
      status: "APPROVED",
      requestedById: inventoryUser.id,
      requestedByName: inventoryUser.name,
      reviewedById: admin.id,
      reviewedByName: admin.name,
      reviewedAt: hoursAgo(now, 5),
      reviewNote: "Approved with Deccan Steel Corp at contracted rate.",
      deliveredAt: null,
      challanRef: null,
      createdAt: hoursAgo(now, 19),
      updatedAt: hoursAgo(now, 5),
    },
  ];

  const latestPaidDemand = [...demandNotices]
    .filter((d) => d.paidAt !== null)
    .sort((a, b) => b.paidAt!.getTime() - a.paidAt!.getTime())[0];
  const latestPaidContract = latestPaidDemand
    ? contracts.find((c) => c.id === latestPaidDemand.contractId)
    : null;
  const paymentEmails: PaymentEmailRecord[] =
    latestPaidDemand && latestPaidContract
      ? [
          {
            id: "pmail_seed_01",
            source: "WEBHOOK",
            fromAddress: "alerts@hdfcbank-bank.example",
            subject: `NEFT Credit Alert: Rs. ${new Intl.NumberFormat("en-IN").format(latestPaidDemand.totalAmount)} credited to RERA Escrow`,
            bodyText: `Your RERA Escrow account was credited with Rs. ${new Intl.NumberFormat("en-IN").format(latestPaidDemand.totalAmount)}.00 via NEFT. UTR: ${latestPaidDemand.paymentRef}. Remarks: ${latestPaidDemand.demandNumber} Unit ${latestPaidContract.unitNumber} (${latestPaidContract.buyerName}).`,
            receivedAt: latestPaidDemand.paidAt!,
            extractedAmount: latestPaidDemand.totalAmount,
            extractedUtr: latestPaidDemand.paymentRef,
            extractedDemandNumber: latestPaidDemand.demandNumber,
            extractedUnitNumber: latestPaidContract.unitNumber,
            extractedBuyerName: latestPaidContract.buyerName,
            extractedTdsRef: latestPaidDemand.tdsChallanRef ?? null,
            extractedBankName: "HDFC Bank",
            matchedDemandId: latestPaidDemand.id,
            matchedDemandNumber: latestPaidDemand.demandNumber,
            matchedBuyerName: latestPaidContract.buyerName,
            matchedUnitNumber: latestPaidContract.unitNumber,
            confidence: 100,
            matchReasons: [
              `Exact demand reference (${latestPaidDemand.demandNumber})`,
              `Unit ${latestPaidContract.unitNumber} matched`,
              "Amount matches full balance due",
              `UTR ${latestPaidDemand.paymentRef} extracted`,
            ],
            status: "AUTO_APPLIED",
            appliedAmount: latestPaidDemand.totalAmount,
            tdsDeducted: false,
            note: "Auto-marked Paid from bank credit alert.",
            createdAt: latestPaidDemand.paidAt!,
          },
        ]
      : [];

  const auditLogs: AuditLogRecord[] = [
    {
      id: "aud_08",
      userId: inventoryUser.id,
      userName: inventoryUser.name,
      userRole: inventoryUser.role,
      action: "INVENTORY_FLAG",
      entityType: "INVENTORY",
      entityId: "inv_cem_opc53",
      summary: "Marked UltraTech OPC 53 Grade Cement as Over at Meridian Heights Tower A.",
      metadataJson: null,
      createdAt: hoursAgo(now, 2),
    },
    {
      id: "aud_07",
      userId: financeUser.id,
      userName: financeUser.name,
      userRole: financeUser.role,
      action: "PAYMENT_RECORDED",
      entityType: "DEMAND",
      entityId: null,
      summary: "Recorded payment from Prashant Iyer (B-401) for Excavation & Plinth Completion.",
      metadataJson: null,
      createdAt: hoursAgo(now, 3),
    },
    {
      id: "aud_06",
      userId: financeUser.id,
      userName: financeUser.name,
      userRole: financeUser.role,
      action: "PAYMENT_RECORDED",
      entityType: "DEMAND",
      entityId: null,
      summary: "Recorded HDFC disbursement for Nikhil Bhave (B-102).",
      metadataJson: null,
      createdAt: hoursAgo(now, 27),
    },
    {
      id: "aud_05",
      userId: financeUser.id,
      userName: financeUser.name,
      userRole: financeUser.role,
      action: "MILESTONE_DEMAND_DISPATCH",
      entityType: "MILESTONE",
      entityId: "ms_b_2",
      summary: "Certified Excavation & Plinth Completion on Veranda Enclave Wing B and issued 3 demand letters.",
      metadataJson: null,
      createdAt: daysAgo(now, 12, 16, 32),
    },
    {
      id: "aud_04",
      userId: financeUser.id,
      userName: financeUser.name,
      userRole: financeUser.role,
      action: "ACCESS_DENIED",
      entityType: "RBAC_GUARD",
      entityId: null,
      summary: "Blocked a Finance account from opening Site Inventory.",
      metadataJson: null,
      createdAt: daysAgo(now, 14, 11, 5),
    },
    {
      id: "aud_03",
      userId: financeUser.id,
      userName: financeUser.name,
      userRole: financeUser.role,
      action: "MILESTONE_DEMAND_DISPATCH",
      entityType: "MILESTONE",
      entityId: "ms_a_3",
      summary: "Certified 2nd Floor Slab Casting on Meridian Heights Tower A and issued 4 demand letters.",
      metadataJson: null,
      createdAt: daysAgo(now, 40, 16, 34),
    },
    {
      id: "aud_02",
      userId: financeUser.id,
      userName: financeUser.name,
      userRole: financeUser.role,
      action: "MILESTONE_DEMAND_DISPATCH",
      entityType: "MILESTONE",
      entityId: "ms_c_6",
      summary: "Certified Brickwork & Internal Plastering on Aurum Residences Tower 1 and issued 3 demand letters.",
      metadataJson: null,
      createdAt: daysAgo(now, 75, 16, 36),
    },
    {
      id: "aud_01",
      userId: admin.id,
      userName: admin.name,
      userRole: admin.role,
      action: "WORKSPACE_CONFIGURED",
      entityType: "SETTINGS",
      entityId: "default",
      summary: "Set up separate Finance and Site Inventory access for the team.",
      metadataJson: null,
      createdAt: daysAgo(now, 90, 10, 0),
    },
  ];

  return {
    users: [admin, financeUser, inventoryUser],
    companySettings: [company],
    projects,
    milestones,
    contracts,
    paymentScheduleItems,
    demandNotices,
    notificationLogs,
    inventoryItems,
    inventoryLogs,
    materialRequests,
    paymentEmails,
    auditLogs,
  };
}
