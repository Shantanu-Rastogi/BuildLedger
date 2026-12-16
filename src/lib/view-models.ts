import {
  DEFAULT_LATE_INTEREST_RATE_PCT,
  computeOverdueInterest,
  computeTdsForDemand,
  receiptNumberFor,
} from "./compliance";
import { toPaymentEmailDTO } from "./payment-mail-parser";
import { deriveDemandStatus, deriveScheduleStatus } from "./status";
import type {
  DatabaseState,
  MilestoneRecord,
  PaymentScheduleItemRecord,
} from "./records";
import type {
  ActivityDTO,
  AdminProjectDTO,
  ContractDTO,
  DemandDTO,
  InventoryItemDTO,
  InventoryUsageEntryDTO,
  MaterialRequestDTO,
  MaterialRequestStatus,
  MilestoneProjectDTO,
  NotificationDTO,
  PaymentEmailDTO,
  ProjectOptionDTO,
  ScheduleItemDTO,
  SiteOptionDTO,
  StageBuyerDTO,
  StageRefDTO,
  StageStatus,
  StockStatus,
  TdsStatus,
} from "./types";

function iso(date: Date | null | undefined): string | null {
  return date ? date.toISOString() : null;
}

function asStageStatus(value: string): StageStatus {
  return value === "COMPLETED" || value === "IN_PROGRESS" ? value : "PENDING";
}

function asStockStatus(value: string): StockStatus {
  return value === "OUT_OF_STOCK" || value === "LOW_STOCK" || value === "OVERFULL" ? value : "OPTIMAL";
}

function asRequestStatus(value: string): MaterialRequestStatus {
  return value === "APPROVED" || value === "DECLINED" || value === "DELIVERED" ? value : "PENDING";
}

function asTdsStatus(value: string | null | undefined, applicable: boolean): TdsStatus {
  if (!applicable) return "NOT_APPLICABLE";
  return value === "VERIFIED" ? "VERIFIED" : "PENDING";
}

function groupBy<T>(rows: T[], key: (row: T) => string | null): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    if (k === null) continue;
    const list = map.get(k);
    if (list) list.push(row);
    else map.set(k, [row]);
  }
  return map;
}

export function stageRef(m: MilestoneRecord): StageRefDTO {
  return {
    id: m.id,
    orderIndex: m.orderIndex,
    code: m.code,
    name: m.name,
    percent: m.defaultPercent,
    status: asStageStatus(m.status),
  };
}

function scheduleItemDTO(
  s: PaymentScheduleItemRecord,
  milestone: MilestoneRecord | undefined,
  now: Date
): ScheduleItemDTO {
  return {
    id: s.id,
    stageOrder: s.stageOrder,
    stageName: s.stageName,
    percentage: s.percentage,
    baseAmount: s.baseAmount,
    gstAmount: s.gstAmount,
    totalAmount: s.totalAmount,
    status: deriveScheduleStatus(s, now),
    dueDate: iso(s.dueDate),
    paidAmount: s.paidAmount,
    paidAt: iso(s.paidAt),
    paymentRef: s.paymentRef,
    milestoneId: s.milestoneId,
    milestoneCode: milestone?.code ?? null,
    milestoneStatus: milestone ? asStageStatus(milestone.status) : null,
  };
}

