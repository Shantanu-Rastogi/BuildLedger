import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth";
import { getState } from "@/lib/prisma";
import { loadDemandParts } from "@/lib/demand-engine";
import { receiptNumberFor } from "@/lib/compliance";
import { pdfResponse } from "@/lib/http";
import { generatePaymentReceiptPdf } from "@/lib/pdf-generator";

export async function GET(_request: Request, context: { params: { id: string } }) {
  const { error } = await requireApiRole(["ADMIN", "FINANCE"], "Payment receipt PDF");
  if (error) return error;

  const parts = loadDemandParts(context.params.id);
  const demand = getState().demandNotices.find((d) => d.id === context.params.id);
  if (!parts || !demand) {
    return NextResponse.json({ error: "Demand letter not found." }, { status: 404 });
  }
  if (demand.paidAmount <= 0) {
    return NextResponse.json(
      { error: "No payment has been recorded against this demand letter yet." },
      { status: 400 }
    );
  }

  const receiptNumber = receiptNumberFor(demand.demandNumber);
  const bytes = await generatePaymentReceiptPdf({
    receiptNumber,
    demandNumber: demand.demandNumber,
    paidAt: demand.paidAt ?? demand.sentAt,
    companyName: parts.company.companyName,
    companyGstin: parts.company.gstin,
    companyAddress: parts.company.registeredAddress,
    companySupportEmail: parts.company.supportEmail,
    companySupportPhone: parts.company.supportPhone,
    projectName: parts.project.name,
    tower: parts.project.tower,
    reraNumber: parts.project.reraNumber,
    escrowAccountName: parts.project.escrowAccountName,
    escrowAccountNo: parts.project.escrowAccountNo,
    escrowIfsc: parts.project.escrowIfsc,
    contractNumber: parts.contract.contractNumber,
    unitNumber: parts.contract.unitNumber,
    floorNumber: parts.contract.floorNumber,
    buyerName: parts.contract.buyerName,
    coApplicantName: parts.contract.coApplicantName,
    buyerEmail: parts.contract.buyerEmail,
    loanBankName: parts.contract.loanBankName,
    milestoneCode: parts.milestone.code,
    milestoneName: parts.milestone.name,
    stagePercentage: parts.item.percentage,
    totalContractValue: parts.contract.totalContractValue,
    baseAmount: demand.baseAmount,
    gstRate: parts.contract.gstRate,
    gstAmount: demand.gstAmount,
    totalAmount: demand.totalAmount,
    paidAmount: demand.paidAmount,
    paymentRef: demand.paymentRef ?? "Recorded manually",
    tdsChallanRef: demand.tdsChallanRef ?? null,
  });

  return pdfResponse(bytes, `${receiptNumber}-${parts.contract.unitNumber}.pdf`);
}
