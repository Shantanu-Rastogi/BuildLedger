import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import {
  DEMAND_STATUS_LABEL,
  DEMAND_STATUS_TONE,
  EMAIL_STATUS_LABEL,
  EMAIL_STATUS_TONE,
  REQUEST_STATUS_LABEL,
  REQUEST_STATUS_TONE,
  SCHEDULE_STATUS_LABEL,
  SCHEDULE_STATUS_TONE,
  STOCK_STATUS_LABEL,
  STOCK_STATUS_TONE,
  type Tone,
} from "@/lib/status";
import type {
  DemandStatus,
  MaterialRequestStatus,
  PaymentEmailStatus,
  ScheduleStatus,
  StockStatus,
} from "@/lib/types";

const PILL_CLASS: Record<Tone, string> = {
  green: "pill-green",
  amber: "pill-amber",
  red: "pill-red",
  blue: "pill-blue",
  neutral: "pill-neutral",
  brand: "pill-brand",
};

const DOT_CLASS: Record<Tone, string> = {
  green: "bg-emerald-500",
  amber: "bg-amber-500",
  red: "bg-red-500",
  blue: "bg-blue-500",
  neutral: "bg-ink-400",
  brand: "bg-brand-500",
};

export function Pill({
  tone = "neutral",
  dot = true,
  className,
  children,
}: {
  tone?: Tone;
  dot?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={cn("pill", PILL_CLASS[tone], className)}>
      {dot && <span className={cn("dot", DOT_CLASS[tone])} />}
      {children}
    </span>
  );
}

export function DemandStatusPill({ status, className }: { status: DemandStatus; className?: string }) {
  return (
    <Pill tone={DEMAND_STATUS_TONE[status]} className={className}>
      {DEMAND_STATUS_LABEL[status]}
    </Pill>
  );
}

export function ScheduleStatusPill({ status, className }: { status: ScheduleStatus; className?: string }) {
  return (
    <Pill tone={SCHEDULE_STATUS_TONE[status]} className={className}>
      {SCHEDULE_STATUS_LABEL[status]}
    </Pill>
  );
}

export function StockStatusPill({ status, className }: { status: StockStatus; className?: string }) {
  return (
    <Pill tone={STOCK_STATUS_TONE[status]} className={className}>
      {STOCK_STATUS_LABEL[status]}
    </Pill>
  );
}

export function PaymentEmailStatusPill({
  status,
  className,
}: {
  status: PaymentEmailStatus;
  className?: string;
}) {
  return (
    <Pill tone={EMAIL_STATUS_TONE[status]} className={className}>
      {EMAIL_STATUS_LABEL[status]}
    </Pill>
  );
}

export function MaterialRequestStatusPill({
  status,
  className,
}: {
  status: MaterialRequestStatus;
  className?: string;
}) {
  return (
    <Pill tone={REQUEST_STATUS_TONE[status]} dot={false} className={className}>
      {REQUEST_STATUS_LABEL[status]}
    </Pill>
  );
}
