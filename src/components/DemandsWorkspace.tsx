"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import {
  BellRing,
  Check,
  ChevronRight,
  Download,
  IndianRupee,
  Landmark,
  Loader2,
  Mail,
  MessageCircle,
  Sparkles,
} from "lucide-react";
import { ApiError, apiJson } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { computeAgingBuckets } from "@/lib/compliance";
import { dueLabel, formatDateIN, formatINR } from "@/lib/format";
import { replaceQueryParam, useFlashId } from "@/lib/hooks";
import type { DemandDTO, PaymentEmailDTO } from "@/lib/types";
import { KpiCard } from "@/components/dashboard/Blocks";
import { DemandDetail, type DemandDetailTab } from "@/components/demands/DemandDetail";
import { PaymentInboxPanel } from "@/components/demands/PaymentInboxPanel";
import { Field, FormError, SearchInput } from "@/components/ui/Form";
import { Drawer, Modal } from "@/components/ui/Overlay";
import { EmptyState } from "@/components/ui/PageHeader";
import { DemandStatusPill, Pill } from "@/components/ui/Pills";
import { Segmented } from "@/components/ui/Segmented";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toast";

type ViewTab = "letters" | "inbox";
type Filter = "ALL" | "AWAITING" | "OVERDUE" | "PAID";

function matchesFilter(d: DemandDTO, filter: Filter): boolean {
  if (filter === "ALL") return true;
  if (filter === "AWAITING") return d.status === "AWAITING" || d.status === "PARTIAL";
  return d.status === filter;
}

const CHANNEL_TONE: Record<string, string> = {
  SENT: "bg-emerald-50 text-emerald-700",
  SANDBOX: "bg-ink-100 text-ink-600",
  FAILED: "bg-red-50 text-red-600",
  QUEUED: "bg-amber-50 text-amber-700",
  SKIPPED: "bg-transparent text-ink-300",
};

const CHANNEL_WORD: Record<string, string> = {
  SENT: "delivered",
  SANDBOX: "saved in outbox",
  FAILED: "failed",
  QUEUED: "queued",
  SKIPPED: "not sent",
};

function ChannelChip({ icon, status, name }: { icon: ReactNode; status: string; name: string }) {
  const label = `${name}: ${CHANNEL_WORD[status] ?? status.toLowerCase()}`;
  return (
    <span
      title={label}
      aria-label={label}
      className={cn("grid h-7 w-7 place-items-center rounded-lg", CHANNEL_TONE[status] ?? CHANNEL_TONE.SKIPPED)}
    >
      {icon}
    </span>
  );
}

