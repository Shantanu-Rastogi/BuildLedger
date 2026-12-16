"use client";

import { useEffect, useState } from "react";
import { BellRing, Check, FileCheck2, FileDown, IndianRupee, Loader2, Mail, MessageCircle, Receipt } from "lucide-react";
import { cn } from "@/lib/cn";
import { dueLabel, formatDateIN, formatDateTimeIN, formatINR, formatTimeIN, prettyPhone, relativeDay } from "@/lib/format";
import type { DemandDTO, NotificationDTO } from "@/lib/types";
import { EmailPreview, WhatsAppPhone, parseEmailPayload } from "@/components/ui/Messages";
import { Pill } from "@/components/ui/Pills";
import { Segmented } from "@/components/ui/Segmented";

export type DemandDetailTab = "whatsapp" | "email" | "history";

export function DemandDetail({
  demand,
  companyName,
  sandbox,
  tab,
  onTab,
  busy,
  onPay,
  onRemind,
  onVerifyTds,
}: {
  demand: DemandDTO;
  companyName: string;
  sandbox: boolean;
  tab: DemandDetailTab;
  onTab: (tab: DemandDetailTab) => void;
  busy: string | null;
  onPay: () => void;
  onRemind: () => void;
  onVerifyTds: (challanRef: string) => Promise<boolean>;
}) {
  const [tdsFormOpen, setTdsFormOpen] = useState(false);
  const [challanRef, setChallanRef] = useState("");
  const paid = demand.status === "PAID";
  const due = dueLabel(demand.dueDate);
  const whatsapp = demand.notifications.find((n) => n.channel === "WHATSAPP") ?? null;
  const emailLog = demand.notifications.find((n) => n.channel === "EMAIL") ?? null;
  const email = emailLog ? parseEmailPayload(emailLog.payloadJson) : null;
  const pdfHref = `/api/demands/${encodeURIComponent(demand.id)}/pdf`;
  const receiptHref = `/api/demands/${encodeURIComponent(demand.id)}/receipt`;

  useEffect(() => {
    setTdsFormOpen(false);
    setChallanRef("");
  }, [demand.id]);

  return (
    <div className="space-y-6 px-6 py-6">
      {/* Money */}
      <div className="rounded-2xl border border-ink-200/80 p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs text-ink-500">{paid ? "Paid in full" : "Amount due"}</div>
            <div
              className={cn(
                "num mt-1 text-[34px] font-semibold leading-none tracking-tight",
                paid ? "text-emerald-700" : "text-ink-900"
              )}
            >
              {formatINR(paid ? demand.totalAmount : demand.outstanding)}
            </div>
          </div>
          <div className="text-right text-[13px]">
            {paid ? (
              <>
                <div className="text-ink-700">Received {formatDateIN(demand.paidAt)}</div>
                <div className="ref text-xs text-ink-400">{demand.paymentRef}</div>
              </>
            ) : (
              <>
                <div
                  className={cn(
                    due.tone === "late" && "font-medium text-red-600",
                    due.tone === "soon" && "text-amber-700",
                    due.tone === "ok" && "text-ink-700"
                  )}
                >
                  {due.text}
                </div>
                <div className="num text-xs text-ink-400">by {formatDateIN(demand.dueDate)}</div>
              </>
            )}
          </div>
        </div>
        <dl className="num mt-4 grid grid-cols-3 gap-4 border-t border-ink-200/70 pt-4 text-[13px]">
          <div>
            <dt className="text-xs text-ink-500">Instalment ({demand.stagePercent}%)</dt>
            <dd className="mt-0.5 text-ink-900">{formatINR(demand.baseAmount)}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-500">GST</dt>
            <dd className="mt-0.5 text-ink-900">{formatINR(demand.gstAmount)}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-500">{demand.paidAmount > 0 && !paid ? "Received so far" : "Letter total"}</dt>
            <dd className="mt-0.5 text-ink-900">
              {formatINR(demand.paidAmount > 0 && !paid ? demand.paidAmount : demand.totalAmount)}
            </dd>
          </div>
        </dl>

        {demand.status === "OVERDUE" && demand.accruedInterest > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-red-50/70 px-3.5 py-2.5 text-xs text-red-700">
            <span>
              {demand.daysOverdue} day{demand.daysOverdue === 1 ? "" : "s"} overdue · RERA delayed interest ({demand.interestRatePct}% p.a.)
            </span>
            <span className="num font-semibold">+{formatINR(demand.accruedInterest)}</span>
          </div>
        )}

        {demand.tdsApplicable && (
          <div className="mt-4 rounded-xl border border-ink-200/70 bg-ink-25/60 px-3.5 py-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-ink-600">
                <span className="font-medium text-ink-900">Sec 194-IA (1% TDS):</span>{" "}
                <span className="num font-medium text-ink-900">{formatINR(demand.tdsAmount)}</span> via Form 26QB · Net to
                escrow <span className="num font-medium text-ink-900">{formatINR(demand.netPayableAfterTds)}</span>
              </div>
              {demand.tdsStatus === "VERIFIED" ? (
                <Pill tone="green" dot={false} className="!h-6 !px-2.5 !text-[11px]">
                  <FileCheck2 className="h-3 w-3" />
                  Form 16B · {demand.tdsChallanRef}
                </Pill>
              ) : (
                !tdsFormOpen && (
                  <button
                    type="button"
                    className="cursor-pointer font-medium text-ink-700 underline underline-offset-2 hover:text-ink-900"
                    onClick={() => setTdsFormOpen(true)}
                  >
                    Record Form 16B
                  </button>
                )
              )}
            </div>
            {tdsFormOpen && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <input
                  className="input ref h-8 flex-1 text-xs"
                  value={challanRef}
                  onChange={(e) => setChallanRef(e.target.value)}
                  placeholder="Form 26QB / 16B acknowledgement no."
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy !== null || challanRef.trim().length < 3}
                  onClick={async () => {
                    const ok = await onVerifyTds(challanRef);
                    if (ok) {
                      setTdsFormOpen(false);
                      setChallanRef("");
                    }
                  }}
                >
                  {busy === `tds:${demand.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  Verify
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTdsFormOpen(false)}>
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-2.5">
          {!paid && (
            <button type="button" className="btn btn-primary" onClick={onPay}>
              <IndianRupee className="h-4 w-4" />
              Record payment
            </button>
          )}
          {!paid && (
            <button type="button" className="btn btn-secondary" disabled={busy !== null} onClick={onRemind}>
              {busy === `remind:${demand.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}
              Send a reminder
            </button>
          )}
          {demand.paidAmount > 0 && (
            <a href={receiptHref} target="_blank" rel="noreferrer" className="btn btn-secondary">
              <Receipt className="h-4 w-4 text-emerald-700" />
              Payment receipt (PDF)
            </a>
          )}
          <a href={pdfHref} target="_blank" rel="noreferrer" className="btn btn-secondary">
            <FileDown className="h-4 w-4" />
            Demand letter (PDF)
          </a>
        </div>
      </div>

      {/* What the buyer received */}
      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="eyebrow">What the buyer gets</h3>
          <Segmented<DemandDetailTab>
            size="sm"
            ariaLabel="Message channel"
            value={tab}
            onChange={onTab}
            options={[
              { value: "whatsapp", label: "WhatsApp" },
              { value: "email", label: "Email" },
              { value: "history", label: "History", count: demand.notifications.length },
            ]}
          />
        </div>

        {tab === "whatsapp" &&
          (whatsapp ? (
            <div key="wa" className="animate-fade">
              <div className="flex justify-center rounded-2xl bg-ink-50 py-7">
                <WhatsAppPhone
                  businessName={companyName}
                  body={whatsapp.bodyPreview}
                  time={formatTimeIN(whatsapp.createdAt)}
                  day={chatDay(whatsapp.createdAt)}
                  delivered={whatsapp.mode === "LIVE" && whatsapp.status === "DELIVERED"}
                />
              </div>
              <DeliveryNote log={whatsapp} sandbox={sandbox} to={prettyPhone(demand.buyerWhatsApp)} />
            </div>
          ) : (
            <NoMessage channel="WhatsApp" />
          ))}

        {tab === "email" &&
          (email && emailLog ? (
            <div key="email" className="animate-fade">
              <EmailPreview
                from={email.from}
                to={email.to}
                cc={email.cc}
                subject={email.subject}
                html={email.html}
                attachmentName={email.attachmentName}
                attachmentHref={pdfHref}
                height={560}
                fitContent
              />
              <DeliveryNote log={emailLog} sandbox={sandbox} to={demand.buyerEmail} />
            </div>
          ) : (
            <NoMessage channel="email" />
          ))}

        {tab === "history" && (
          <ol key="history" className="animate-fade overflow-hidden rounded-2xl border border-ink-200/80">
            {demand.notifications.length === 0 && (
              <li className="px-4 py-6 text-center text-sm text-ink-500">No messages have been prepared for this letter.</li>
            )}
            {demand.notifications.map((log) => (
              <li key={log.id} className="border-t border-ink-200/60 px-4 py-3.5 first:border-t-0">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-ink-50 text-ink-600">
                      {log.channel === "EMAIL" ? <Mail className="h-4 w-4" /> : <MessageCircle className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-ink-900">
                        {log.channel === "EMAIL" ? "Email" : "WhatsApp"}
                        {log.subject?.startsWith("Reminder") ? " reminder" : ""}
                      </div>
                      <div className="truncate text-xs text-ink-500">{log.recipient}</div>
                      <div className="mt-0.5 text-xs text-ink-400">{formatDateTimeIN(log.createdAt)}</div>
                    </div>
                  </div>
                  <Pill
                    tone={log.status === "FAILED" ? "red" : log.mode === "LIVE" ? "green" : "neutral"}
                    className="shrink-0"
                  >
                    {log.status === "FAILED" ? "Failed" : log.mode === "LIVE" ? "Delivered" : "Outbox"}
                  </Pill>
                </div>
                {log.errorMessage && <p className="mt-2 text-xs text-red-600">{log.errorMessage}</p>}
                <details className="group mt-2">
                  <summary className="cursor-pointer list-none text-xs text-ink-400 transition hover:text-ink-900">
                    <span className="group-open:hidden">Show the technical payload</span>
                    <span className="hidden group-open:inline">Hide the technical payload</span>
                  </summary>
                  <pre className="scroll-area mt-2 max-h-64 overflow-auto rounded-xl bg-ink-900 p-3.5 font-mono text-[11px] leading-relaxed text-emerald-200">
                    {prettyPayload(log)}
                  </pre>
                </details>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

/** The date chip WhatsApp shows above a message: "Today", "Yesterday", otherwise the date. */
function chatDay(iso: string): string {
  const label = relativeDay(iso);
  return label === "Today" || label === "Yesterday" ? label : formatDateIN(iso);
}

/** Email payloads carry a long HTML body, so the log shows everything except that. */
function prettyPayload(log: NotificationDTO): string {
  try {
    const parsed = JSON.parse(log.payloadJson) as Record<string, unknown>;
    if (typeof parsed.html === "string") {
      parsed.html = `[${parsed.html.length} characters of HTML, shown on the Email tab]`;
    }
    return JSON.stringify(parsed, null, 2);
  } catch {
    return log.payloadJson;
  }
}

function DeliveryNote({ log, sandbox, to }: { log: NotificationDTO; sandbox: boolean; to: string }) {
  const failed = log.status === "FAILED";
  const live = log.mode === "LIVE" && !failed;
  return (
    <p className={cn("mt-3 text-center text-xs leading-relaxed", failed ? "text-red-600" : "text-ink-500")}>
      {failed
        ? `Delivery to ${to} failed. ${log.errorMessage ?? ""}`
        : live
        ? `Delivered to ${to} on ${formatDateTimeIN(log.createdAt)}.`
        : `Prepared for ${to}. ${sandbox ? "Saved in the outbox until messaging keys are connected in Settings." : "Saved in the outbox before live messaging was connected."}`}
    </p>
  );
}

function NoMessage({ channel }: { channel: string }) {
  return (
    <div className="well px-4 py-8 text-center text-sm text-ink-500">
      No {channel} message was prepared for this letter.
    </div>
  );
}
