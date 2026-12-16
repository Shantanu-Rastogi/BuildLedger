"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Landmark, Lock, Mail, MessageCircle, Send } from "lucide-react";
import { ApiError, apiJson } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { formatDateIN, formatINR } from "@/lib/format";
import type { IssuedDemandDTO, MilestoneProjectDTO, StageDTO } from "@/lib/types";
import { Field, FormError } from "@/components/ui/Form";
import { DrawnCheck } from "@/components/ui/Motion";
import { Pill, ScheduleStatusPill } from "@/components/ui/Pills";
import { Segmented } from "@/components/ui/Segmented";
import { SequenceList, playSequence } from "@/components/ui/Sequence";
import { TowerElevation } from "@/components/ui/TowerElevation";
import { useToast } from "@/components/ui/Toast";

interface DispatchResult {
  stageId: string;
  stageName: string;
  nextStageName: string | null;
  count: number;
  total: number;
  dueDate: Date;
  notices: IssuedDemandDTO[];
}

function defaultStage(project: MilestoneProjectDTO | undefined): StageDTO | undefined {
  if (!project) return undefined;
  return (
    project.stages.find((s) => s.status === "IN_PROGRESS") ??
    project.stages.find((s) => s.status === "PENDING") ??
    project.stages[project.stages.length - 1]
  );
}

function latestCertifier(project: MilestoneProjectDTO | undefined): string {
  if (!project) return "";
  const certified = project.stages.filter((s) => s.certifiedBy);
  return certified.length > 0 ? certified[certified.length - 1].certifiedBy ?? "" : "";
}

function Toggle({
  checked,
  onChange,
  icon,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  icon: React.ReactNode;
  label: string;
  hint: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      title={hint}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3 text-left transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "border-ink-900 bg-white shadow-card" : "border-ink-200 bg-ink-25 hover:border-ink-300"
      )}
    >
      <span className={cn("shrink-0 transition-colors", checked ? "text-ink-900" : "text-ink-400")}>{icon}</span>
      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink-900">{label}</span>
      <span
        className={cn(
          "relative h-5 w-9 shrink-0 rounded-full transition-colors duration-300",
          checked ? "bg-ink-900" : "bg-ink-200"
        )}
      >
        <span
          className={cn(
            "absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-300 ease-spring",
            checked && "translate-x-4"
          )}
        />
      </span>
    </button>
  );
}

function channelWord(status: string): string {
  if (status === "SENT") return "sent";
  if (status === "SANDBOX") return "in outbox";
  if (status === "FAILED") return "failed";
  return "off";
}

