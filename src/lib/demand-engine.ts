import { formatINR } from "./format";
import { getState, mutateState, newId } from "./prisma";
import { DEFAULT_LATE_INTEREST_RATE_PCT, TDS_THRESHOLD_INR } from "./compliance";
import { generateDemandLetterPdf, type DemandLetterPdfInput } from "./pdf-generator";
import {
  dispatchDemandEmail,
  dispatchDemandWhatsApp,
  hasLiveEmail,
  type DemandMessageContext,
  type DispatchResult,
} from "./notifications";
import type {
  CompanySettingRecord,
  ContractRecord,
  DatabaseState,
  MilestoneRecord,
  PaymentScheduleItemRecord,
  ProjectRecord,
} from "./records";
import type { IssuedDemandDTO } from "./types";

const DAY = 86_400_000;

export function companyProfile(state: DatabaseState): CompanySettingRecord {
  return (
    state.companySettings.find((c) => c.id === "default") ?? {
      id: "default",
      companyName: "Meridian Buildcon Pvt. Ltd.",
      gstin: "27AABCM8492K1Z5",
      reraRegPrefix: "P521000",
      registeredAddress: "401, Meridian Chambers, Baner Road, Pune, Maharashtra 411045",
      supportEmail: "collections@meridianbuildcon.in",
      supportPhone: "+91 20 6724 8900",
      defaultPaymentDays: 15,
      lateInterestRatePct: DEFAULT_LATE_INTEREST_RATE_PCT,
      autoReconcilePaymentEmails: true,
      ccLoanBankByDefault: true,
      updatedAt: new Date(),
    }
  );
}

function nextDemandSequence(state: DatabaseState): number {
  let max = 0;
  for (const d of state.demandNotices) {
    const match = d.demandNumber.match(/(\d+)$/);
    if (match) max = Math.max(max, parseInt(match[1], 10));
  }
  return max + 1;
}

interface DemandParts {
  demandNumber: string;
  company: CompanySettingRecord;
  project: ProjectRecord;
  contract: ContractRecord;
  milestone: MilestoneRecord;
  item: PaymentScheduleItemRecord;
  dueDate: Date;
}

export function buildMessageContext(
  parts: DemandParts,
  opts: { ccLoanBank: boolean; isReminder?: boolean }
): DemandMessageContext {
  const { company, project, contract, milestone, item } = parts;
  return {
    demandNumber: parts.demandNumber,
    companyName: company.companyName,
    projectName: project.name,
    tower: project.tower,
    unitNumber: contract.unitNumber,
    buyerName: contract.buyerName,
    buyerEmail: contract.buyerEmail,
    buyerWhatsApp: contract.buyerWhatsApp,
    bankOfficerEmail: contract.bankOfficerEmail,
    ccLoanBank: opts.ccLoanBank,
    milestoneName: milestone.name,
    milestoneCode: milestone.code,
    stagePercentage: item.percentage,
    baseAmount: item.baseAmount,
    gstAmount: item.gstAmount,
    gstRate: contract.gstRate,
    totalAmount: item.totalAmount,
    dueDate: parts.dueDate,
    escrowAccountName: project.escrowAccountName,
    escrowAccountNo: project.escrowAccountNo,
    escrowIfsc: project.escrowIfsc,
    isReminder: opts.isReminder,
  };
}

export function buildPdfInput(parts: DemandParts & { issueDate: Date }): DemandLetterPdfInput {
  const { company, project, contract, milestone, item } = parts;
  return {
    demandNumber: parts.demandNumber,
    issueDate: parts.issueDate,
    dueDate: parts.dueDate,
    companyName: company.companyName,
    companyGstin: company.gstin,
    companyAddress: company.registeredAddress,
    companySupportEmail: company.supportEmail,
    companySupportPhone: company.supportPhone,
    projectName: project.name,
    tower: project.tower,
    reraNumber: project.reraNumber,
    escrowAccountName: project.escrowAccountName,
    escrowAccountNo: project.escrowAccountNo,
    escrowIfsc: project.escrowIfsc,
    contractNumber: contract.contractNumber,
    unitNumber: contract.unitNumber,
    floorNumber: contract.floorNumber,
    carpetAreaSqFt: contract.carpetAreaSqFt,
    buyerName: contract.buyerName,
    coApplicantName: contract.coApplicantName,
    buyerEmail: contract.buyerEmail,
    buyerWhatsApp: contract.buyerWhatsApp,
    loanBankName: contract.loanBankName,
    loanAccountRef: contract.loanAccountRef,
    milestoneCode: milestone.code,
    milestoneName: milestone.name,
    milestoneCompletedAt: milestone.completedAt,
    certifiedBy: milestone.certifiedBy,
    totalContractValue: contract.totalContractValue,
    stagePercentage: item.percentage,
    baseAmount: item.baseAmount,
    gstRate: contract.gstRate,
    gstAmount: item.gstAmount,
    totalAmount: item.totalAmount,
  };
}

