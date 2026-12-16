import { deriveScheduleStatus } from "./status";
import { stageRef } from "./view-models";
import type { DatabaseState } from "./records";
import type {
  NextAction,
  PortfolioMetrics,
  ProjectSummary,
} from "./types";

interface Buckets {
  scheduledTotal: number;
  collected: number;
  awaiting: number;
  overdue: number;
  upcoming: number;
  awaitingCount: number;
  overdueCount: number;
}

function emptyBuckets(): Buckets {
  return {
    scheduledTotal: 0,
    collected: 0,
    awaiting: 0,
    overdue: 0,
    upcoming: 0,
    awaitingCount: 0,
    overdueCount: 0,
  };
}

/** Splits every payment-schedule row of the given contracts into collected / awaiting / overdue / upcoming. */
function bucketSchedule(state: DatabaseState, contractIds: Set<string>, now: Date): Buckets {
  const b = emptyBuckets();
  for (const item of state.paymentScheduleItems) {
    if (!contractIds.has(item.contractId)) continue;
    const status = deriveScheduleStatus(item, now);
    const outstanding = Math.max(0, item.totalAmount - item.paidAmount);
    b.scheduledTotal += item.totalAmount;
    b.collected += item.paidAmount;
    if (status === "UPCOMING") {
      b.upcoming += outstanding;
    } else if (status === "OVERDUE") {
      b.overdue += outstanding;
      b.overdueCount += 1;
    } else if (status === "DEMANDED" || status === "PARTIAL") {
      b.awaiting += outstanding;
      b.awaitingCount += 1;
    }
  }
  return b;
}

function activeContractIds(state: DatabaseState, projectId?: string): Set<string> {
  return new Set(
    state.contracts
      .filter((c) => c.status === "ACTIVE" && (projectId === undefined || c.projectId === projectId))
      .map((c) => c.id)
  );
}

export function computePortfolio(state: DatabaseState, now: Date = new Date()): PortfolioMetrics {
  const ids = activeContractIds(state);
  const b = bucketSchedule(state, ids, now);
  const bookValue = state.contracts
    .filter((c) => ids.has(c.id))
    .reduce((sum, c) => sum + c.totalContractValue, 0);

  return {
    contractCount: ids.size,
    projectCount: state.projects.length,
    bookValue,
    scheduledTotal: b.scheduledTotal,
    collected: b.collected,
    awaiting: b.awaiting,
    overdue: b.overdue,
    upcoming: b.upcoming,
    awaitingCount: b.awaitingCount,
    overdueCount: b.overdueCount,
    collectedPct: b.scheduledTotal > 0 ? Math.round((b.collected / b.scheduledTotal) * 100) : 0,
  };
}

/** Total money collected during the current calendar month. */
export function computeMonthCollected(state: DatabaseState, now: Date = new Date()): number {
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return state.paymentScheduleItems
    .filter((s) => s.paidAt && s.paidAt >= start && s.paidAt < end)
    .reduce((sum, s) => sum + s.paidAmount, 0);
}

export function computeProjectSummaries(state: DatabaseState, now: Date = new Date()): ProjectSummary[] {
  return [...state.projects]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((p) => {
      const stages = state.milestones
        .filter((m) => m.projectId === p.id)
        .sort((a, b) => a.orderIndex - b.orderIndex);
      const ids = activeContractIds(state, p.id);
      const b = bucketSchedule(state, ids, now);
      const active = stages.find((m) => m.status === "IN_PROGRESS") ?? null;
      const completed = stages.filter((m) => m.status === "COMPLETED");

      let queuedBuyers = 0;
      let queuedAmount = 0;
      if (active) {
        for (const item of state.paymentScheduleItems) {
          if (item.milestoneId === active.id && item.status === "UPCOMING" && ids.has(item.contractId)) {
            queuedBuyers += 1;
            queuedAmount += item.totalAmount;
          }
        }
      }

      return {
        id: p.id,
        code: p.code,
        name: p.name,
        tower: p.tower,
        location: p.location,
        reraNumber: p.reraNumber,
        contractCount: ids.size,
        stages: stages.map(stageRef),
        completedStages: completed.length,
        totalStages: stages.length,
        billedPct: Math.round(completed.reduce((sum, m) => sum + m.defaultPercent, 0)),
        activeStage: active ? stageRef(active) : null,
        bookValue: state.contracts
          .filter((c) => ids.has(c.id))
          .reduce((sum, c) => sum + c.totalContractValue, 0),
        scheduledTotal: b.scheduledTotal,
        collected: b.collected,
        outstanding: b.awaiting + b.overdue,
        overdue: b.overdue,
        collectedPct: b.scheduledTotal > 0 ? Math.round((b.collected / b.scheduledTotal) * 100) : 0,
        queuedBuyers,
        queuedAmount,
      };
    });
}

/** The single most valuable thing finance can do next: the in-progress stage with the most money waiting behind it. */
export function computeNextAction(state: DatabaseState, now: Date = new Date()): NextAction | null {
  const candidates = computeProjectSummaries(state, now)
    .filter((p) => p.activeStage && p.queuedBuyers > 0)
    .sort((a, b) => b.queuedAmount - a.queuedAmount);
  const top = candidates[0];
  if (!top || !top.activeStage) return null;
  return {
    projectId: top.id,
    projectName: top.name,
    tower: top.tower,
    milestoneId: top.activeStage.id,
    milestoneCode: top.activeStage.code,
    milestoneName: top.activeStage.name,
    percent: top.activeStage.percent,
    buyers: top.queuedBuyers,
    amount: top.queuedAmount,
  };
}