export function MilestonesWorkspace({
  initialProjects,
  initialProjectId,
  initialStageId,
  defaultDueDays,
  defaultCcBank,
  sandbox,
}: {
  initialProjects: MilestoneProjectDTO[];
  initialProjectId?: string;
  initialStageId?: string;
  defaultDueDays: number;
  defaultCcBank: boolean;
  sandbox: boolean;
}) {
  const toast = useToast();
  const [projects, setProjects] = useState<MilestoneProjectDTO[]>(initialProjects);

  const initial = useMemo(() => {
    const byStage = initialStageId
      ? initialProjects.find((p) => p.stages.some((s) => s.id === initialStageId))
      : undefined;
    // With nothing asked for, open the tower with the most money waiting on its current stage
    // (the same one the "Next step" card on Home points at).
    const queuedNow = (p: MilestoneProjectDTO) =>
      p.stages.find((s) => s.status === "IN_PROGRESS" && s.queuedCount > 0)?.queuedAmount ?? 0;
    const busiest = [...initialProjects].sort((a, b) => queuedNow(b) - queuedNow(a))[0];
    const project =
      byStage ??
      initialProjects.find((p) => p.id === initialProjectId) ??
      (busiest && queuedNow(busiest) > 0 ? busiest : undefined) ??
      initialProjects[0];
    const stage = (byStage && project?.stages.find((s) => s.id === initialStageId)) || defaultStage(project);
    return { projectId: project?.id ?? "", stageId: stage?.id ?? "" };
  }, [initialProjects, initialProjectId, initialStageId]);

  const [projectId, setProjectId] = useState(initial.projectId);
  const [stageId, setStageId] = useState(initial.stageId);

  const project = projects.find((p) => p.id === projectId) ?? projects[0];
  const stage = project?.stages.find((s) => s.id === stageId) ?? defaultStage(project);
  const stageIndex = project && stage ? project.stages.findIndex((s) => s.id === stage.id) : -1;
  const previousStage = project && stageIndex > 0 ? project.stages[stageIndex - 1] : null;
  const nextStage = project && stageIndex >= 0 ? project.stages[stageIndex + 1] ?? null : null;

  const [certifiedBy, setCertifiedBy] = useState(() => latestCertifier(initialProjects.find((p) => p.id === initial.projectId)));
  const [dueInDays, setDueInDays] = useState(defaultDueDays);
  const [sendEmail, setSendEmail] = useState(true);
  const [sendWhatsApp, setSendWhatsApp] = useState(true);
  const [ccBank, setCcBank] = useState(defaultCcBank);

  const [run, setRun] = useState<{ steps: string[]; index: number } | null>(null);
  const [result, setResult] = useState<DispatchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dueDatePreview, setDueDatePreview] = useState<Date | null>(null);

  useEffect(() => {
    setDueDatePreview(new Date(Date.now() + dueInDays * 86_400_000));
  }, [dueInDays]);

  // Each tower has its own engineer, so suggest whoever certified its last stage.
  useEffect(() => {
    setCertifiedBy(latestCertifier(projects.find((p) => p.id === projectId)));
    // Only when the tower changes, not on every data refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  if (!project || !stage) {
    return (
      <div className="card px-6 py-14 text-center text-sm text-ink-500">
        No towers have been set up yet.
      </div>
    );
  }

  const queued = stage.buyers.filter((b) => b.status === "UPCOMING");
  const billed = stage.buyers.filter((b) => b.status !== "UPCOMING");
  const queuedTotal = queued.reduce((sum, b) => sum + b.totalAmount, 0);
  const bankCopies = queued.filter((b) => b.hasBankCc).length;
  const effectiveWhatsApp = sendEmail && sendWhatsApp;
  const effectiveCcBank = sendEmail && ccBank && bankCopies > 0;
  const isRunning = run !== null;
  const showResult = result !== null && result.stageId === stage.id;

  const canCertify =
    !isRunning &&
    certifiedBy.trim().length >= 2 &&
    dueInDays >= 3 &&
    dueInDays <= 60 &&
    (stage.status === "IN_PROGRESS" || (stage.status === "COMPLETED" && queued.length > 0)) &&
    (queued.length === 0 || sendEmail);

  function selectProject(id: string) {
    setProjectId(id);
    setStageId(defaultStage(projects.find((p) => p.id === id))?.id ?? "");
    setResult(null);
    setError(null);
  }

  function selectStage(id: string) {
    setStageId(id);
    setError(null);
  }

  async function certify() {
    if (!canCertify) return;
    setError(null);
    setResult(null);

    const n = queued.length;
    const steps =
      n === 0
        ? [`Certifying ${stage!.name}`]
        : [
            `Certifying ${stage!.name}`,
            `Working out what ${n} buyer${n === 1 ? " owes" : "s owe"}`,
            "Writing the GST demand letters",
            ...(sendEmail
              ? [sandbox ? "Preparing emails (kept in the outbox)" : effectiveCcBank ? "Emailing buyers and their banks" : "Emailing buyers"]
              : []),
            ...(effectiveWhatsApp
              ? [sandbox ? "Preparing WhatsApp messages (kept in the outbox)" : "Sending WhatsApp messages"]
              : []),
          ];

    setRun({ steps, index: 0 });

    interface TriggerResponse {
      dispatchedCount: number;
      totalDemanded: number;
      nextStageName: string | null;
      dispatchedNotices: IssuedDemandDTO[];
    }

    try {
      const task = apiJson<TriggerResponse>(`/api/milestones/${encodeURIComponent(stage!.id)}/trigger`, {
        method: "POST",
        fallbackError: "The stage could not be certified.",
        body: {
          certifiedBy: certifiedBy.trim(),
          dueInDays,
          sendEmail,
          sendWhatsApp: effectiveWhatsApp,
          ccLoanBank: effectiveCcBank,
        },
      });

      const data = await playSequence(steps.length, (index) => setRun({ steps, index }), task);

      const refreshed = await apiJson<{ projects?: MilestoneProjectDTO[] }>("/api/milestones");
      if (refreshed.projects) setProjects(refreshed.projects);

      setResult({
        stageId: stage!.id,
        stageName: stage!.name,
        nextStageName: data.nextStageName,
        count: data.dispatchedCount,
        total: data.totalDemanded,
        dueDate: new Date(Date.now() + dueInDays * 86_400_000),
        notices: data.dispatchedNotices ?? [],
      });
      toast({
        title: `${stage!.name} certified`,
        description:
          data.dispatchedCount > 0
            ? `${data.dispatchedCount} buyer${data.dispatchedCount === 1 ? "" : "s"} billed ${formatINR(data.totalDemanded, { compact: true })}.`
            : "No buyers were waiting on this stage.",
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The stage could not be certified.");
    } finally {
      setRun(null);
    }
  }

  return (
    <div className="stagger space-y-6">
      {projects.length > 1 && (
        <Segmented
          ariaLabel="Tower"
          value={project.id}
          onChange={selectProject}
          options={projects.map((p) => ({ value: p.id, label: `${p.name} · ${p.tower}` }))}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* ------------------------------------------------ The tower */}
        <section className="card p-5 sm:p-6 lg:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold tracking-tight text-ink-900">
                {project.name}, {project.tower}
              </h2>
              <p className="mt-0.5 truncate text-[13px] text-ink-500">
                {project.location} · {project.contractCount} buyer{project.contractCount === 1 ? "" : "s"} · RERA{" "}
                <span className="ref">{project.reraNumber}</span>
              </p>
            </div>
          </div>

          <div className="mx-auto mt-2 w-full max-w-[250px]">
            <TowerElevation
              key={project.id}
              stages={project.stages}
              selectedId={stage.id}
              onSelect={selectStage}
            />
          </div>

          <div className="mb-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-ink-500">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-ink-900" />
              Built
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[3px] border border-dashed border-brand-500 bg-brand-50" />
              Building now
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[3px] border border-dashed border-ink-300" />
              Not started
            </span>
          </div>

          <ol className="-mx-2 border-t border-ink-200/70 pt-3">
            {project.stages.map((s, index) => {
              const selected = s.id === stage.id;
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => selectStage(s.id)}
                    aria-current={selected ? "true" : undefined}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors duration-200",
                      selected ? "bg-ink-100" : "hover:bg-ink-50"
                    )}
                  >
                    <span className="ref w-5 shrink-0 text-xs text-ink-400">{String(index + 1).padStart(2, "0")}</span>
                    <span
                      className={cn(
                        "dot",
                        s.status === "COMPLETED" && "bg-ink-900",
                        s.status === "IN_PROGRESS" && "live-dot bg-brand-500 text-brand-500",
                        s.status === "PENDING" && "bg-ink-200"
                      )}
                    />
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate text-[13px]",
                        selected ? "font-medium text-ink-900" : s.status === "PENDING" ? "text-ink-500" : "text-ink-800"
                      )}
                    >
                      {s.name}
                    </span>
                    {s.queuedCount > 0 && s.status !== "PENDING" && (
                      <span className="num shrink-0 text-xs font-medium text-brand-700">{s.queuedCount} to bill</span>
                    )}
                    <span className="num w-9 shrink-0 text-right text-xs text-ink-400">{s.percent}%</span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-center text-xs text-ink-400">
            The taller the band, the bigger its share of the agreement value.
          </p>
        </section>

        {/* ------------------------------------------- The selected stage */}
        <section className="card flex flex-col overflow-hidden lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-ink-200/70 p-5 sm:p-6">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <span className="ref text-xs text-ink-400">{stage.code}</span>
                {stage.status === "COMPLETED" && (
                  <Pill tone="neutral" dot={false} className="!bg-ink-900 !text-white">
                    <Check className="h-3 w-3" strokeWidth={3} />
                    Built
                  </Pill>
                )}
                {stage.status === "IN_PROGRESS" && <Pill tone="brand">Building now</Pill>}
                {stage.status === "PENDING" && <Pill tone="neutral">Not started</Pill>}
              </div>
              <h2 className="mt-2 font-display text-[32px] leading-[1.1] text-ink-900">{stage.name}</h2>
              <p className="mt-1.5 text-[13px] text-ink-500">
                {stage.percent}% of each buyer&apos;s agreement value
                {stage.completedAt && (
                  <>
                    {" "}
                    · certified {formatDateIN(stage.completedAt)}
                    {stage.certifiedBy ? ` by ${stage.certifiedBy}` : ""}
                  </>
                )}
              </p>
            </div>
            {queued.length > 0 && stage.status !== "PENDING" && !showResult && (
              <div className="shrink-0 text-right">
                <div className="text-xs text-ink-500">To be billed</div>
                <div className="num mt-0.5 text-[26px] font-semibold leading-tight tracking-tight text-ink-900">
                  {formatINR(queuedTotal, { compact: true })}
                </div>
                <div className="text-xs text-ink-400">incl. GST</div>
              </div>
            )}
          </div>

          <div className="flex-1 p-5 sm:p-6">
            {/* While the request runs: a visible checklist of what is happening */}
            {isRunning && run && (
              <div className="animate-pop grid min-h-[320px] place-items-center">
                <div className="w-full max-w-sm">
                  <div className="eyebrow mb-4">Working</div>
                  <SequenceList steps={run.steps} activeIndex={run.index} />
                </div>
              </div>
            )}

            {/* After success */}
            {!isRunning && showResult && result && (
              <div className="animate-pop">
                <div className="flex items-center gap-4">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-emerald-600 text-white shadow-lift">
                    <DrawnCheck size={24} delay={150} />
                  </span>
                  <div>
                    <div className="font-display text-[28px] leading-tight text-ink-900">
                      {result.count > 0
                        ? `${result.count} buyer${result.count === 1 ? "" : "s"} billed`
                        : "Stage certified"}
                    </div>
                    <div className="num mt-0.5 text-sm text-ink-500">
                      {result.count > 0
                        ? `${formatINR(result.total)} including GST · due ${formatDateIN(result.dueDate)}`
                        : "No buyers were waiting on this stage."}
                    </div>
                  </div>
                </div>

                {result.notices.length > 0 && (
                  <ul className="stagger-rows mt-6 overflow-hidden rounded-2xl border border-ink-200/80">
                    {result.notices.map((n) => (
                      <li key={n.id} className="border-t border-ink-200/60 first:border-t-0">
                        <Link
                          href={`/demands?open=${encodeURIComponent(n.id)}`}
                          className="row-hover flex items-center justify-between gap-4 px-4 py-3"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-ink-900">
                              {n.buyerName} <span className="ref font-normal text-ink-400">{n.unitNumber}</span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-500">
                              <span className="ref">{n.demandNumber}</span>
                              <span className="flex items-center gap-1">
                                <Mail className="h-3 w-3" /> {channelWord(n.emailStatus)}
                              </span>
                              <span className="flex items-center gap-1">
                                <MessageCircle className="h-3 w-3" /> {channelWord(n.whatsappStatus)}
                              </span>
                              {n.bankCcStatus !== "SKIPPED" && (
                                <span className="flex items-center gap-1">
                                  <Landmark className="h-3 w-3" /> bank in CC
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="num shrink-0 text-sm font-semibold text-ink-900">{formatINR(n.totalAmount)}</div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}

                {sandbox && result.count > 0 && (
                  <p className="mt-4 text-xs leading-relaxed text-ink-500">
                    Outbox mode: letters are saved in Demands until email and WhatsApp keys are connected in Settings.
                  </p>
                )}

                <div className="mt-6 flex flex-wrap gap-2.5">
                  <Link
                    href={result.notices[0] ? `/demands?open=${encodeURIComponent(result.notices[0].id)}` : "/demands"}
                    className="btn btn-primary group"
                  >
                    See what buyers get
                    <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
                  </Link>
                  {nextStage && (
                    <button type="button" className="btn btn-secondary" onClick={() => { setResult(null); selectStage(nextStage.id); }}>
                      Next: {nextStage.name}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Not started yet */}
            {!isRunning && !showResult && stage.status === "PENDING" && (
              <div>
                <div className="well flex items-start gap-3 px-4 py-3.5 text-sm text-ink-600">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" />
                  <span>
                    This stage opens once{" "}
                    <button
                      type="button"
                      className="cursor-pointer font-medium text-ink-900 underline decoration-ink-300 underline-offset-2 hover:decoration-ink-900"
                      onClick={() => previousStage && selectStage(previousStage.id)}
                    >
                      {previousStage?.name ?? "the earlier stage"}
                    </button>{" "}
                    has been certified.
                  </span>
                </div>
                <BuyerList
                  title={`Who will be billed (${queued.length})`}
                  empty="No buyers are on this tower yet."
                  rows={queued.map((b) => ({
                    key: b.scheduleItemId,
                    primary: b.buyerName,
                    unit: b.unitNumber,
                    secondary: b.loanBankName || "Self-funded",
                    amount: b.totalAmount,
                  }))}
                  total={queuedTotal}
                />
              </div>
            )}

            {/* Built, and everyone has been billed */}
            {!isRunning && !showResult && stage.status === "COMPLETED" && queued.length === 0 && (
              <div>
                <BuyerList
                  title={`Demand letters sent (${billed.length})`}
                  empty="No buyers were on this tower when the stage was certified."
                  rows={billed.map((b) => ({
                    key: b.scheduleItemId,
                    primary: b.buyerName,
                    unit: b.unitNumber,
                    secondary: b.loanBankName || "Self-funded",
                    amount: b.totalAmount,
                    trailing: <ScheduleStatusPill status={b.status} />,
                  }))}
                  total={billed.reduce((sum, b) => sum + b.totalAmount, 0)}
                  flush
                />
                <Link href="/demands" className="btn btn-secondary mt-5">
                  Open in Demands
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            )}

            {/* Ready to certify (or built, with late-joining buyers still to bill) */}
            {!isRunning &&
              !showResult &&
              (stage.status === "IN_PROGRESS" || (stage.status === "COMPLETED" && queued.length > 0)) && (
                <div>
                  {stage.status === "COMPLETED" && (
                    <div className="well mb-5 px-4 py-3 text-[13px] text-ink-600">
                      This stage is already built. {queued.length} buyer{queued.length === 1 ? " has" : "s have"} not been
                      billed for it yet.
                    </div>
                  )}

                  <BuyerList
                    title={
                      queued.length > 0
                        ? `Who gets a demand letter (${queued.length})`
                        : "No buyers are waiting on this stage"
                    }
                    empty="You can still certify the stage. Buyers added later can be billed from here."
                    rows={queued.map((b) => ({
                      key: b.scheduleItemId,
                      primary: b.buyerName,
                      unit: b.unitNumber,
                      secondary: `${b.loanBankName || "Self-funded"}${b.hasBankCc ? " · bank is copied" : ""}`,
                      amount: b.totalAmount,
                    }))}
                    total={queuedTotal}
                    flush
                  />

                  <div className="mt-6 grid gap-4 sm:grid-cols-[1fr_150px]">
                    <Field label="Certified by">
                      <input
                        className="input"
                        value={certifiedBy}
                        onChange={(e) => setCertifiedBy(e.target.value)}
                        placeholder="Engineer or architect who signed off"
                      />
                    </Field>
                    <Field label="Payment due in">
                      <div className="relative">
                        <input
                          className="input num pr-12"
                          type="number"
                          min={3}
                          max={60}
                          value={dueInDays}
                          onChange={(e) => setDueInDays(Number(e.target.value))}
                        />
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-ink-400">
                          days
                        </span>
                      </div>
                    </Field>
                  </div>

                  {queued.length > 0 && (
                    <div className="mt-4">
                      <div className="field-label">Send by</div>
                      <div className="grid gap-2.5 sm:grid-cols-3">
                        <Toggle
                          checked={sendEmail}
                          onChange={setSendEmail}
                          icon={<Mail className="h-4 w-4" />}
                          label="Email"
                          hint="An email with the GST demand letter attached"
                        />
                        <Toggle
                          checked={sendWhatsApp && sendEmail}
                          onChange={setSendWhatsApp}
                          disabled={!sendEmail}
                          icon={<MessageCircle className="h-4 w-4" />}
                          label="WhatsApp"
                          hint={
                            sendEmail
                              ? "A short WhatsApp message with the amount and due date"
                              : "The WhatsApp message points to the emailed letter, so email must be on"
                          }
                        />
                        <Toggle
                          checked={ccBank && sendEmail}
                          onChange={setCcBank}
                          disabled={!sendEmail || bankCopies === 0}
                          icon={<Landmark className="h-4 w-4" />}
                          label="Bank copy"
                          hint={
                            bankCopies > 0
                              ? `Copy the email to ${bankCopies} home-loan desk${bankCopies === 1 ? "" : "s"}`
                              : "No bank email addresses are on file for these buyers"
                          }
                        />
                      </div>
                    </div>
                  )}

                  <FormError message={error} className="mt-4" />

                  <button
                    type="button"
                    disabled={!canCertify}
                    onClick={() => void certify()}
                    className="btn btn-brand btn-lg sheen mt-6 w-full"
                  >
                    <Send className="h-4 w-4" />
                    {queued.length > 0
                      ? `${stage.status === "COMPLETED" ? "Bill" : "Certify and bill"} ${queued.length} buyer${queued.length === 1 ? "" : "s"}`
                      : "Certify this stage"}
                  </button>
                  <p className="mt-3 text-center text-xs leading-relaxed text-ink-500">
                    {queued.length > 0 ? (
                      <>
                        <span className="num">{formatINR(queuedTotal)}</span> in total
                        {dueDatePreview ? `, due by ${formatDateIN(dueDatePreview)}` : `, due in ${dueInDays} days`}.{" "}
                      </>
                    ) : null}
                    {sandbox
                      ? "Outbox mode: connect email & WhatsApp keys in Settings to deliver live."
                      : "Letters are delivered to buyers immediately."}
                  </p>
                </div>
              )}
          </div>
        </section>
      </div>
    </div>
  );
}

function BuyerList({
  title,
  rows,
  total,
  empty,
  flush = false,
}: {
  title: string;
  rows: Array<{
    key: string;
    primary: string;
    unit: string;
    secondary: string;
    amount: number;
    trailing?: React.ReactNode;
  }>;
  total: number;
  empty: string;
  flush?: boolean;
}) {
  return (
    <div className={cn(!flush && "mt-5")}>
      <div className="eyebrow mb-3">{title}</div>
      {rows.length === 0 ? (
        <div className="well px-4 py-3.5 text-[13px] text-ink-500">{empty}</div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-ink-200/80">
          <ul className="stagger-rows">
            {rows.map((row) => (
              <li
                key={row.key}
                className="flex items-center justify-between gap-4 border-t border-ink-200/60 px-4 py-3 first:border-t-0"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="ref shrink-0 rounded-md bg-ink-100 px-2 py-1 text-xs font-medium text-ink-700">
                    {row.unit}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-ink-900">{row.primary}</div>
                    <div className="truncate text-xs text-ink-500">{row.secondary}</div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {row.trailing}
                  <span className="num text-sm font-semibold text-ink-900">{formatINR(row.amount)}</span>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between gap-4 border-t border-ink-200/80 bg-ink-25 px-4 py-2.5 text-[13px]">
            <span className="text-ink-500">Total including GST</span>
            <span className="num font-semibold text-ink-900">{formatINR(total)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