function channelStatus(result: DispatchResult | null): string {
  if (!result) return "SKIPPED";
  if (result.status === "FAILED") return "FAILED";
  return result.mode === "LIVE" ? "SENT" : "SANDBOX";
}

export interface IssueOptions {
  sendEmail: boolean;
  sendWhatsApp: boolean;
  ccLoanBank: boolean;
  dueInDays: number;
  now?: Date;
}

/**
 * Turns payment-schedule rows into demand letters.
 *
 * 1. Reserve: mark each row as demanded and create the letter record (one atomic write),
 *    so a row can never be billed twice and a number is never reused.
 * 2. Deliver: email and WhatsApp (live when keys exist, otherwise kept in the outbox).
 * 3. Record: store what happened on each channel.
 */
export async function issueDemands(
  scheduleItemIds: string[],
  opts: IssueOptions
): Promise<IssuedDemandDTO[]> {
  const now = opts.now ?? new Date();
  const dueDate = new Date(now.getTime() + opts.dueInDays * DAY);

  const reserved = mutateState((state) => {
    const company = companyProfile(state);
    let seq = nextDemandSequence(state);
    const out: Array<DemandParts & { demandId: string; willCc: boolean }> = [];

    for (const id of scheduleItemIds) {
      const item = state.paymentScheduleItems.find((s) => s.id === id);
      if (!item || item.status !== "UPCOMING" || !item.milestoneId) continue;
      const contract = state.contracts.find((c) => c.id === item.contractId);
      const milestone = state.milestones.find((m) => m.id === item.milestoneId);
      if (!contract || contract.status !== "ACTIVE" || !milestone) continue;
      const project = state.projects.find((p) => p.id === contract.projectId);
      if (!project) continue;

      const demandNumber = `DEM-${now.getFullYear()}-${String(seq++).padStart(4, "0")}`;
      const demandId = newId("dem");
      const willCc = opts.sendEmail && opts.ccLoanBank && Boolean(contract.bankOfficerEmail);

      item.status = "DEMANDED";
      item.dueDate = dueDate;

      state.demandNotices.push({
        id: demandId,
        demandNumber,
        contractId: contract.id,
        milestoneId: milestone.id,
        scheduleItemId: item.id,
        baseAmount: item.baseAmount,
        gstAmount: item.gstAmount,
        totalAmount: item.totalAmount,
        dueDate,
        status: "SENT",
        emailStatus: opts.sendEmail ? "QUEUED" : "SKIPPED",
        whatsappStatus: opts.sendWhatsApp ? "QUEUED" : "SKIPPED",
        bankCcStatus: willCc ? "QUEUED" : "SKIPPED",
        sentAt: now,
        paidAmount: 0,
        paidAt: null,
        paymentRef: null,
        tdsStatus: contract.totalContractValue >= TDS_THRESHOLD_INR ? "PENDING" : "NOT_APPLICABLE",
        tdsChallanRef: null,
        tdsVerifiedAt: null,
      });

      out.push({
        demandId,
        demandNumber,
        willCc,
        company: { ...company },
        project: { ...project },
        contract: { ...contract },
        milestone: { ...milestone },
        item: { ...item },
        dueDate,
      });
    }
    return out;
  });

  const delivered: Array<{
    parts: (typeof reserved)[number];
    email: DispatchResult | null;
    whatsapp: DispatchResult | null;
  }> = [];

  for (const parts of reserved) {
    const ctx = buildMessageContext(parts, { ccLoanBank: opts.ccLoanBank });
    let email: DispatchResult | null = null;
    let whatsapp: DispatchResult | null = null;

    if (opts.sendEmail) {
      // The PDF is only needed as an attachment when email is really being delivered.
      const pdfBytes = hasLiveEmail()
        ? await generateDemandLetterPdf(buildPdfInput({ ...parts, issueDate: now }))
        : undefined;
      email = await dispatchDemandEmail({ ...ctx, pdfBytes });
    }
    if (opts.sendWhatsApp) {
      whatsapp = await dispatchDemandWhatsApp(ctx);
    }
    delivered.push({ parts, email, whatsapp });
  }

  return mutateState((state) => {
    const issued: IssuedDemandDTO[] = [];
    for (const { parts, email, whatsapp } of delivered) {
      const demand = state.demandNotices.find((d) => d.id === parts.demandId);
      if (!demand) continue;

      demand.emailStatus = channelStatus(email);
      demand.whatsappStatus = channelStatus(whatsapp);
      demand.bankCcStatus = parts.willCc ? channelStatus(email) : "SKIPPED";

      appendNotificationLogs(state, demand.id, [email, whatsapp], now);

      issued.push({
        id: demand.id,
        demandNumber: demand.demandNumber,
        contractId: parts.contract.id,
        buyerName: parts.contract.buyerName,
        unitNumber: parts.contract.unitNumber,
        totalAmount: demand.totalAmount,
        emailStatus: demand.emailStatus,
        whatsappStatus: demand.whatsappStatus,
        bankCcStatus: demand.bankCcStatus,
      });
    }
    return issued;
  });
}

