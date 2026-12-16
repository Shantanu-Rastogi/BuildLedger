import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth";
import { getState } from "@/lib/prisma";
import { companyProfile } from "@/lib/demand-engine";
import { DEFAULT_LATE_INTEREST_RATE_PCT, computeOverdueInterest } from "@/lib/compliance";
import { deriveScheduleStatus } from "@/lib/status";
import { formatDateIN } from "@/lib/format";
import { pdfResponse } from "@/lib/http";
import { generateStatementOfAccountPdf } from "@/lib/pdf-generator";

export async function GET(_request: Request, context: { params: { id: string } }) {
  const { error } = await requireApiRole(["ADMIN", "FINANCE"], "Statement of Account PDF");
  if (error) return error;

  const state = getState();
  const contract = state.contracts.find((c) => c.id === context.params.id);
  if (!contract) {
    return NextResponse.json({ error: "Contract not found." }, { status: 404 });
  }
  const project = state.projects.find((p) => p.id === contract.projectId);
  if (!project) {
    return NextResponse.json({ error: "Project not found for this contract." }, { status: 404 });
  }

  const company = companyProfile(state);
  const interestRatePct = company.lateInterestRatePct ?? DEFAULT_LATE_INTEREST_RATE_PCT;
  const now = new Date();

  const items = state.paymentScheduleItems
    .filter((s) => s.contractId === contract.id)
    .sort((a, b) => a.stageOrder - b.stageOrder);

  let scheduledTotal = 0;
  let billedTotal = 0;
  let collectedTotal = 0;
  let outstandingTotal = 0;
  let overdueTotal = 0;
  let accruedInterestTotal = 0;

  const rows = items.map((item) => {
    const status = deriveScheduleStatus(item, now);
    const outstanding = Math.max(0, item.totalAmount - item.paidAmount);
    scheduledTotal += item.totalAmount;
    collectedTotal += item.paidAmount;
    if (status !== "UPCOMING") billedTotal += item.totalAmount;
    if (status === "DEMANDED" || status === "PARTIAL" || status === "OVERDUE") {
      outstandingTotal += outstanding;
    }
    if (status === "OVERDUE" && item.dueDate) {
      overdueTotal += outstanding;
      accruedInterestTotal += computeOverdueInterest(outstanding, item.dueDate, interestRatePct, now).accruedInterest;
    }

    const detail =
      status === "PAID"
        ? item.paymentRef ?? (item.paidAt ? formatDateIN(item.paidAt) : "Paid")
        : item.dueDate
        ? `Due ${formatDateIN(item.dueDate)}`
        : "Upcoming";

    return {
      stageOrder: item.stageOrder,
      stageName: item.stageName,
      percentage: item.percentage,
      totalAmount: item.totalAmount,
      paidAmount: item.paidAmount,
      status: status === "DEMANDED" ? "BILLED" : status,
      detail,
    };
  });

  const bytes = await generateStatementOfAccountPdf({
    asOfDate: now,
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
    agreementDate: contract.agreementDate,
    unitNumber: contract.unitNumber,
    floorNumber: contract.floorNumber,
    carpetAreaSqFt: contract.carpetAreaSqFt,
    buyerName: contract.buyerName,
    coApplicantName: contract.coApplicantName,
    buyerEmail: contract.buyerEmail,
    buyerWhatsApp: contract.buyerWhatsApp,
    loanBankName: contract.loanBankName,
    loanAccountRef: contract.loanAccountRef,
    totalContractValue: contract.totalContractValue,
    gstRate: contract.gstRate,
    scheduledTotal,
    billedTotal,
    collectedTotal,
    outstandingTotal,
    overdueTotal,
    accruedInterestTotal,
    interestRatePct,
    rows,
  });

  return pdfResponse(bytes, `SOA-${contract.unitNumber}-${contract.contractNumber}.pdf`);
}
