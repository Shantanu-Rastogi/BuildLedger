import { Check, Inbox, MailCheck, Receipt, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatDateTimeIN, formatINR } from "@/lib/format";
import type { DemandDTO, PaymentEmailDTO } from "@/lib/types";
import { EmptyState } from "@/components/ui/PageHeader";
import { PaymentEmailStatusPill, Pill } from "@/components/ui/Pills";

export function PaymentInboxPanel({
  emails,
  demands,
  autoReconcile,
  webhookLive,
  autoAppliedCount,
  reviewCount,
  busy,
  onToggleAuto,
  onOpenDemand,
  onReview,
  onIgnore,
}: {
  emails: PaymentEmailDTO[];
  demands: DemandDTO[];
  autoReconcile: boolean;
  webhookLive: boolean;
  autoAppliedCount: number;
  reviewCount: number;
  busy: string | null;
  onToggleAuto: (next: boolean) => void;
  onOpenDemand: (demand: DemandDTO) => void;
  onReview: (mail: PaymentEmailDTO) => void;
  onIgnore: (mail: PaymentEmailDTO) => void;
}) {
  return (
    <div className="space-y-5">
      {/* Auto-reconcile control bar */}
      <section className="card p-5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
              <MailCheck className="h-5 w-5" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[15px] font-semibold tracking-tight text-ink-900">
                  Automatic payment detection from bank emails
                </h2>
                <Pill tone={webhookLive ? "green" : "brand"} dot>
                  {webhookLive ? "Live webhook" : "Webhook ready"}
                </Pill>
              </div>
              <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ink-500">
                BuildLedger reads incoming HDFC, SBI, ICICI, and Axis NEFT/RTGS credit alerts, extracts the UTR, amount,
                unit and Form 26QB TDS ref, and marks matching demand letters{" "}
                <strong className="font-medium text-ink-800">Paid</strong> automatically. Ambiguous or partial emails
                stay in <strong className="font-medium text-ink-800">Needs review</strong> so no flat is ever
                mis-credited.
              </p>
            </div>
          </div>

          <label className="flex shrink-0 cursor-pointer items-center gap-2.5 rounded-xl border border-ink-200/80 bg-ink-25 px-3.5 py-2.5 text-[13px] font-medium text-ink-800">
            <input
              type="checkbox"
              className="h-4 w-4 accent-brand-600"
              checked={autoReconcile}
              onChange={(e) => onToggleAuto(e.target.checked)}
            />
            Auto-mark paid (&ge; 85%)
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-ink-200/70 pt-3.5 text-xs text-ink-500">
          <div className="flex flex-wrap items-center gap-4">
            <span>
              <strong className="num font-semibold text-emerald-700">{autoAppliedCount}</strong> reconciled
            </span>
            <span>
              <strong className="num font-semibold text-amber-700">{reviewCount}</strong> awaiting review
            </span>
            <span>
              Webhook: <code className="ref text-ink-700">POST /api/integrations/email-webhook</code>
            </span>
          </div>
          <span>Forward bank credit alerts via Resend Inbound, Postmark, or SendGrid, or paste an email above.</span>
        </div>
      </section>

      {/* Parsed emails list */}
      <section className="card overflow-hidden">
        {emails.length === 0 ? (
          <EmptyState
            icon={<Inbox className="h-5 w-5" />}
            title="No payment emails processed yet"
            body="Forward bank NEFT/RTGS credit alerts to your inbound webhook, or click Paste bank email above to reconcile a transfer."
          />
        ) : (
          <ul className="stagger-rows">
            {emails.map((mail) => {
              const rowBusy = busy === `mail:${mail.id}`;
              const linkedDemand = mail.matchedDemandId ? demands.find((d) => d.id === mail.matchedDemandId) : null;
              return (
                <li key={mail.id} className="border-t border-ink-200/70 px-5 py-4 first:border-t-0 sm:px-6">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <PaymentEmailStatusPill status={mail.status} />
                        {mail.confidence > 0 && (
                          <span className="num rounded-full bg-ink-50 px-2 py-0.5 text-[11px] font-medium text-ink-600">
                            {mail.confidence}% confidence
                          </span>
                        )}
                        {mail.extractedBankName && <span className="text-xs text-ink-500">{mail.extractedBankName}</span>}
                        <span className="text-xs text-ink-400">· {formatDateTimeIN(mail.receivedAt)}</span>
                      </div>
                      <div className="mt-2 text-sm font-semibold text-ink-900">{mail.subject}</div>
                      <div className="mt-0.5 text-xs text-ink-500">From {mail.fromAddress}</div>

                      {(mail.extractedAmount !== null || mail.extractedUtr || mail.matchedDemandNumber) && (
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                          {mail.extractedAmount !== null && (
                            <span className="num rounded-lg border border-ink-200/80 bg-ink-25 px-2.5 py-1 font-semibold text-ink-900">
                              {formatINR(mail.extractedAmount)}
                              {mail.tdsDeducted ? " (net of 1% TDS)" : ""}
                            </span>
                          )}
                          {mail.extractedUtr && (
                            <span className="ref rounded-lg border border-ink-200/80 bg-ink-25 px-2.5 py-1 text-ink-700">
                              UTR {mail.extractedUtr}
                            </span>
                          )}
                          {mail.matchedDemandNumber && (
                            <button
                              type="button"
                              onClick={() => linkedDemand && onOpenDemand(linkedDemand)}
                              className="cursor-pointer rounded-lg border border-brand-200 bg-brand-50 px-2.5 py-1 font-medium text-brand-700 transition hover:bg-brand-100"
                            >
                              {mail.matchedDemandNumber} · {mail.matchedBuyerName} ({mail.matchedUnitNumber})
                            </button>
                          )}
                          {mail.extractedTdsRef && (
                            <span className="ref rounded-lg bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">
                              Form 26QB · {mail.extractedTdsRef}
                            </span>
                          )}
                        </div>
                      )}

                      {mail.matchReasons.length > 0 && (
                        <div className="mt-2 text-xs text-ink-500">{mail.matchReasons.join(" · ")}</div>
                      )}
                      {mail.note && (
                        <div
                          className={cn(
                            "mt-1.5 text-xs font-medium",
                            mail.status === "AUTO_APPLIED" || mail.status === "CONFIRMED"
                              ? "text-emerald-700"
                              : mail.status === "NEEDS_REVIEW"
                              ? "text-amber-700"
                              : "text-ink-400"
                          )}
                        >
                          {mail.note}
                        </div>
                      )}

                      <details className="mt-2">
                        <summary className="cursor-pointer list-none text-xs text-ink-400 hover:text-ink-700">
                          View original email text
                        </summary>
                        <pre className="mt-2 whitespace-pre-wrap rounded-xl border border-ink-200/70 bg-ink-25 p-3 font-sans text-xs leading-relaxed text-ink-700">
                          {mail.bodyText}
                        </pre>
                      </details>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {mail.status === "NEEDS_REVIEW" && (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={rowBusy}
                            onClick={() => onReview(mail)}
                          >
                            <Check className="h-3.5 w-3.5" />
                            Review &amp; mark paid
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={rowBusy}
                            onClick={() => onIgnore(mail)}
                          >
                            <X className="h-3.5 w-3.5" />
                            Ignore
                          </button>
                        </>
                      )}
                      {(mail.status === "AUTO_APPLIED" || mail.status === "CONFIRMED") && mail.matchedDemandId && (
                        <a
                          href={`/api/demands/${encodeURIComponent(mail.matchedDemandId)}/receipt`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary btn-sm"
                        >
                          <Receipt className="h-3.5 w-3.5 text-emerald-700" />
                          Receipt (PDF)
                        </a>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