/** Everything needed to re-render or re-send an existing demand letter. */
export function loadDemandParts(demandId: string): (DemandParts & { issueDate: Date; demandId: string }) | null {
  const state = getState();
  const demand = state.demandNotices.find((d) => d.id === demandId);
  if (!demand) return null;
  const contract = state.contracts.find((c) => c.id === demand.contractId);
  const milestone = state.milestones.find((m) => m.id === demand.milestoneId);
  const item = state.paymentScheduleItems.find((s) => s.id === demand.scheduleItemId);
  const project = contract ? state.projects.find((p) => p.id === contract.projectId) : undefined;
  if (!contract || !milestone || !item || !project) return null;
  return {
    demandId: demand.id,
    demandNumber: demand.demandNumber,
    company: companyProfile(state),
    project,
    contract,
    milestone,
    item,
    dueDate: demand.dueDate,
    issueDate: demand.sentAt,
  };
}

/** Appends delivered or outbox notification logs onto a demand notice inside a state mutation. */
export function appendNotificationLogs(
  state: DatabaseState,
  demandNoticeId: string,
  results: Array<DispatchResult | null | undefined>,
  createdAt: Date = new Date()
): void {
  for (const result of results) {
    if (!result) continue;
    state.notificationLogs.push({
      id: newId("nlog"),
      demandNoticeId,
      channel: result.channel,
      mode: result.mode,
      recipient: result.recipient,
      subject: result.subject ?? null,
      bodyPreview: result.bodyPreview,
      payloadJson: result.payloadJson,
      status: result.status,
      providerRef: result.providerRef ?? null,
      errorMessage: result.errorMessage ?? null,
      createdAt,
    });
  }
}

export type ApplyPaymentOutcome =
  | {
      ok: true;
      demandId: string;
      demandNumber: string;
      buyerName: string;
      unitNumber: string;
      appliedAmount: number;
      newPaidAmount: number;
      fullyPaid: boolean;
    }
  | { ok: false; status: number; message: string };

/**
 * Single authoritative routine to apply a payment onto a demand notice and its
 * linked contract payment-schedule row, guarding against overpayment and duplicate UTRs.
 */
export function applyDemandPayment(
  state: DatabaseState,
  params: {
    demandId: string;
    amount?: number;
    paymentRef: string;
    tdsChallanRef?: string;
    now?: Date;
  }
): ApplyPaymentOutcome {
  const now = params.now ?? new Date();
  const demand = state.demandNotices.find((d) => d.id === params.demandId);
  if (!demand) return { ok: false, status: 404, message: "Demand letter not found." };

  const outstanding = Math.max(0, demand.totalAmount - demand.paidAmount);
  if (outstanding <= 0) {
    return { ok: false, status: 409, message: "This demand letter is already paid in full." };
  }

  const ref = params.paymentRef.trim();
  if (ref.length < 2) {
    return { ok: false, status: 400, message: "Enter a bank UTR or payment reference." };
  }

  const refUpper = ref.toUpperCase();
  const dupDemand = state.demandNotices.find(
    (d) => d.id !== demand.id && d.paymentRef?.toUpperCase() === refUpper
  );
  if (dupDemand) {
    return {
      ok: false,
      status: 409,
      message: `Reference ${ref} is already recorded on ${dupDemand.demandNumber}.`,
    };
  }

  const amount = params.amount !== undefined ? Math.round(params.amount) : outstanding;
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, status: 400, message: "Enter a positive payment amount." };
  }
  if (amount > outstanding + 1) {
    return {
      ok: false,
      status: 400,
      message: `Only ${formatINR(outstanding)} is outstanding on ${demand.demandNumber}.`,
    };
  }

  const newPaidAmount = Math.min(demand.totalAmount, demand.paidAmount + amount);
  const fullyPaid = newPaidAmount >= demand.totalAmount;
  const status = fullyPaid ? "PAID" : "PARTIAL";

  demand.paidAmount = newPaidAmount;
  demand.paidAt = now;
  demand.paymentRef = ref;
  demand.status = status;

  const challan = params.tdsChallanRef?.trim();
  if (challan && challan.length >= 3) {
    demand.tdsStatus = "VERIFIED";
    demand.tdsChallanRef = challan.toUpperCase();
    demand.tdsVerifiedAt = now;
  }

  const scheduleItem = state.paymentScheduleItems.find((s) => s.id === demand.scheduleItemId);
  if (scheduleItem) {
    scheduleItem.paidAmount = newPaidAmount;
    scheduleItem.paidAt = now;
    scheduleItem.paymentRef = ref;
    scheduleItem.status = status;
  }

  const contract = state.contracts.find((c) => c.id === demand.contractId);
  return {
    ok: true,
    demandId: demand.id,
    demandNumber: demand.demandNumber,
    buyerName: contract?.buyerName ?? "buyer",
    unitNumber: contract?.unitNumber ?? "",
    appliedAmount: amount,
    newPaidAmount,
    fullyPaid,
  };
}