export function buildContractDTOs(state: DatabaseState, now: Date = new Date()): ContractDTO[] {
  const projectById = new Map(state.projects.map((p) => [p.id, p]));
  const milestoneById = new Map(state.milestones.map((m) => [m.id, m]));
  const itemsByContract = groupBy(state.paymentScheduleItems, (s) => s.contractId);

  return [...state.contracts]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map((c) => {
      const project = projectById.get(c.projectId);
      const schedule = [...(itemsByContract.get(c.id) ?? [])]
        .sort((a, b) => a.stageOrder - b.stageOrder)
        .map((s) => scheduleItemDTO(s, s.milestoneId ? milestoneById.get(s.milestoneId) : undefined, now));

      const scheduledTotal = schedule.reduce((sum, s) => sum + s.totalAmount, 0);
      const collected = schedule.reduce((sum, s) => sum + s.paidAmount, 0);
      const outstanding = schedule
        .filter((s) => s.status === "DEMANDED" || s.status === "PARTIAL" || s.status === "OVERDUE")
        .reduce((sum, s) => sum + Math.max(0, s.totalAmount - s.paidAmount), 0);
      const overdue = schedule
        .filter((s) => s.status === "OVERDUE")
        .reduce((sum, s) => sum + Math.max(0, s.totalAmount - s.paidAmount), 0);

      return {
        id: c.id,
        contractNumber: c.contractNumber,
        projectId: c.projectId,
        projectName: project?.name ?? "Unknown project",
        tower: project?.tower ?? "",
        unitNumber: c.unitNumber,
        floorNumber: c.floorNumber,
        carpetAreaSqFt: c.carpetAreaSqFt,
        buyerName: c.buyerName,
        coApplicantName: c.coApplicantName,
        buyerEmail: c.buyerEmail,
        buyerWhatsApp: c.buyerWhatsApp,
        loanBankName: c.loanBankName,
        loanAccountRef: c.loanAccountRef,
        bankOfficerEmail: c.bankOfficerEmail,
        totalContractValue: c.totalContractValue,
        gstRate: c.gstRate,
        agreementDate: c.agreementDate.toISOString(),
        sourceFileName: c.sourceFileName,
        extractionMethod: c.extractionMethod,
        status: c.status,
        createdAt: c.createdAt.toISOString(),
        schedule,
        scheduledTotal,
        collected,
        outstanding,
        overdue,
        collectedPct: scheduledTotal > 0 ? Math.round((collected / scheduledTotal) * 100) : 0,
      };
    });
}

export function buildProjectOptions(state: DatabaseState): ProjectOptionDTO[] {
  const milestonesByProject = groupBy(state.milestones, (m) => m.projectId);
  return [...state.projects]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      tower: p.tower,
      gstRate: p.gstRate,
      stages: [...(milestonesByProject.get(p.id) ?? [])]
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .map(stageRef),
    }));
}

export function buildSiteOptions(state: DatabaseState): SiteOptionDTO[] {
  return [...state.projects]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((p) => ({ id: p.id, code: p.code, name: p.name, tower: p.tower }));
}

export function buildMilestoneProjects(state: DatabaseState, now: Date = new Date()): MilestoneProjectDTO[] {
  const contractById = new Map(state.contracts.map((c) => [c.id, c]));
  const milestonesByProject = groupBy(state.milestones, (m) => m.projectId);
  const itemsByMilestone = groupBy(state.paymentScheduleItems, (s) => s.milestoneId);

  return [...state.projects]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((p) => {
      const stages = [...(milestonesByProject.get(p.id) ?? [])]
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .map((m) => {
          const buyers: StageBuyerDTO[] = (itemsByMilestone.get(m.id) ?? [])
            .map((s) => {
              const contract = contractById.get(s.contractId);
              if (!contract || contract.status !== "ACTIVE") return null;
              return {
                scheduleItemId: s.id,
                contractId: contract.id,
                unitNumber: contract.unitNumber,
                buyerName: contract.buyerName,
                buyerEmail: contract.buyerEmail,
                buyerWhatsApp: contract.buyerWhatsApp,
                loanBankName: contract.loanBankName,
                hasBankCc: Boolean(contract.bankOfficerEmail),
                baseAmount: s.baseAmount,
                gstAmount: s.gstAmount,
                totalAmount: s.totalAmount,
                status: deriveScheduleStatus(s, now),
              } satisfies StageBuyerDTO;
            })
            .filter((b): b is StageBuyerDTO => b !== null)
            .sort((a, b) => a.unitNumber.localeCompare(b.unitNumber));

          const queued = buyers.filter((b) => b.status === "UPCOMING");
          return {
            ...stageRef(m),
            completedAt: iso(m.completedAt),
            certifiedBy: m.certifiedBy,
            buyers,
            queuedCount: queued.length,
            queuedAmount: queued.reduce((sum, b) => sum + b.totalAmount, 0),
            billedCount: buyers.length - queued.length,
          };
        });

      return {
        id: p.id,
        code: p.code,
        name: p.name,
        tower: p.tower,
        location: p.location,
        reraNumber: p.reraNumber,
        contractCount: state.contracts.filter((c) => c.projectId === p.id && c.status === "ACTIVE").length,
        stages,
      };
    });
}

