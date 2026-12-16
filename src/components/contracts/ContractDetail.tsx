import type { ReactNode } from "react";
import { AtSign, CalendarDays, Check, FileText, Landmark, Mail, MessageCircle, Users } from "lucide-react";
import { cn } from "@/lib/cn";
import { dueLabel, formatDateIN, formatINR, prettyPhone } from "@/lib/format";
import type { ContractDTO, ScheduleItemDTO } from "@/lib/types";
import { ScheduleStatusPill } from "@/components/ui/Pills";

export function ContractDetail({ contract }: { contract: ContractDTO }) {
  const facts: Array<{ icon: typeof Mail; label: string; value: ReactNode }> = [];
  if (contract.coApplicantName) {
    facts.push({ icon: Users, label: "Co-applicant", value: contract.coApplicantName });
  }
  facts.push(
    { icon: Mail, label: "Email", value: contract.buyerEmail },
    { icon: MessageCircle, label: "WhatsApp", value: <span className="num">{prettyPhone(contract.buyerWhatsApp)}</span> },
    {
      icon: Landmark,
      label: "Home loan",
      value: (
        <>
          {contract.loanBankName || "Self-funded"}
          {contract.loanAccountRef && <span className="ref ml-2 text-ink-400">{contract.loanAccountRef}</span>}
        </>
      ),
    }
  );
  if (contract.bankOfficerEmail) {
    facts.push({
      icon: AtSign,
      label: "Bank copied on",
      value: contract.bankOfficerEmail,
    });
  }
  facts.push(
    { icon: CalendarDays, label: "Agreement", value: formatDateIN(contract.agreementDate) },
    {
      icon: FileText,
      label: "Source",
      value: contract.sourceFileName ?? "Entered manually",
    }
  );

  return (
    <div className="stagger space-y-7 px-6 py-6">
      <div className="grid grid-cols-3 divide-x divide-ink-200/70 rounded-2xl border border-ink-200/80">
        <div className="p-4">
          <div className="text-xs text-ink-500">Agreement value</div>
          <div className="num mt-1 text-[17px] font-semibold text-ink-900">
            {formatINR(contract.totalContractValue, { compact: true })}
          </div>
          <div className="text-xs text-ink-400">+ {contract.gstRate}% GST</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-ink-500">Collected</div>
          <div className="num mt-1 text-[17px] font-semibold text-emerald-700">
            {formatINR(contract.collected, { compact: true })}
          </div>
          <div className="num text-xs text-ink-400">{contract.collectedPct}% of the plan</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-ink-500">Open</div>
          <div className={cn("num mt-1 text-[17px] font-semibold", contract.overdue > 0 ? "text-red-600" : "text-ink-900")}>
            {contract.outstanding > 0 ? formatINR(contract.outstanding, { compact: true }) : "Nothing due"}
          </div>
          <div className="text-xs text-ink-400">{contract.overdue > 0 ? "includes overdue" : "billed and unpaid"}</div>
        </div>
      </div>

      <dl className="space-y-3">
        {facts.map((fact) => {
          const Icon = fact.icon;
          return (
            <div key={fact.label} className="flex items-start gap-3 text-sm">
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" />
              <dt className="w-28 shrink-0 text-ink-500">{fact.label}</dt>
              <dd className="min-w-0 flex-1 break-words text-ink-900">{fact.value}</dd>
            </div>
          );
        })}
      </dl>

      <div>
        <h3 className="eyebrow mb-4">Payment plan</h3>
        <ol>
          {contract.schedule.map((item, index) => (
            <PlanStep key={item.id} item={item} last={index === contract.schedule.length - 1} />
          ))}
        </ol>
      </div>
    </div>
  );
}

function PlanStep({ item, last }: { item: ScheduleItemDTO; last: boolean }) {
  const paid = item.status === "PAID";
  const late = item.status === "OVERDUE";
  const billed = item.status === "DEMANDED" || item.status === "PARTIAL";

  let note: string;
  if (paid) {
    note = `Paid ${formatDateIN(item.paidAt)}${item.paymentRef ? ` · ${item.paymentRef}` : ""}`;
  } else if ((late || billed) && item.dueDate) {
    note = dueLabel(item.dueDate).text;
  } else {
    note = "Billed automatically when this stage is certified";
  }

  return (
    <li className="relative flex gap-4 pb-5 last:pb-0">
      {!last && (
        <span
          className={cn("absolute left-[9px] top-5 h-[calc(100%-12px)] w-px", paid ? "bg-emerald-300" : "bg-ink-200")}
          aria-hidden="true"
        />
      )}
      <span
        className={cn(
          "relative z-10 mt-0.5 grid h-[19px] w-[19px] shrink-0 place-items-center rounded-full border-2",
          paid && "border-emerald-600 bg-emerald-600 text-white",
          late && "border-red-500 bg-white",
          billed && "border-amber-500 bg-white",
          item.status === "UPCOMING" && "border-ink-200 bg-white"
        )}
      >
        {paid && <Check className="h-3 w-3" strokeWidth={3} />}
        {late && <span className="h-1.5 w-1.5 rounded-full bg-red-500" />}
        {billed && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <div className="min-w-0">
            <div className="text-sm font-medium text-ink-900">{item.stageName}</div>
            <div className={cn("mt-0.5 text-xs", late ? "font-medium text-red-600" : "text-ink-500")}>{note}</div>
          </div>
          <div className="shrink-0 text-right">
            <div className="num text-sm font-semibold text-ink-900">{formatINR(item.totalAmount)}</div>
            <div className="num text-xs text-ink-400">{item.percentage}% + GST</div>
          </div>
        </div>
        {item.status !== "UPCOMING" && <ScheduleStatusPill status={item.status} className="mt-2" />}
      </div>
    </li>
  );
}
