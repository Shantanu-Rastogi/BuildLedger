import type {
  DemandStatus,
  MaterialRequestStatus,
  PaymentEmailStatus,
  ScheduleStatus,
  StockStatus,
} from "./types";

/**
 * "Overdue" is never stored. It is derived from the due date every time we read,
 * so a demand sent today automatically becomes overdue the day after it falls due.
 */

function endOfDay(date: Date): number {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

export function deriveScheduleStatus(
  item: { status: string; dueDate: Date | null; paidAmount: number; totalAmount: number },
  now: Date = new Date()
): ScheduleStatus {
  if (item.status === "UPCOMING") return "UPCOMING";
  if (item.status === "PAID" || (item.totalAmount > 0 && item.paidAmount >= item.totalAmount)) {
    return "PAID";
  }
  if (item.dueDate && now.getTime() > endOfDay(item.dueDate)) return "OVERDUE";
  return item.paidAmount > 0 ? "PARTIAL" : "DEMANDED";
}

export function deriveDemandStatus(
  demand: { status: string; dueDate: Date; paidAmount: number; totalAmount: number },
  now: Date = new Date()
): DemandStatus {
  if (demand.status === "PAID" || (demand.totalAmount > 0 && demand.paidAmount >= demand.totalAmount)) {
    return "PAID";
  }
  if (now.getTime() > endOfDay(demand.dueDate)) return "OVERDUE";
  return demand.paidAmount > 0 ? "PARTIAL" : "AWAITING";
}

export type Tone = "green" | "amber" | "red" | "blue" | "neutral" | "brand";

export const DEMAND_STATUS_LABEL: Record<DemandStatus, string> = {
  AWAITING: "Awaiting payment",
  OVERDUE: "Overdue",
  PARTIAL: "Part paid",
  PAID: "Paid",
};

export const DEMAND_STATUS_TONE: Record<DemandStatus, Tone> = {
  AWAITING: "amber",
  OVERDUE: "red",
  PARTIAL: "amber",
  PAID: "green",
};

export const SCHEDULE_STATUS_LABEL: Record<ScheduleStatus, string> = {
  UPCOMING: "Upcoming",
  DEMANDED: "Awaiting payment",
  OVERDUE: "Overdue",
  PARTIAL: "Part paid",
  PAID: "Paid",
};

export const SCHEDULE_STATUS_TONE: Record<ScheduleStatus, Tone> = {
  UPCOMING: "neutral",
  DEMANDED: "amber",
  OVERDUE: "red",
  PARTIAL: "amber",
  PAID: "green",
};

export const STOCK_STATUS_LABEL: Record<StockStatus, string> = {
  OUT_OF_STOCK: "Over",
  LOW_STOCK: "Low",
  OPTIMAL: "OK",
  OVERFULL: "Overfull",
};

export const STOCK_STATUS_TONE: Record<StockStatus, Tone> = {
  OUT_OF_STOCK: "red",
  LOW_STOCK: "amber",
  OPTIMAL: "green",
  OVERFULL: "blue",
};

export const EMAIL_STATUS_LABEL: Record<PaymentEmailStatus, string> = {
  AUTO_APPLIED: "Auto-marked paid",
  CONFIRMED: "Confirmed",
  NEEDS_REVIEW: "Needs review",
  DUPLICATE: "Duplicate UTR",
  IGNORED: "Ignored",
};

export const EMAIL_STATUS_TONE: Record<PaymentEmailStatus, Tone> = {
  AUTO_APPLIED: "green",
  CONFIRMED: "green",
  NEEDS_REVIEW: "amber",
  DUPLICATE: "neutral",
  IGNORED: "neutral",
};

export const REQUEST_STATUS_LABEL: Record<MaterialRequestStatus, string> = {
  PENDING: "Waiting for owner",
  APPROVED: "Approved — ready to order",
  DELIVERED: "Delivered",
  DECLINED: "Declined",
};

export const REQUEST_STATUS_TONE: Record<MaterialRequestStatus, Tone> = {
  PENDING: "amber",
  APPROVED: "brand",
  DELIVERED: "green",
  DECLINED: "neutral",
};
