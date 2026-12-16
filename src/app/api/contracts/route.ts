import { NextResponse } from "next/server";
import { z } from "zod";
import { getState, mutateState, newId } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { normalizeIndianPhone } from "@/lib/format";
import { companyProfile, issueDemands } from "@/lib/demand-engine";
import { buildContractDTOs, buildProjectOptions } from "@/lib/view-models";
import { linkSchedule } from "@/lib/stage-linking";
import type { IssuedDemandDTO } from "@/lib/types";

const scheduleItemSchema = z.object({
  stageOrder: z.number().int().min(1).max(50),
  stageName: z.string().trim().min(2).max(160),
  percentage: z.number().positive().max(100),
  baseAmount: z.number().nonnegative(),
});

const createContractSchema = z.object({
  contractNumber: z.string().trim().min(2).max(80),
  projectId: z.string().min(1).max(80),
  unitNumber: z.string().trim().min(1).max(40),
  floorNumber: z.number().int().min(0).max(200),
  carpetAreaSqFt: z.number().int().positive().max(100_000),
  buyerName: z.string().trim().min(2).max(160),
  coApplicantName: z.string().max(160).optional().nullable(),
  buyerEmail: z.string().trim().email().max(160),
  buyerWhatsApp: z.string().trim().min(8).max(40),
  loanBankName: z.string().max(160).optional().nullable(),
  loanAccountRef: z.string().max(80).optional().nullable(),
  bankOfficerEmail: z.string().trim().email().max(160).optional().or(z.literal("")).nullable(),
  totalContractValue: z.number().positive(),
  gstRate: z.number().min(0).max(28).default(5),
  agreementDate: z.string().min(6).max(32),
  sourceFileName: z.string().max(260).optional().nullable(),
  extractedRawText: z.string().max(16_000).optional().nullable(),
  extractionMethod: z.enum(["LOCAL_PARSER", "GEMINI_AI", "MANUAL"]).default("LOCAL_PARSER"),
  schedule: z.array(scheduleItemSchema).min(1).max(30),
  /**
   * What to do with stages that are already built on this tower:
   * SETTLED  = buyer has already paid them (opening balance),
   * BILL_NOW = send catch-up demand letters immediately,
   * LATER    = leave them unbilled for finance to send from Milestones.
   */
  completedStageHandling: z.enum(["SETTLED", "BILL_NOW", "LATER"]).default("LATER"),
});