export function buildDemandDTOs(state: DatabaseState, now: Date = new Date()): DemandDTO[] {
  const contractById = new Map(state.contracts.map((c) => [c.id, c]));
  const projectById = new Map(state.projects.map((p) => [p.id, p]));
  const milestoneById = new Map(state.milestones.map((m) => [m.id, m]));
  const scheduleItemById = new Map(state.paymentScheduleItems.map((s) => [s.id, s]));
  const logsByDemand = groupBy(state.notificationLogs, (l) => l.demandNoticeId);
  const interestRatePct =
    state.companySettings.find((c) => c.id === "default")?.lateInterestRatePct ?? DEFAULT_LATE_INTEREST_RATE_PCT;

  return [...state.demandNotices]
    .sort(
      (a, b) =>
        b.sentAt.getTime() - a.sentAt.getTime() || b.demandNumber.localeCompare(a.demandNumber)
    )
    .map((d) => {
      const contract = contractById.get(d.contractId);
      const project = contract ? projectById.get(contract.projectId) : undefined;
      const milestone = milestoneById.get(d.milestoneId);
      const status = deriveDemandStatus(d, now);
      const outstanding = Math.max(0, d.totalAmount - d.paidAmount);
      const totalContractValue = contract?.totalContractValue ?? 0;
      const tds = computeTdsForDemand(totalContractValue, d.baseAmount, d.totalAmount);
      const interest =
        status === "OVERDUE"
          ? computeOverdueInterest(outstanding, d.dueDate, interestRatePct, now)
          : { daysOverdue: 0, accruedInterest: 0, ratePct: interestRatePct };

      const notifications: NotificationDTO[] = [...(logsByDemand.get(d.id) ?? [])]
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((l) => ({
          id: l.id,
          channel: l.channel === "WHATSAPP" ? "WHATSAPP" : "EMAIL",
          mode: l.mode === "LIVE" ? "LIVE" : "SANDBOX",
          recipient: l.recipient,
          subject: l.subject,
          bodyPreview: l.bodyPreview,
          payloadJson: l.payloadJson,
          status: l.status,
          providerRef: l.providerRef,
          errorMessage: l.errorMessage,
          createdAt: l.createdAt.toISOString(),
        }));

      return {
        id: d.id,
        demandNumber: d.demandNumber,
        baseAmount: d.baseAmount,
        gstAmount: d.gstAmount,
        totalAmount: d.totalAmount,
        outstanding,
        dueDate: d.dueDate.toISOString(),
        status,
        emailStatus: d.emailStatus,
        whatsappStatus: d.whatsappStatus,
        bankCcStatus: d.bankCcStatus,
        sentAt: d.sentAt.toISOString(),
        paidAmount: d.paidAmount,
        paidAt: iso(d.paidAt),
        paymentRef: d.paymentRef,
        contractId: d.contractId,
        contractNumber: contract?.contractNumber ?? "",
        unitNumber: contract?.unitNumber ?? "",
        buyerName: contract?.buyerName ?? "Unknown buyer",
        buyerEmail: contract?.buyerEmail ?? "",
        buyerWhatsApp: contract?.buyerWhatsApp ?? "",
        loanBankName: contract?.loanBankName ?? null,
        bankOfficerEmail: contract?.bankOfficerEmail ?? null,
        projectName: project?.name ?? "",
        tower: project?.tower ?? "",
        milestoneCode: milestone?.code ?? "",
        milestoneName: milestone?.name ?? "",
        // The buyer's own contract decides the share, which can differ from the tower's standard plan.
        stagePercent: scheduleItemById.get(d.scheduleItemId)?.percentage ?? milestone?.defaultPercent ?? 0,
        totalContractValue,
        tdsApplicable: tds.applicable,
        tdsAmount: tds.tdsAmount,
        netPayableAfterTds: tds.netPayableToBuilder,
        tdsStatus: asTdsStatus(d.tdsStatus, tds.applicable),
        tdsChallanRef: d.tdsChallanRef ?? null,
        tdsVerifiedAt: iso(d.tdsVerifiedAt),
        daysOverdue: interest.daysOverdue,
        accruedInterest: interest.accruedInterest,
        interestRatePct: interest.ratePct,
        receiptNumber: receiptNumberFor(d.demandNumber),
        notifications,
      };
    });
}

