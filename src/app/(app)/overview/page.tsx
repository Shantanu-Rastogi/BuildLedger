import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, FileUp, Layers, MailCheck, MinusCircle } from "lucide-react";
import { requirePageRole } from "@/lib/auth";
import { getState } from "@/lib/prisma";
import {
  computeMonthCollected,
  computeNextAction,
  computePortfolio,
  computeProjectSummaries,
} from "@/lib/metrics";
import { buildDemandDTOs, buildInventoryDTOs, buildMaterialRequestDTOs } from "@/lib/view-models";
import { firstName, formatINR, greeting } from "@/lib/format";
import { cn } from "@/lib/cn";
import { PageHeader, SectionHeader } from "@/components/ui/PageHeader";
import { CountUp, ProgressBar, Ring } from "@/components/ui/Motion";
import { CollectionsSpectrum } from "@/components/ui/Charts";
import { OpenDemandsList, StockAttentionList } from "@/components/dashboard/Blocks";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Home" };

export default async function OwnerHomePage() {
  const user = await requirePageRole(["ADMIN"]);

  const state = getState();
  const now = new Date();
  const portfolio = computePortfolio(state, now);
  const projects = computeProjectSummaries(state, now);
  const nextAction = computeNextAction(state, now);
  const receivedThisMonth = computeMonthCollected(state, now);
  const demands = buildDemandDTOs(state, now);
  const inventory = buildInventoryDTOs(state);
  const pendingRequests = buildMaterialRequestDTOs(state).filter((r) => r.status === "PENDING");
  const pendingRequestsValue = pendingRequests.reduce((sum, r) => sum + r.estimatedCost, 0);

  const openDemandCount = demands.filter((d) => d.status !== "PAID").length;
  const openDemandTotal = portfolio.awaiting + portfolio.overdue;
  const stockAlerts = inventory.filter((i) => i.status !== "OPTIMAL").length;
  const today = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long" }).format(now);

  return (
    <>
      <PageHeader
        eyebrow={today}
        title={
          <>
            {greeting(now)}, <span className="italic">{firstName(user.name)}</span>
          </>
        }
        subtitle="Your collections, next billing step, and site stock — kept simple."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/inventory?action=use" className="btn btn-secondary">
              <MinusCircle className="h-4 w-4 text-brand-600" />
              Record material used
            </Link>
            <Link href="/contracts?upload=1" className="btn btn-brand">
              <FileUp className="h-4 w-4" />
              Upload a contract
            </Link>
          </div>
        }
      />

      <div className="stagger space-y-6">
        {/* ------------------------------------ Simple 3-step quick actions */}
        <section>
          <div className="mb-3 px-1">
            <h2 className="text-[15px] font-semibold tracking-tight text-ink-900">What would you like to do?</h2>
            <p className="mt-0.5 text-[13px] text-ink-500">Three simple steps from buyer contract to cash in bank.</p>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {/* Step 1 */}
            <Link href="/contracts?upload=1" className="card card-hover group flex flex-col p-5">
              <div className="flex items-center justify-between">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-600 transition-colors group-hover:bg-brand-500 group-hover:text-white">
                  <FileUp className="h-4 w-4" />
                </span>
                <span className="rounded-full bg-ink-50 px-2.5 py-0.5 text-[11px] font-semibold text-ink-500">
                  Step 1
                </span>
              </div>
              <div className="mt-4 text-[15px] font-semibold text-ink-900">Upload a buyer contract</div>
              <p className="mt-1 text-[13px] leading-relaxed text-ink-500">
                Drop any sale agreement PDF. We read the buyer, flat, bank, and payment plan for you.
              </p>
              <div className="mt-auto flex items-center gap-1.5 pt-4 text-[13px] font-medium text-brand-600">
                Upload PDF
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>

            {/* Step 2 */}
            <Link
              href={nextAction ? `/milestones?stage=${encodeURIComponent(nextAction.milestoneId)}` : "/milestones"}
              className="card card-hover group flex flex-col border-brand-200/80 bg-gradient-to-b from-white to-brand-50/30 p-5"
            >
              <div className="flex items-center justify-between">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500 text-white shadow-glow">
                  <Layers className="h-4 w-4" />
                </span>
                <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-[11px] font-semibold text-brand-700">
                  Step 2 · Ready next
                </span>
              </div>
              <div className="mt-4 text-[15px] font-semibold text-ink-900">
                {nextAction ? `Bill ${nextAction.milestoneName}` : "Mark a floor finished"}
              </div>
              <p className="mt-1 text-[13px] leading-relaxed text-ink-600">
                {nextAction ? (
                  <>
                    On <strong>{nextAction.projectName} {nextAction.tower}</strong> — bills {nextAction.buyers} buyer
                    {nextAction.buyers === 1 ? "" : "s"} (
                    <span className="num font-medium text-ink-900">{formatINR(nextAction.amount, { compact: true })}</span>)
                    by email &amp; WhatsApp.
                  </>
                ) : (
                  "Mark any completed construction stage to send bills to every buyer automatically."
                )}
              </p>
              <div className="mt-auto flex items-center gap-1.5 pt-4 text-[13px] font-medium text-brand-600">
                Mark stage finished
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>

            {/* Step 3 */}
            <Link href="/demands?view=inbox" className="card card-hover group flex flex-col p-5">
              <div className="flex items-center justify-between">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700 transition-colors group-hover:bg-emerald-600 group-hover:text-white">
                  <MailCheck className="h-4 w-4" />
                </span>
                <span className="rounded-full bg-ink-50 px-2.5 py-0.5 text-[11px] font-semibold text-ink-500">
                  Step 3
                </span>
              </div>
              <div className="mt-4 text-[15px] font-semibold text-ink-900">Check payments &amp; bank emails</div>
              <p className="mt-1 text-[13px] leading-relaxed text-ink-500">
                {openDemandCount > 0 ? (
                  <>
                    <strong className="num text-ink-800">{openDemandCount} bill{openDemandCount === 1 ? "" : "s"}</strong>{" "}
                    open ({formatINR(openDemandTotal, { compact: true })}). Forward bank credit alerts to auto-mark paid.
                  </>
                ) : (
                  "Every bill is paid in full. Open receipts or check the payment inbox anytime."
                )}
              </p>
              <div className="mt-auto flex items-center gap-1.5 pt-4 text-[13px] font-medium text-brand-600">
                Open payment inbox
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>
          </div>
        </section>

        {/* ------------------------------------ Single calm Money overview */}
        <section className="card p-6 sm:p-7">
          <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr] lg:items-center">
            <div>
              <div className="flex items-start justify-between gap-6">
                <div className="min-w-0">
                  <div className="eyebrow">Money collected so far</div>
                  <div className="mt-2.5 text-[40px] font-semibold leading-none tracking-[-0.02em] text-ink-900 sm:text-[44px]">
                    <CountUp value={portfolio.collected} format="inr-compact" />
                  </div>
                  <p className="mt-2.5 text-sm text-ink-500">
                    out of{" "}
                    <span className="num font-medium text-ink-900">
                      {formatINR(portfolio.scheduledTotal, { compact: true })}
                    </span>{" "}
                    across {portfolio.contractCount} buyers in {portfolio.projectCount} buildings (incl. GST).
                  </p>
                </div>
                <Ring value={portfolio.collectedPct} size={80} stroke={8}>
                  <span className="num text-[16px] font-semibold text-ink-900">
                    <CountUp value={portfolio.collectedPct} format="pct" />
                  </span>
                </Ring>
              </div>
              <CollectionsSpectrum metrics={portfolio} className="mt-6" />
            </div>

            <div className="grid gap-3 border-t border-ink-200/70 pt-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
              <div className="flex items-baseline justify-between gap-3 rounded-xl bg-ink-25 px-4 py-3">
                <div>
                  <div className="text-xs text-ink-500">Received this month</div>
                  <div className="text-[11px] text-ink-400">Bank transfers recorded</div>
                </div>
                <div className="num text-lg font-semibold text-emerald-700">
                  {formatINR(receivedThisMonth, { compact: true })}
                </div>
              </div>
              <div className="flex items-baseline justify-between gap-3 rounded-xl bg-ink-25 px-4 py-3">
                <div>
                  <div className="text-xs text-ink-500">Waiting for payment</div>
                  <div className="text-[11px] text-ink-400">
                    {portfolio.awaitingCount} bill{portfolio.awaitingCount === 1 ? "" : "s"} within due date
                  </div>
                </div>
                <div className="num text-lg font-semibold text-amber-700">
                  {formatINR(portfolio.awaiting, { compact: true })}
                </div>
              </div>
              <div className="flex items-baseline justify-between gap-3 rounded-xl bg-ink-25 px-4 py-3">
                <div>
                  <div className="text-xs text-ink-500">Late / overdue</div>
                  <div className="text-[11px] text-ink-400">
                    {portfolio.overdueCount > 0
                      ? `${portfolio.overdueCount} buyer${portfolio.overdueCount === 1 ? "" : "s"} past due date`
                      : "Nobody is late"}
                  </div>
                </div>
                <div className={cn("num text-lg font-semibold", portfolio.overdue > 0 ? "text-red-600" : "text-ink-400")}>
                  {formatINR(portfolio.overdue, { compact: true })}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------------ Needs attention today */}
        <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
          <section className="card overflow-hidden">
            <SectionHeader
              title="Buyers who need to pay"
              description={`${openDemandCount} open bill${openDemandCount === 1 ? "" : "s"}`}
              action={
                <Link href="/demands" className="btn btn-ghost btn-sm">
                  View all
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              }
            />
            <div className="border-t border-ink-200/70">
              <OpenDemandsList demands={demands} />
            </div>
          </section>

          <section className="card overflow-hidden">
            <SectionHeader
              title="Site materials needing attention"
              description={`${stockAlerts} material${stockAlerts === 1 ? "" : "s"} low, finished or full`}
              action={
                <Link href="/inventory" className="btn btn-ghost btn-sm">
                  Open inventory
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              }
            />
            <div className="border-t border-ink-200/70">
              {pendingRequests.length > 0 && (
                <Link
                  href="/inventory?view=requests"
                  className="flex items-center justify-between gap-3 border-b border-brand-200/70 bg-brand-50/70 px-5 py-3 text-[13px] transition hover:bg-brand-50 sm:px-6"
                >
                  <span className="text-ink-800">
                    <span className="font-semibold text-brand-700">
                      {pendingRequests.length} stock order request{pendingRequests.length === 1 ? "" : "s"}
                    </span>{" "}
                    waiting for your approval ({formatINR(pendingRequestsValue, { compact: true })})
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-medium text-brand-700">
                    Review
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </span>
                </Link>
              )}
              <StockAttentionList items={inventory} />
            </div>
          </section>
        </div>

        {/* ------------------------------------ Simple buildings summary */}
        <section>
          <div className="mb-3 flex items-end justify-between gap-4 px-1">
            <div>
              <h2 className="text-[15px] font-semibold tracking-tight text-ink-900">Your buildings</h2>
              <p className="mt-0.5 text-[13px] text-ink-500">Click any building to view floors and send stage bills.</p>
            </div>
            <Link href="/milestones" className="btn btn-ghost btn-sm shrink-0">
              All milestones
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {projects.map((p) => (
              <Link key={p.id} href={`/milestones?project=${encodeURIComponent(p.id)}`} className="card card-hover group p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[15px] font-semibold text-ink-900">{p.name}</div>
                    <div className="truncate text-xs text-ink-500">
                      {p.tower} · {p.contractCount} buyer{p.contractCount === 1 ? "" : "s"}
                    </div>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-ink-300 transition group-hover:text-brand-600" />
                </div>
                <div className="mt-4">
                  <div className="mb-1.5 flex items-baseline justify-between text-xs">
                    <span className="text-ink-500">
                      {p.completedStages} of {p.totalStages} stages done
                    </span>
                    <span className="num font-semibold text-ink-900">
                      {formatINR(p.collected, { compact: true })} ({p.collectedPct}%)
                    </span>
                  </div>
                  <ProgressBar value={p.collectedPct} barClassName="bg-emerald-600" />
                </div>
                <div className="mt-3.5 flex items-center gap-2 text-xs text-ink-600">
                  <span className={cn("dot", p.activeStage ? "live-dot bg-brand-500 text-brand-500" : "bg-emerald-500")} />
                  <span className="truncate">
                    {p.activeStage ? `Next: ${p.activeStage.name}` : "All stages complete"}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
