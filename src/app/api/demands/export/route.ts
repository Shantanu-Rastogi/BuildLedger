import { getState } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { buildDemandDTOs } from "@/lib/view-models";
import { buildCsv } from "@/lib/compliance";
import { csvResponse } from "@/lib/http";
import { DEMAND_STATUS_LABEL } from "@/lib/status";
import { formatDateIN } from "@/lib/format";

/** Tally / CA-ready collections register CSV. */
export async function GET() {
  const { error } = await requireApiRole(["ADMIN", "FINANCE"], "Export collections register");
  if (error) return error;

  const now = new Date();
  const demands = buildDemandDTOs(getState(), now);
  const headers = [
    "Demand Number",
    "Receipt Number",
    "Issued On",
    "Due Date",
    "Buyer Name",
    "Unit",
    "Project",
    "Tower",
    "Stage",
    "Stage %",
    "Base Amount (INR)",
    "GST Amount (INR)",
    "Total Demand (INR)",
    "1% TDS u/s 194-IA (INR)",
    "Net Escrow Payable (INR)",
    "Paid Amount (INR)",
    "Outstanding (INR)",
    "Status",
    "Days Overdue",
    "Est. Late Interest (INR)",
    "Bank Reference (UTR)",
    "Paid On",
    "Form 16B Status",
    "Form 16B / 26QB Ref",
    "Home Loan Bank",
  ];

  const rows = demands.map((d) => [
    d.demandNumber,
    d.paidAmount > 0 ? d.receiptNumber : "",
    formatDateIN(d.sentAt),
    formatDateIN(d.dueDate),
    d.buyerName,
    d.unitNumber,
    d.projectName,
    d.tower,
    d.milestoneName,
    d.stagePercent,
    d.baseAmount,
    d.gstAmount,
    d.totalAmount,
    d.tdsApplicable ? d.tdsAmount : 0,
    d.netPayableAfterTds,
    d.paidAmount,
    d.outstanding,
    DEMAND_STATUS_LABEL[d.status],
    d.daysOverdue,
    d.accruedInterest,
    d.paymentRef ?? "",
    d.paidAt ? formatDateIN(d.paidAt) : "",
    d.tdsStatus,
    d.tdsChallanRef ?? "",
    d.loanBankName ?? "Self-Funded",
  ]);

  const csv = buildCsv(headers, rows);
  const stamp = now.toISOString().slice(0, 10);
  return csvResponse(csv, `BuildLedger-Collections-${stamp}.csv`);
}