const STOCK_PRIORITY: Record<StockStatus, number> = {
  OUT_OF_STOCK: 0,
  LOW_STOCK: 1,
  OVERFULL: 2,
  OPTIMAL: 3,
};

export function buildInventoryDTOs(state: DatabaseState): InventoryItemDTO[] {
  const projectById = new Map(state.projects.map((p) => [p.id, p]));
  const userById = new Map(state.users.map((u) => [u.id, u]));
  const logsByItem = groupBy(state.inventoryLogs, (l) => l.itemId);

  return state.inventoryItems
    .map((item) => {
      const project = projectById.get(item.projectId);
      const logs = [...(logsByItem.get(item.id) ?? [])]
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, 8)
        .map((l) => ({
          id: l.id,
          action: l.action,
          quantityDelta: l.quantityDelta,
          previousQty: l.previousQty,
          newQty: l.newQty,
          previousStatus: l.previousStatus,
          newStatus: l.newStatus,
          note: l.note,
          createdAt: l.createdAt.toISOString(),
          userName: l.userId ? userById.get(l.userId)?.name ?? null : null,
        }));

      return {
        id: item.id,
        sku: item.sku,
        projectId: item.projectId,
        projectName: project?.name ?? "",
        tower: project?.tower ?? "",
        name: item.name,
        category: item.category,
        unit: item.unit,
        currentQty: item.currentQty,
        minThreshold: item.minThreshold,
        maxCapacity: item.maxCapacity,
        unitCostInr: item.unitCostInr,
        supplierName: item.supplierName,
        storageZone: item.storageZone,
        status: asStockStatus(item.status),
        manualOverrideStatus: item.manualOverrideStatus,
        managerNote: item.managerNote,
        updatedAt: item.updatedAt.toISOString(),
        lastUpdatedByName: item.lastUpdatedById ? userById.get(item.lastUpdatedById)?.name ?? null : null,
        logs,
      } satisfies InventoryItemDTO;
    })
    .sort(
      (a, b) =>
        STOCK_PRIORITY[a.status] - STOCK_PRIORITY[b.status] ||
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
}

export function buildInventoryUsageLogDTOs(state: DatabaseState, limit = 100): InventoryUsageEntryDTO[] {
  const itemById = new Map(state.inventoryItems.map((i) => [i.id, i]));
  const projectById = new Map(state.projects.map((p) => [p.id, p]));
  const userById = new Map(state.users.map((u) => [u.id, u]));

  return [...state.inventoryLogs]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, limit)
    .map((l) => {
      const item = itemById.get(l.itemId);
      const project = item ? projectById.get(item.projectId) : undefined;
      return {
        id: l.id,
        itemId: l.itemId,
        itemName: item?.name ?? "Material",
        itemSku: item?.sku ?? "",
        unit: item?.unit ?? "Units",
        projectId: item?.projectId ?? "",
        projectName: project?.name ?? "",
        tower: project?.tower ?? "",
        action: l.action,
        quantityDelta: l.quantityDelta,
        previousQty: l.previousQty,
        newQty: l.newQty,
        previousStatus: l.previousStatus,
        newStatus: l.newStatus,
        note: l.note,
        createdAt: l.createdAt.toISOString(),
        userName: l.userId ? userById.get(l.userId)?.name ?? null : null,
      } satisfies InventoryUsageEntryDTO;
    });
}