export function DemandsWorkspace({
  initialDemands,
  initialEmails = [],
  initialOpenId,
  initialView = "letters",
  initialAutoReconcile = true,
  webhookLive = false,
  companyName,
  sandbox,
}: {
  initialDemands: DemandDTO[];
  initialEmails?: PaymentEmailDTO[];
  initialOpenId?: string;
  initialView?: ViewTab;
  initialAutoReconcile?: boolean;
  webhookLive?: boolean;
  companyName: string;
  sandbox: boolean;
}) {
  const toast = useToast();
  const [view, setView] = useState<ViewTab>(initialView);
  const [demands, setDemands] = useState<DemandDTO[]>(initialDemands);
  const [emails, setEmails] = useState<PaymentEmailDTO[]>(initialEmails);
  const [autoReconcile, setAutoReconcile] = useState(initialAutoReconcile);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [query, setQuery] = useState("");

  const [openId, setOpenId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tab, setTab] = useState<DemandDetailTab>("whatsapp");

  const [payId, setPayId] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState("");
  const [payRef, setPayRef] = useState("");
  const [payError, setPayError] = useState<string | null>(null);

  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteForm, setPasteForm] = useState({ from: "", subject: "", body: "" });
  const [pasteError, setPasteError] = useState<string | null>(null);

  const [reviewMailId, setReviewMailId] = useState<string | null>(null);
  const [reviewDemandId, setReviewDemandId] = useState("");
  const [reviewAmount, setReviewAmount] = useState("");
  const [reviewRef, setReviewRef] = useState("");
  const [reviewTdsRef, setReviewTdsRef] = useState("");
  const [reviewError, setReviewError] = useState<string | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [flashId, flashDemand] = useFlashId();
  const didInitOpenRef = useRef(false);

  const current = demands.find((d) => d.id === openId) ?? null;
  const payTarget = demands.find((d) => d.id === payId) ?? null;
  const reviewTarget = emails.find((e) => e.id === reviewMailId) ?? null;
  const openDemands = useMemo(() => demands.filter((d) => d.status !== "PAID"), [demands]);
  const reviewCount = useMemo(() => emails.filter((e) => e.status === "NEEDS_REVIEW").length, [emails]);
  const autoAppliedCount = useMemo(
    () => emails.filter((e) => e.status === "AUTO_APPLIED" || e.status === "CONFIRMED").length,
    [emails]
  );

  function changeView(next: ViewTab) {
    setView(next);
    replaceQueryParam("view", next === "inbox" ? "inbox" : null);
  }

  // Arriving from another screen with ?open=<id> opens that letter once and clears the param.
  useEffect(() => {
    if (didInitOpenRef.current) return;
    didInitOpenRef.current = true;
    if (initialOpenId && initialDemands.some((d) => d.id === initialOpenId)) {
      setOpenId(initialOpenId);
      setTab("whatsapp");
      setDrawerOpen(true);
      replaceQueryParam("open", null);
    }
  }, [initialOpenId, initialDemands]);

  const counts = useMemo(
    () => ({
      ALL: demands.length,
      AWAITING: demands.filter((d) => matchesFilter(d, "AWAITING")).length,
      OVERDUE: demands.filter((d) => d.status === "OVERDUE").length,
      PAID: demands.filter((d) => d.status === "PAID").length,
    }),
    [demands]
  );

  const totals = useMemo(
    () => ({
      awaiting: demands.filter((d) => matchesFilter(d, "AWAITING")).reduce((sum, d) => sum + d.outstanding, 0),
      overdue: demands.filter((d) => d.status === "OVERDUE").reduce((sum, d) => sum + d.outstanding, 0),
      overdueInterest: demands.filter((d) => d.status === "OVERDUE").reduce((sum, d) => sum + d.accruedInterest, 0),
      collected: demands.reduce((sum, d) => sum + d.paidAmount, 0),
    }),
    [demands]
  );

  const agingBuckets = useMemo(() => computeAgingBuckets(demands), [demands]);
  const interestRatePct = demands[0]?.interestRatePct ?? 10.5;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return demands.filter((d) => {
      if (!matchesFilter(d, filter)) return false;
      if (!q) return true;
      return [d.buyerName, d.unitNumber, d.demandNumber, d.projectName, d.milestoneName, d.paymentRef ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [demands, filter, query]);

  function replaceDemand(next: DemandDTO) {
    setDemands((list) => list.map((d) => (d.id === next.id ? next : d)));
    flashDemand(next.id);
  }

  function openDemand(d: DemandDTO) {
    setOpenId(d.id);
    setTab(d.whatsappStatus !== "SKIPPED" ? "whatsapp" : "email");
    setDrawerOpen(true);
  }

  function startPayment(d: DemandDTO) {
    setPayId(d.id);
    setPayAmount(String(d.outstanding));
    setPayRef("");
    setPayError(null);
    setPayOpen(true);
  }

  async function submitPayment() {
    if (!payTarget) return;
    const amount = Number(payAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setPayError("Enter the amount received.");
      return;
    }
    if (amount > payTarget.outstanding + 1) {
      setPayError(`Only ${formatINR(payTarget.outstanding)} is outstanding on this letter.`);
      return;
    }
    if (payRef.trim().length < 2) {
      setPayError("Enter the bank reference (UTR) so the payment can be traced.");
      return;
    }

    setBusy(`pay:${payTarget.id}`);
    setPayError(null);
    try {
      const data = await apiJson<{ demand?: DemandDTO; fullyPaid?: boolean }>(
        `/api/demands/${encodeURIComponent(payTarget.id)}`,
        {
          method: "PATCH",
          fallbackError: "The payment could not be recorded.",
          body: { action: "MARK_PAID", paymentRef: payRef.trim(), amount },
        }
      );
      if (!data.demand) {
        setPayError("The payment could not be recorded.");
        return;
      }
      replaceDemand(data.demand);
      setPayOpen(false);
      toast({
        title: data.fullyPaid ? `${payTarget.buyerName} is paid up` : "Part payment recorded",
        description: `${formatINR(amount)} against ${payTarget.demandNumber}.`,
      });
    } catch (err) {
      setPayError(err instanceof ApiError ? err.message : "Could not reach the server. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function sendReminder(d: DemandDTO) {
    setBusy(`remind:${d.id}`);
    try {
      const data = await apiJson<{ demand?: DemandDTO; failed?: string[] }>(
        `/api/demands/${encodeURIComponent(d.id)}`,
        {
          method: "PATCH",
          fallbackError: "Please try again.",
          body: { action: "RESEND", sendEmail: true, sendWhatsApp: true },
        }
      );
      if (!data.demand) {
        toast({ title: "Reminder not sent", description: "Please try again.", tone: "error" });
        return;
      }
      replaceDemand(data.demand);
      if (data.failed && data.failed.length > 0) {
        toast({
          title: "Reminder only partly sent",
          description: `${data.failed.join(" and ").toLowerCase()} could not be delivered. See History.`,
          tone: "error",
        });
      } else {
        toast({
          title: sandbox ? "Reminder added to the outbox" : `Reminder sent to ${d.buyerName}`,
          description: sandbox
            ? "Outbox mode: connect email & WhatsApp keys in Settings to send live."
            : "By email and WhatsApp.",
        });
      }
    } catch (err) {
      toast({
        title: "Reminder not sent",
        description: err instanceof ApiError ? err.message : "Could not reach the server.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  async function remindAllOverdue() {
    setBusy("remind-all");
    try {
      const data = await apiJson<{ count?: number; allSandbox?: boolean; demands?: DemandDTO[] }>(
        "/api/demands/remind-overdue",
        { method: "POST" }
      );
      if (!data.demands) {
        toast({ title: "Reminders not sent", description: "Please try again.", tone: "error" });
        return;
      }
      setDemands(data.demands);
      const n = data.count ?? 0;
      toast({
        title: data.allSandbox
          ? `${n} overdue reminder${n === 1 ? "" : "s"} added to the outbox`
          : `Sent overdue reminders to ${n} buyer${n === 1 ? "" : "s"}`,
        description: data.allSandbox
          ? "Outbox mode: connect email & WhatsApp keys in Settings to send live."
          : "By email and WhatsApp.",
      });
    } catch (err) {
      toast({
        title: "Reminders not sent",
        description: err instanceof ApiError ? err.message : "Could not reach the server.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  async function verifyTds(demandId: string, challanRef: string): Promise<boolean> {
    setBusy(`tds:${demandId}`);
    try {
      const data = await apiJson<{ demand?: DemandDTO }>(`/api/demands/${encodeURIComponent(demandId)}`, {
        method: "PATCH",
        fallbackError: "Please try again.",
        body: { action: "VERIFY_TDS", challanRef: challanRef.trim() },
      });
      if (!data.demand) {
        toast({ title: "Form 16B not saved", description: "Please try again.", tone: "error" });
        return false;
      }
      replaceDemand(data.demand);
      toast({ title: "Form 16B recorded", description: `Challan ${challanRef.trim()} verified.` });
      return true;
    } catch (err) {
      toast({
        title: "Form 16B not saved",
        description: err instanceof ApiError ? err.message : "Could not reach the server.",
        tone: "error",
      });
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function toggleAutoReconcile(next: boolean) {
    setAutoReconcile(next);
    try {
      await apiJson("/api/demands/payment-inbox", {
        method: "POST",
        body: { action: "TOGGLE_AUTO", enabled: next },
      });
      toast({
        title: next ? "Auto-reconcile enabled" : "Auto-reconcile paused",
        description: next
          ? "High-confidence bank alerts (>= 85%) will mark demands paid automatically."
          : "Incoming bank emails will wait for Finance review first.",
      });
    } catch {
      setAutoReconcile(!next);
      toast({ title: "Could not update setting", tone: "error" });
    }
  }

  async function submitPasteEmail(event: FormEvent) {
    event.preventDefault();
    setPasteError(null);
    setBusy("inbox:paste");
    try {
      const data = await apiJson<{
        record?: PaymentEmailDTO;
        emails?: PaymentEmailDTO[];
        demands?: DemandDTO[];
      }>("/api/demands/payment-inbox", {
        method: "POST",
        fallbackError: "Could not parse this email.",
        body: {
          action: "PARSE_EMAIL",
          from: pasteForm.from,
          subject: pasteForm.subject,
          body: pasteForm.body,
        },
      });
      if (!data.record) {
        setPasteError("Could not parse this email.");
        return;
      }
      if (data.emails) setEmails(data.emails);
      if (data.demands) setDemands(data.demands);
      setPasteOpen(false);
      setPasteForm({ from: "", subject: "", body: "" });
      changeView("inbox");
      toast({
        title:
          data.record.status === "AUTO_APPLIED"
            ? `Auto-marked ${data.record.matchedDemandNumber} as paid`
            : data.record.status === "NEEDS_REVIEW"
            ? "Queued for Finance review"
            : data.record.status === "DUPLICATE"
            ? "Duplicate UTR skipped"
            : "Email ignored (not a payment)",
        description: data.record.note ?? undefined,
      });
    } catch (err) {
      setPasteError(err instanceof ApiError ? err.message : "Could not reach the server.");
    } finally {
      setBusy(null);
    }
  }

  function startReviewEmail(mail: PaymentEmailDTO) {
    const suggestedDemandId = mail.matchedDemandId ?? openDemands[0]?.id ?? "";
    const matched = demands.find((d) => d.id === suggestedDemandId);
    setReviewMailId(mail.id);
    setReviewDemandId(suggestedDemandId);
    setReviewAmount(String(mail.extractedAmount ?? matched?.outstanding ?? ""));
    setReviewRef(mail.extractedUtr ?? "");
    setReviewTdsRef(mail.extractedTdsRef ?? "");
    setReviewError(null);
  }

  async function submitConfirmEmail(event: FormEvent) {
    event.preventDefault();
    if (!reviewTarget) return;
    const amount = Number(reviewAmount);
    if (!reviewDemandId || !Number.isFinite(amount) || amount <= 0 || reviewRef.trim().length < 2) {
      setReviewError("Choose a demand letter, amount, and bank UTR reference.");
      return;
    }
    setBusy(`mail:${reviewTarget.id}`);
    setReviewError(null);
    try {
      const data = await apiJson<{ emails?: PaymentEmailDTO[]; demands?: DemandDTO[] }>(
        `/api/demands/payment-inbox/${encodeURIComponent(reviewTarget.id)}`,
        {
          method: "PATCH",
          fallbackError: "Could not apply payment.",
          body: {
            action: "CONFIRM",
            demandId: reviewDemandId,
            amount,
            paymentRef: reviewRef.trim(),
            tdsChallanRef: reviewTdsRef.trim() || undefined,
          },
        }
      );
      if (data.emails) setEmails(data.emails);
      if (data.demands) setDemands(data.demands);
      setReviewMailId(null);
      toast({ title: "Payment confirmed & applied", description: `${formatINR(amount)} recorded (${reviewRef.trim()}).` });
    } catch (err) {
      setReviewError(err instanceof ApiError ? err.message : "Could not reach the server.");
    } finally {
      setBusy(null);
    }
  }

  async function ignoreEmail(mail: PaymentEmailDTO) {
    setBusy(`mail:${mail.id}`);
    try {
      const data = await apiJson<{ emails?: PaymentEmailDTO[] }>(
        `/api/demands/payment-inbox/${encodeURIComponent(mail.id)}`,
        {
          method: "PATCH",
          body: { action: "IGNORE" },
        }
      );
      if (data.emails) {
        setEmails(data.emails);
        toast({ title: "Email marked ignored" });
      }
    } catch (err) {
      toast({
        title: "Could not ignore email",
        description: err instanceof ApiError ? err.message : undefined,
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  function rowKey(event: KeyboardEvent<HTMLTableRowElement>, d: DemandDTO) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openDemand(d);
    }
  }

  return (
    <div className="stagger space-y-6">
      {/* ----------------------------------------- View switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<ViewTab>
          ariaLabel="Demands view"
          value={view}
          onChange={changeView}
          options={[
            { value: "letters", label: "Demand letters", count: demands.length },
            {
              value: "inbox",
              label: "Payment inbox",
              count: reviewCount > 0 ? reviewCount : emails.length,
              dotClassName: reviewCount > 0 ? "bg-amber-500" : autoReconcile ? "bg-emerald-500" : undefined,
            },
          ]}
        />
        {view === "inbox" && (
          <button
            type="button"
            className="btn btn-brand btn-sm h-10 px-4"
            disabled={busy !== null}
            onClick={() => {
              setPasteError(null);
              setPasteOpen(true);
            }}
          >
            <Mail className="h-3.5 w-3.5" />
            Paste bank email
          </button>
        )}
      </div>

      {/* ----------------------------------------------- Totals */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCard
          label="Awaiting payment"
          value={totals.awaiting}
          format="inr"
          tone="warn"
          hint={`${counts.AWAITING} letter${counts.AWAITING === 1 ? "" : "s"} within the due date`}
        />
        <KpiCard
          label="Overdue"
          value={totals.overdue}
          format="inr"
          tone={totals.overdue > 0 ? "bad" : "default"}
          delay={80}
          hint={
            counts.OVERDUE > 0
              ? `${counts.OVERDUE} letter${counts.OVERDUE === 1 ? "" : "s"} past due${totals.overdueInterest > 0 ? ` · +${formatINR(totals.overdueInterest)} est. interest` : ""}`
              : "Nothing is late"
          }
        />
        <KpiCard
          label="Collected"
          value={totals.collected}
          format="inr"
          tone="good"
          delay={160}
          hint={`${counts.PAID} letter${counts.PAID === 1 ? "" : "s"} paid in full`}
        />
      </div>

      {view === "inbox" ? (
        <PaymentInboxPanel
          emails={emails}
          demands={demands}
          autoReconcile={autoReconcile}
          webhookLive={webhookLive}
          autoAppliedCount={autoAppliedCount}
          reviewCount={reviewCount}
          busy={busy}
          onToggleAuto={(next) => void toggleAutoReconcile(next)}
          onOpenDemand={openDemand}
          onReview={startReviewEmail}
          onIgnore={(mail) => void ignoreEmail(mail)}
        />
      ) : (
        <>
          {/* ----------------------------------------- Overdue aging */}
          {counts.OVERDUE > 0 && (
            <section className="card p-5 sm:px-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[14px] font-semibold tracking-tight text-ink-900">Overdue aging</div>
                  <p className="mt-0.5 text-xs text-ink-500">
                    Breakdown by days past due date
                    {interestRatePct > 0 ? ` · RERA delayed interest at ${interestRatePct}% p.a.` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy !== null}
                  onClick={() => void remindAllOverdue()}
                >
                  {busy === "remind-all" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellRing className="h-3.5 w-3.5 text-brand-600" />}
                  Remind all overdue ({counts.OVERDUE})
                </button>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {agingBuckets.map((bucket) => (
                  <div
                    key={bucket.key}
                    className={cn(
                      "rounded-xl border px-3.5 py-2.5",
                      bucket.count > 0 ? "border-red-200/80 bg-red-50/40" : "border-ink-200/70 bg-ink-25/50"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-ink-500">
                      <span>{bucket.label}</span>
                      <span className="num">{bucket.count}</span>
                    </div>
                    <div className={cn("num mt-1 text-[15px] font-semibold", bucket.count > 0 ? "text-red-700" : "text-ink-300")}>
                      {bucket.amount > 0 ? formatINR(bucket.amount, { compact: true }) : "—"}
                    </div>
                    {bucket.interest > 0 && (
                      <div className="num mt-0.5 text-[11px] text-ink-500">+{formatINR(bucket.interest)} int.</div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* ------------------------------------------------ Letters */}
          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
              <Segmented<Filter>
                ariaLabel="Filter demand letters"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "ALL", label: "All", count: counts.ALL },
                  { value: "AWAITING", label: "Awaiting", count: counts.AWAITING, dotClassName: "bg-amber-500" },
                  { value: "OVERDUE", label: "Overdue", count: counts.OVERDUE, dotClassName: "bg-red-500" },
                  { value: "PAID", label: "Paid", count: counts.PAID, dotClassName: "bg-emerald-500" },
                ]}
              />
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <SearchInput
                  value={query}
                  onChange={setQuery}
                  placeholder="Search buyer, unit or ref"
                  ariaLabel="Search demand letters"
                  className="flex-1 sm:w-64 sm:flex-none"
                />
                <a href="/api/demands/export" className="btn btn-secondary btn-sm h-10 px-3.5" title="Download Tally / Excel CSV">
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </a>
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="border-t border-ink-200/70">
                <EmptyState
                  icon={<Mail className="h-5 w-5" />}
                  title={demands.length === 0 ? "No demand letters yet" : "Nothing matches"}
                  body={
                    demands.length === 0
                      ? "Certify a construction stage in Milestones and the letters will appear here."
                      : "Try a different filter or search."
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-sm">
                  <thead className="table-head">
                    <tr>
                      <th className="sm:!pl-6">Buyer</th>
                      <th>Stage</th>
                      <th className="!text-right">Amount</th>
                      <th>Status</th>
                      <th className="hidden 2xl:table-cell">Sent by</th>
                      <th className="sm:!pr-6" />
                    </tr>
                  </thead>
                  <tbody className="stagger-rows" key={filter}>
                    {filtered.map((d) => {
                      const due = dueLabel(d.dueDate);
                      const paid = d.status === "PAID";
                      const partPaid = !paid && d.paidAmount > 0;
                      return (
                        <tr
                          key={d.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => openDemand(d)}
                          onKeyDown={(event) => rowKey(event, d)}
                          className={cn(
                            "row-hover cursor-pointer border-t border-ink-200/60 outline-none focus-visible:bg-ink-50",
                            d.id === flashId && "animate-flash"
                          )}
                        >
                          <td className="whitespace-nowrap px-5 py-3.5 sm:pl-6">
                            <div className="font-medium text-ink-900">
                              {d.buyerName} <span className="ref font-normal text-ink-400">{d.unitNumber}</span>
                            </div>
                            <div className="ref text-xs text-ink-400">{d.demandNumber}</div>
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="max-w-[240px] truncate text-ink-700" title={d.milestoneName}>
                              {d.milestoneName}
                            </div>
                            <div className="max-w-[240px] truncate text-xs text-ink-500">
                              {d.projectName}, {d.tower}
                            </div>
                          </td>
                          <td className="num whitespace-nowrap px-5 py-3.5 text-right">
                            <div className="font-semibold text-ink-900">{formatINR(d.totalAmount)}</div>
                            <div
                              className={cn(
                                "text-xs",
                                paid && "text-ink-500",
                                !paid && due.tone === "late" && "font-medium text-red-600",
                                !paid && due.tone === "soon" && "text-amber-700",
                                !paid && due.tone === "ok" && "text-ink-500"
                              )}
                            >
                              {paid
                                ? `Paid ${formatDateIN(d.paidAt)}`
                                : partPaid
                                ? `${formatINR(d.outstanding)} left · ${due.text.toLowerCase()}`
                                : due.text}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-5 py-3.5">
                            <DemandStatusPill status={d.status} />
                            {d.status === "OVERDUE" && d.accruedInterest > 0 && (
                              <div className="num mt-1 text-[11px] text-red-600">+{formatINR(d.accruedInterest)} int.</div>
                            )}
                          </td>
                          <td className="hidden px-5 py-3.5 2xl:table-cell">
                            <div className="flex items-center gap-1">
                              <ChannelChip icon={<Mail className="h-3.5 w-3.5" />} status={d.emailStatus} name="Email" />
                              <ChannelChip
                                icon={<MessageCircle className="h-3.5 w-3.5" />}
                                status={d.whatsappStatus}
                                name="WhatsApp"
                              />
                              <ChannelChip
                                icon={<Landmark className="h-3.5 w-3.5" />}
                                status={d.bankCcStatus}
                                name="Copy to the loan bank"
                              />
                            </div>
                          </td>
                          <td className="whitespace-nowrap py-3.5 pl-2 pr-5 text-right sm:pr-6">
                            {paid ? (
                              <ChevronRight className="ml-auto h-4 w-4 text-ink-300" />
                            ) : (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  startPayment(d);
                                }}
                              >
                                Record payment
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* ----------------------------------------------- Letter drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width="lg"
        eyebrow={current ? <span className="ref normal-case tracking-normal">{current.demandNumber}</span> : undefined}
        title={current?.buyerName ?? ""}
        subtitle={current ? `${current.unitNumber} · ${current.projectName}, ${current.tower}` : undefined}
        headerExtra={
          current && (
            <div className="flex flex-wrap items-center gap-2">
              <DemandStatusPill status={current.status} />
              <Pill tone="neutral" dot={false}>
                {current.milestoneName}
              </Pill>
            </div>
          )
        }
      >
        {current && (
          <DemandDetail
            demand={current}
            companyName={companyName}
            sandbox={sandbox}
            tab={tab}
            onTab={setTab}
            busy={busy}
            onPay={() => startPayment(current)}
            onRemind={() => void sendReminder(current)}
            onVerifyTds={(ref) => verifyTds(current.id, ref)}
          />
        )}
      </Drawer>

      {/* ----------------------------------------------- Record payment */}
      <Modal
        open={payOpen}
        onClose={() => busy === null && setPayOpen(false)}
        title="Record a payment"
        subtitle={payTarget ? `${payTarget.buyerName} · ${payTarget.unitNumber} · ${payTarget.demandNumber}` : undefined}
        footer={
          <>
            <button type="button" className="btn btn-ghost" disabled={busy !== null} onClick={() => setPayOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-brand" disabled={busy !== null} onClick={() => void submitPayment()}>
              {busy?.startsWith("pay:") ? <Loader2 className="h-4 w-4 animate-spin" /> : <IndianRupee className="h-4 w-4" />}
              Record payment
            </button>
          </>
        }
      >
        {payTarget && (
          <div className="space-y-4">
            <div className="well flex items-center justify-between gap-4 px-4 py-3.5">
              <div>
                <div className="text-xs text-ink-500">Outstanding</div>
                <div className="num text-xl font-semibold text-ink-900">{formatINR(payTarget.outstanding)}</div>
              </div>
              <div className="text-right text-xs text-ink-500">
                {payTarget.loanBankName && payTarget.loanBankName !== "Self-Funded" ? (
                  <>
                    Usually paid by
                    <div className="text-[13px] font-medium text-ink-900">{payTarget.loanBankName}</div>
                  </>
                ) : (
                  "Self-funded buyer"
                )}
              </div>
            </div>

            <Field
              label="Amount received (₹)"
              hint={
                <>
                  {Number(payAmount) > 0 ? <span className="num text-ink-600">{formatINR(Number(payAmount))}. </span> : null}
                  Enter less than the full amount to record a part payment.
                </>
              }
            >
              <input
                className="input num h-11 text-[15px] font-medium"
                type="number"
                min={1}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
              />
            </Field>

            <Field label="Bank reference (UTR)">
              <input
                className="input ref h-11"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="e.g. HDFCR52026120100481920"
                autoComplete="off"
              />
            </Field>

            <FormError message={payError} />
          </div>
        )}
      </Modal>

      {/* ----------------------------------------- Paste bank email */}
      <Modal
        open={pasteOpen}
        onClose={() => busy !== "inbox:paste" && setPasteOpen(false)}
        width="md"
        title="Paste a bank credit email"
        subtitle="Paste an HDFC, SBI, ICICI, or Axis NEFT/RTGS credit alert or loan disbursement email. BuildLedger will extract the UTR, amount, buyer, and Form 26QB ref."
      >
        <form onSubmit={submitPasteEmail} className="space-y-4">
          <Field label="From email">
            <input
              className="input"
              required
              value={pasteForm.from}
              onChange={(e) => setPasteForm({ ...pasteForm, from: e.target.value })}
              placeholder="alerts@hdfcbank.net"
            />
          </Field>
          <Field label="Subject">
            <input
              className="input"
              required
              value={pasteForm.subject}
              onChange={(e) => setPasteForm({ ...pasteForm, subject: e.target.value })}
              placeholder="RTGS Credit Alert: Rs. 14,80,500 credited to RERA Escrow"
            />
          </Field>
          <Field label="Email body">
            <textarea
              className="input h-32 py-2.5 leading-relaxed"
              required
              value={pasteForm.body}
              onChange={(e) => setPasteForm({ ...pasteForm, body: e.target.value })}
              placeholder="Paste the bank credit alert or buyer transfer confirmation text..."
            />
          </Field>
          <FormError message={pasteError} />
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn btn-ghost" disabled={busy === "inbox:paste"} onClick={() => setPasteOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-brand" disabled={busy === "inbox:paste"}>
              {busy === "inbox:paste" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              Read &amp; reconcile
            </button>
          </div>
        </form>
      </Modal>

      {/* ----------------------------------------- Review & confirm email */}
      <Modal
        open={reviewTarget !== null}
        onClose={() => !busy?.startsWith("mail:") && setReviewMailId(null)}
        width="md"
        title="Confirm email payment"
        subtitle={reviewTarget ? reviewTarget.subject : undefined}
      >
        {reviewTarget && (
          <form onSubmit={submitConfirmEmail} className="space-y-4">
            <Field label="Apply to open demand letter" as="div">
              <Select
                ariaLabel="Apply to open demand letter"
                value={reviewDemandId}
                onChange={setReviewDemandId}
                placeholder="Choose demand letter"
                options={openDemands.map((d) => ({
                  value: d.id,
                  label: `${d.demandNumber} · ${d.buyerName} (${d.unitNumber}) — ${formatINR(d.outstanding)} due`,
                }))}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Amount credited (₹)">
                <input
                  className="input num"
                  type="number"
                  min={1}
                  required
                  value={reviewAmount}
                  onChange={(e) => setReviewAmount(e.target.value)}
                />
              </Field>
              <Field label="Bank UTR reference">
                <input
                  className="input ref"
                  required
                  minLength={2}
                  value={reviewRef}
                  onChange={(e) => setReviewRef(e.target.value)}
                />
              </Field>
            </div>
            <Field label="Form 26QB / 16B challan ref (optional)">
              <input
                className="input ref"
                value={reviewTdsRef}
                onChange={(e) => setReviewTdsRef(e.target.value)}
                placeholder="e.g. 26QB-2026-884120"
              />
            </Field>
            <FormError message={reviewError} />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy === `mail:${reviewTarget.id}`}
                onClick={() => setReviewMailId(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-brand" disabled={busy === `mail:${reviewTarget.id}`}>
                {busy === `mail:${reviewTarget.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                Confirm &amp; mark paid
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