export async function GET() {
  const { error } = await requireApiRole(["ADMIN", "FINANCE"], "Buyer contracts");
  if (error) return error;

  const state = getState();
  return NextResponse.json({
    contracts: buildContractDTOs(state),
    projects: buildProjectOptions(state),
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiRole(["ADMIN", "FINANCE"], "Create buyer contract");
  if (error || !user) return error!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  const parsed = createContractSchema.safeParse(body);
  if (!parsed.success) {
    const fields = Object.keys(parsed.error.flatten().fieldErrors);
    return NextResponse.json(
      {
        error: `Please check: ${fields.length > 0 ? fields.join(", ") : "the contract details"}.`,
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }
  const data = parsed.data;

  const pctSum = data.schedule.reduce((sum, s) => sum + s.percentage, 0);
  if (Math.abs(pctSum - 100) > 0.5) {
    return NextResponse.json(
      { error: `The payment stages add up to ${pctSum.toFixed(1)}%. They must total 100% of the agreement value.` },
      { status: 400 }
    );
  }
  const baseSum = data.schedule.reduce((sum, s) => sum + s.baseAmount, 0);
  if (Math.abs(baseSum - data.totalContractValue) > Math.max(data.totalContractValue * 0.01, 10)) {
    return NextResponse.json(
      { error: "The stage amounts do not add up to the agreement value. Please review the schedule." },
      { status: 400 }
    );
  }

  const agreementDate = new Date(data.agreementDate);
  if (Number.isNaN(agreementDate.getTime())) {
    return NextResponse.json({ error: "The agreement date is not a valid date." }, { status: 400 });
  }

  const now = new Date();
  const contractNumber = data.contractNumber;
  const unitNumber = data.unitNumber.toUpperCase();

  const created = mutateState((state) => {
    const project = state.projects.find((p) => p.id === data.projectId);
    if (!project) return { failure: { status: 404, message: "The selected tower was not found." } } as const;

    if (state.contracts.some((c) => c.contractNumber.toLowerCase() === contractNumber.toLowerCase())) {
      return {
        failure: { status: 409, message: `Contract ${contractNumber} is already on file.` },
      } as const;
    }
    if (
      state.contracts.some(
        (c) => c.projectId === project.id && c.status === "ACTIVE" && c.unitNumber.toUpperCase() === unitNumber
      )
    ) {
      return {
        failure: {
          status: 409,
          message: `Unit ${unitNumber} already has an active contract in ${project.name} ${project.tower}.`,
        },
      } as const;
    }

    const contractId = newId("ctr");
    state.contracts.push({
      id: contractId,
      contractNumber,
      projectId: project.id,
      unitNumber,
      floorNumber: data.floorNumber,
      carpetAreaSqFt: data.carpetAreaSqFt,
      buyerName: data.buyerName,
      coApplicantName: data.coApplicantName?.trim() || null,
      buyerEmail: data.buyerEmail.toLowerCase(),
      buyerWhatsApp: normalizeIndianPhone(data.buyerWhatsApp),
      loanBankName: data.loanBankName?.trim() || "Self-Funded",
      loanAccountRef: data.loanAccountRef?.trim() || null,
      bankOfficerEmail: data.bankOfficerEmail?.trim() || null,
      totalContractValue: data.totalContractValue,
      gstRate: data.gstRate,
      agreementDate,
      sourceFileName: data.sourceFileName || null,
      extractedRawText: data.extractedRawText || null,
      extractionMethod: data.extractionMethod,
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    });

    const projectMilestones = state.milestones
      .filter((m) => m.projectId === project.id)
      .sort((a, b) => a.orderIndex - b.orderIndex);
    const builtStageItemIds: string[] = [];
    let settledCount = 0;
    let settledAmount = 0;

    const ordered = [...data.schedule].sort((a, b) => a.stageOrder - b.stageOrder);
    const linked = linkSchedule(ordered, projectMilestones);
    ordered.forEach((row, index) => {
      const milestone = linked[index];

      // GST and total are always recomputed here so the ledger cannot drift from the base amount.
      const baseAmount = Math.round(row.baseAmount);
      const gstAmount = Math.round((baseAmount * data.gstRate) / 100);
      const totalAmount = baseAmount + gstAmount;
      const alreadyBuilt = milestone?.status === "COMPLETED";
      const settle = alreadyBuilt && data.completedStageHandling === "SETTLED";
      const itemId = newId("psi");

      state.paymentScheduleItems.push({
        id: itemId,
        contractId,
        milestoneId: milestone?.id ?? null,
        stageOrder: index + 1,
        stageName: row.stageName,
        percentage: row.percentage,
        baseAmount,
        gstAmount,
        totalAmount,
        status: settle ? "PAID" : "UPCOMING",
        dueDate: null,
        paidAmount: settle ? totalAmount : 0,
        paidAt: settle ? (agreementDate.getTime() > now.getTime() ? now : agreementDate) : null,
        paymentRef: settle ? "Opening balance" : null,
      });

      if (alreadyBuilt) builtStageItemIds.push(itemId);
      if (settle) {
        settledCount += 1;
        settledAmount += totalAmount;
      }
    });

    return {
      contractId,
      projectLabel: `${project.name} ${project.tower}`,
      builtStageItemIds,
      settledCount,
      settledAmount,
      stageCount: ordered.length,
      company: companyProfile(state),
    } as const;
  });

  if ("failure" in created && created.failure) {
    return NextResponse.json({ error: created.failure.message }, { status: created.failure.status });
  }

  let issued: IssuedDemandDTO[] = [];
  if (data.completedStageHandling === "BILL_NOW" && created.builtStageItemIds.length > 0) {
    issued = await issueDemands([...created.builtStageItemIds], {
      sendEmail: true,
      sendWhatsApp: true,
      ccLoanBank: created.company.ccLoanBankByDefault,
      dueInDays: created.company.defaultPaymentDays,
      now,
    });
  }

  const catchUp =
    issued.length > 0
      ? ` Issued ${issued.length} catch-up demand letter${issued.length === 1 ? "" : "s"}.`
      : created.settledCount > 0
      ? ` Recorded ${created.settledCount} earlier stage${created.settledCount === 1 ? "" : "s"} as already paid.`
      : "";

  await recordAuditLog({
    user,
    action: "CONTRACT_CREATED",
    entityType: "CONTRACT",
    entityId: created.contractId,
    summary: `Added contract ${contractNumber} for ${data.buyerName} (${created.projectLabel}, ${unitNumber}) with ${created.stageCount} payment stages.${catchUp}`,
  });

  const contract = buildContractDTOs(getState()).find((c) => c.id === created.contractId) ?? null;

  return NextResponse.json(
    {
      contract,
      settledCount: created.settledCount,
      settledAmount: created.settledAmount,
      issued,
    },
    { status: 201 }
  );
}