export function buildMaterialRequestDTOs(state: DatabaseState): MaterialRequestDTO[] {
  const itemById = new Map(state.inventoryItems.map((i) => [i.id, i]));
  const projectById = new Map(state.projects.map((p) => [p.id, p]));
  const PRIORITY: Record<MaterialRequestStatus, number> = {
    PENDING: 0,
    APPROVED: 1,
    DELIVERED: 2,
    DECLINED: 3,
  };

  return (state.materialRequests ?? [])
    .map((req) => {
      const item = itemById.get(req.itemId);
      const project = projectById.get(req.projectId);
      const status = asRequestStatus(req.status);
      const unitCostInr = item?.unitCostInr ?? 0;
      return {
        id: req.id,
        requestNumber: req.requestNumber,
        itemId: req.itemId,
        itemName: item?.name ?? "Unknown material",
        itemSku: item?.sku ?? "",
        itemUnit: item?.unit ?? "Units",
        currentQty: item?.currentQty ?? 0,
        maxCapacity: item?.maxCapacity ?? 0,
        unitCostInr,
        estimatedCost: Math.round(req.quantity * unitCostInr),
        supplierName: item?.supplierName ?? "",
        projectId: req.projectId,
        projectName: project?.name ?? "",
        tower: project?.tower ?? "",
        quantity: req.quantity,
        neededBy: req.neededBy.toISOString(),
        note: req.note,
        status,
        requestedByName: req.requestedByName,
        reviewedByName: req.reviewedByName,
        reviewedAt: iso(req.reviewedAt),
        reviewNote: req.reviewNote,
        deliveredAt: iso(req.deliveredAt),
        challanRef: req.challanRef,
        createdAt: req.createdAt.toISOString(),
      } satisfies MaterialRequestDTO;
    })
    .sort(
      (a, b) =>
        PRIORITY[a.status] - PRIORITY[b.status] ||
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
}

export function buildAdminProjectDTOs(state: DatabaseState): AdminProjectDTO[] {
  const milestonesByProject = groupBy(state.milestones, (m) => m.projectId);
  return [...state.projects]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((p) => {
      const stages = milestonesByProject.get(p.id) ?? [];
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        tower: p.tower,
        location: p.location,
        reraNumber: p.reraNumber,
        totalFloors: p.totalFloors,
        totalUnits: p.totalUnits,
        gstRate: p.gstRate,
        escrowAccountName: p.escrowAccountName,
        escrowAccountNo: p.escrowAccountNo,
        escrowIfsc: p.escrowIfsc,
        contractCount: state.contracts.filter((c) => c.projectId === p.id && c.status === "ACTIVE").length,
        completedStages: stages.filter((m) => m.status === "COMPLETED").length,
        totalStages: stages.length,
      };
    });
}

export function buildPaymentEmailDTOs(state: DatabaseState): PaymentEmailDTO[] {
  return [...(state.paymentEmails ?? [])]
    .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime())
    .map(toPaymentEmailDTO);
}

export function buildActivity(state: DatabaseState, limit = 40): ActivityDTO[] {
  return [...state.auditLogs]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, limit)
    .map((l) => ({
      id: l.id,
      userName: l.userName,
      userRole: l.userRole,
      action: l.action,
      entityType: l.entityType,
      summary: l.summary,
      createdAt: l.createdAt.toISOString(),
    }));
}
