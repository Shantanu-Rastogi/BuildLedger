import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, CalendarClock, CircleAlert, FileUp, Hourglass, Layers, MailCheck, Wallet } from "lucide-react";
import { requirePageRole } from "@/lib/auth";
import { getState } from "@/lib/prisma";
import { computeNextAction, computePortfolio, computeProjectSummaries } from "@/lib/metrics";
import { buildDemandDTOs } from "@/lib/view-models";
import { dueLabel, formatINR } from "@/lib/format";
import { cn } from "@/lib/cn";
import { PageHeader, SectionHeader } from "@/components/ui/PageHeader";
import { ProgressBar } from "@/components/ui/Motion";
import { DemandStatusPill } from "@/components/ui/Pills";
import { KpiCard } from "@/components/dashboard/Blocks";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Collections" };

export default async function CollectionsSummaryPage() {
  await requirePageRole(["ADMIN", "FINANCE"]);

  const state = getState();
  const now = new Date();
  const portfolio = computePortfolio(state, now);
  const projects = computeProjectSummaries(state, now);
  const nextAction = computeNextAction(state, now);
  const demands = buildDemandDTOs(state, now);
  const recent = demands.slice(0, 6);

  return (
    <>
      <PageHeader
        eyebrow="Collections"
        title="Summary"
        subtitle="Track what has come in, what is waiting, and send new stage bills in one click."
        actions={
          <Link href="/contracts?upload=1" className="btn btn-brand">
            <FileUp className="h-4 w-4" />
            Upload a contract
          </Link>
        }
      />

      <div className="stagger space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            label="Collected"
            value={portfolio.collected}
            tone="good"
            icon={<Wallet className="h-4 w-4" />}
            hint={`${portfolio.collectedPct}% of ${formatINR(portfolio.scheduledTotal, { compact: true })} total`}
          />
          <KpiCard
            label="Waiting for payment"
            value={portfolio.awaiting}
            tone="warn"
            delay={80}
            icon={<Hourglass className="h-4 w-4" />}
            hint={`${portfolio.awaitingCount} bill${portfolio.awaitingCount === 1 ? "" : "s"} within due date`}
          />
          <KpiCard
            label="Late / overdue"
            value={portfolio.overdue}
            tone={portfolio.overdue > 0 ? "bad" : "default"}
            delay={160}
            icon={<CircleAlert className="h-4 w-4" />}
            hint={
              portfolio.overdueCount > 0
                ? `${portfolio.overdueCount} bill${portfolio.overdueCount === 1 ? "" : "s"} past due date`
                : "Nothing is late"
            }
          />
          <KpiCard
            label="Upcoming later"
            value={portfolio.upcoming}
            delay={240}
            icon={<CalendarClock className="h-4 w-4" />}
            hint="Billed as future floors finish"
          />
        </div>

        {/* Simple 3-step bar */}
        <div className="grid gap-4 md:grid-cols-3">
          <Link href="/contracts?upload=1" className="card card-hover group flex items-center gap-3.5 p-4">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600">
              <FileUp className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-ink-900">1. Upload a contract</div>
              <div className="truncate text-xs text-ink-500">Read buyer &amp; plan from PDF</div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-brand-600" />
          </Link>
          <Link
            href={nextAction ? `/milestones?stage=${encodeURIComponent(nextAction.milestoneId)}` : "/milestones"}
            className="card card-hover group flex items-center gap-3.5 border-brand-200/80 p-4"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-500 text-white">
              <Layers className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-ink-900">
                2. {nextAction ? `Bill ${nextAction.milestoneName}` : "Bill finished floor"}
              </div>
              <div className="truncate text-xs text-ink-500">
                {nextAction ? `${nextAction.buyers} buyers · ${formatINR(nextAction.amount, { compact: true })}` : "Send demand letters"}
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-brand-600" />
          </Link>
          <Link href="/demands?view=inbox" className="card card-hover group flex items-center gap-3.5 p-4">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
              <MailCheck className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-ink-900">3. Payment inbox &amp; receipts</div>
              <div className="truncate text-xs text-ink-500">Auto-reconcile bank emails &amp; issue receipts</div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-brand-600" />
          </Link>
        </div>

        {/* Building by building */}
        <section className="card overflow-hidden">
          <SectionHeader
            title="Building by building"
            description="Collections against each building's construction stage"
            action={
              <Link href="/milestones" className="btn btn-ghost btn-sm">
                Milestones
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="table-head">
                <tr>
                  <th className="sm:!pl-6">Building</th>
                  <th>Next stage</th>
                  <th className="!text-right">Buyers</th>
                  <th className="w-[220px]">Collected</th>
                  <th className="!text-right">Open</th>
                  <th className="!text-right sm:!pr-6">Late</th>
                </tr>
              </thead>
              <tbody className="stagger-rows">
                {projects.map((p) => (
                  <tr key={p.id} className="row-hover border-t border-ink-200/60 first:border-t-0">
                    <td className="px-5 py-4 sm:pl-6">
                      <Link href={`/milestones?project=${encodeURIComponent(p.id)}`} className="group block whitespace-nowrap">
                        <div className="font-medium text-ink-900 group-hover:underline">{p.name}</div>
                        <div className="text-xs text-ink-500">
                          {p.tower} · {p.location}
                        </div>
                      </Link>
                    </td>
                    <td className="px-5 py-4">
                      {p.activeStage ? (
                        <span className="inline-flex items-center gap-2 text-[13px] text-ink-700">
                          <span className="dot live-dot bg-brand-500 text-brand-500" />
                          {p.activeStage.name}
                        </span>
                      ) : (
                        <span className="text-[13px] text-emerald-700">Complete</span>
                      )}
                    </td>
                    <td className="num px-5 py-4 text-right text-ink-700">{p.contractCount}</td>
                    <td className="px-5 py-4">
                      <div className="mb-1.5 flex items-baseline justify-between gap-3 whitespace-nowrap">
                        <span className="num font-medium text-ink-900">{formatINR(p.collected, { compact: true })}</span>
                        <span className="num text-xs text-ink-400">{p.collectedPct}%</span>
                      </div>
                      <ProgressBar value={p.collectedPct} barClassName="bg-emerald-600" />
                    </td>
                    <td className="num whitespace-nowrap px-5 py-4 text-right font-medium text-ink-900">
                      {p.outstanding > 0 ? formatINR(p.outstanding, { compact: true }) : <span className="text-ink-300">—</span>}
                    </td>
                    <td
                      className={cn(
                        "num whitespace-nowrap px-5 py-4 text-right sm:pr-6",
                        p.overdue > 0 ? "font-medium text-red-600" : "text-ink-300"
                      )}
                    >
                      {p.overdue > 0 ? formatINR(p.overdue, { compact: true }) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Latest bills */}
        <section className="card overflow-hidden">
          <SectionHeader
            title="Latest demand letters"
            description="Most recent payment requests sent to buyers"
            action={
              <Link href="/demands" className="btn btn-ghost btn-sm">
                All demands
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          <ul className="stagger-rows border-t border-ink-200/70">
            {recent.map((d) => {
              const due = dueLabel(d.dueDate, now);
              return (
                <li key={d.id} className="border-t border-ink-200/60 first:border-t-0">
                  <Link
                    href={`/demands?open=${encodeURIComponent(d.id)}`}
                    className="row-hover grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 py-3.5 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_120px_148px] sm:px-6"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-ink-900">
                        {d.buyerName} <span className="ref font-normal text-ink-400">{d.unitNumber}</span>
                      </div>
                      <div className="truncate text-xs text-ink-500">
                        {d.projectName} · {d.milestoneName}
                      </div>
                    </div>
                    <div className="hidden min-w-0 truncate text-[13px] text-ink-500 sm:block">
                      {d.status === "PAID" ? (
                        <span className="ref">{d.paymentRef}</span>
                      ) : (
                        <span className={cn(due.tone === "late" && "font-medium text-red-600")}>{due.text}</span>
                      )}
                    </div>
                    <div className="num whitespace-nowrap text-right text-sm font-semibold text-ink-900">
                      {formatINR(d.totalAmount)}
                    </div>
                    <div className="hidden justify-end sm:flex">
                      <DemandStatusPill status={d.status} />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </>
  );
}
