/**
 * Serializable view models shared by server pages, API routes and client components.
 * Pure types only, so this file is safe to import from the browser.
 */

export type ScheduleStatus = "UPCOMING" | "DEMANDED" | "OVERDUE" | "PARTIAL" | "PAID";
export type DemandStatus = "AWAITING" | "OVERDUE" | "PARTIAL" | "PAID";
export type StageStatus = "COMPLETED" | "IN_PROGRESS" | "PENDING";
export type StockStatus = "OUT_OF_STOCK" | "LOW_STOCK" | "OPTIMAL" | "OVERFULL";
export type MaterialRequestStatus = "PENDING" | "APPROVED" | "DECLINED" | "DELIVERED";
export type PaymentEmailStatus = "AUTO_APPLIED" | "NEEDS_REVIEW" | "CONFIRMED" | "IGNORED" | "DUPLICATE";
export type TdsStatus = "NOT_APPLICABLE" | "PENDING" | "VERIFIED";
export type CompletedStageHandling = "SETTLED" | "BILL_NOW" | "LATER";

export interface ScheduleItemDTO {
  id: string;
  stageOrder: number;
  stageName: string;
  percentage: number;
  baseAmount: number;
  gstAmount: number;
  totalAmount: number;
  status: ScheduleStatus;
  dueDate: string | null;
  paidAmount: number;
  paidAt: string | null;
  paymentRef: string | null;
  milestoneId: string | null;
  milestoneCode: string | null;
  milestoneStatus: StageStatus | null;
}

export interface ContractDTO {
  id: string;
  contractNumber: string;
  projectId: string;
  projectName: string;
  tower: string;
  unitNumber: string;
  floorNumber: number;
  carpetAreaSqFt: number;
  buyerName: string;
  coApplicantName: string | null;
  buyerEmail: string;
  buyerWhatsApp: string;
  loanBankName: string | null;
  loanAccountRef: string | null;
  bankOfficerEmail: string | null;
  totalContractValue: number;
  gstRate: number;
  agreementDate: string;
  sourceFileName: string | null;
  extractionMethod: string;
  status: string;
  createdAt: string;
  schedule: ScheduleItemDTO[];
  scheduledTotal: number;
  collected: number;
  outstanding: number;
  overdue: number;
  collectedPct: number;
}

export interface StageRefDTO {
  id: string;
  orderIndex: number;
  code: string;
  name: string;
  percent: number;
  status: StageStatus;
}

export interface ProjectOptionDTO {
  id: string;
  code: string;
  name: string;
  tower: string;
  gstRate: number;
  stages: StageRefDTO[];
}

export interface StageBuyerDTO {
  scheduleItemId: string;
  contractId: string;
  unitNumber: string;
  buyerName: string;
  buyerEmail: string;
  buyerWhatsApp: string;
  loanBankName: string | null;
  hasBankCc: boolean;
  baseAmount: number;
  gstAmount: number;
  totalAmount: number;
  status: ScheduleStatus;
}

export interface StageDTO extends StageRefDTO {
  completedAt: string | null;
  certifiedBy: string | null;
  buyers: StageBuyerDTO[];
  queuedCount: number;
  queuedAmount: number;
  billedCount: number;
}

export interface MilestoneProjectDTO {
  id: string;
  code: string;
  name: string;
  tower: string;
  location: string;
  reraNumber: string;
  contractCount: number;
  stages: StageDTO[];
}

export interface NotificationDTO {
  id: string;
  channel: "EMAIL" | "WHATSAPP";
  mode: "LIVE" | "SANDBOX";
  recipient: string;
  subject: string | null;
  bodyPreview: string;
  payloadJson: string;
  status: string;
  providerRef: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface DemandDTO {
  id: string;
  demandNumber: string;
  baseAmount: number;
  gstAmount: number;
  totalAmount: number;
  outstanding: number;
  dueDate: string;
  status: DemandStatus;
  emailStatus: string;
  whatsappStatus: string;
  bankCcStatus: string;
  sentAt: string;
  paidAmount: number;
  paidAt: string | null;
  paymentRef: string | null;
  contractId: string;
  contractNumber: string;
  unitNumber: string;
  buyerName: string;
  buyerEmail: string;
  buyerWhatsApp: string;
  loanBankName: string | null;
  bankOfficerEmail: string | null;
  projectName: string;
  tower: string;
  milestoneCode: string;
  milestoneName: string;
  stagePercent: number;
  totalContractValue: number;
  tdsApplicable: boolean;
  tdsAmount: number;
  netPayableAfterTds: number;
  tdsStatus: TdsStatus;
  tdsChallanRef: string | null;
  tdsVerifiedAt: string | null;
  daysOverdue: number;
  accruedInterest: number;
  interestRatePct: number;
  receiptNumber: string;
  notifications: NotificationDTO[];
}

export interface InventoryLogDTO {
  id: string;
  action: string;
  quantityDelta: number;
  previousQty: number;
  newQty: number;
  previousStatus: string;
  newStatus: string;
  note: string | null;
  createdAt: string;
  userName: string | null;
}

export interface InventoryUsageEntryDTO extends InventoryLogDTO {
  itemId: string;
  itemName: string;
  itemSku: string;
  unit: string;
  projectId: string;
  projectName: string;
  tower: string;
}

export interface InventoryItemDTO {
  id: string;
  sku: string;
  projectId: string;
  projectName: string;
  tower: string;
  name: string;
  category: string;
  unit: string;
  currentQty: number;
  minThreshold: number;
  maxCapacity: number;
  unitCostInr: number;
  supplierName: string;
  storageZone: string;
  status: StockStatus;
  manualOverrideStatus: string | null;
  managerNote: string | null;
  updatedAt: string;
  lastUpdatedByName: string | null;
  logs: InventoryLogDTO[];
}

export interface SiteOptionDTO {
  id: string;
  code: string;
  name: string;
  tower: string;
}

export interface MaterialRequestDTO {
  id: string;
  requestNumber: string;
  itemId: string;
  itemName: string;
  itemSku: string;
  itemUnit: string;
  currentQty: number;
  maxCapacity: number;
  unitCostInr: number;
  estimatedCost: number;
  supplierName: string;
  projectId: string;
  projectName: string;
  tower: string;
  quantity: number;
  neededBy: string;
  note: string | null;
  status: MaterialRequestStatus;
  requestedByName: string;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  deliveredAt: string | null;
  challanRef: string | null;
  createdAt: string;
}

export interface AdminProjectDTO {
  id: string;
  code: string;
  name: string;
  tower: string;
  location: string;
  reraNumber: string;
  totalFloors: number;
  totalUnits: number;
  gstRate: number;
  escrowAccountName: string;
  escrowAccountNo: string;
  escrowIfsc: string;
  contractCount: number;
  completedStages: number;
  totalStages: number;
}

export interface PaymentEmailDTO {
  id: string;
  source: string;
  fromAddress: string;
  subject: string;
  bodyText: string;
  receivedAt: string;
  extractedAmount: number | null;
  extractedUtr: string | null;
  extractedDemandNumber: string | null;
  extractedUnitNumber: string | null;
  extractedBuyerName: string | null;
  extractedTdsRef: string | null;
  extractedBankName: string | null;
  matchedDemandId: string | null;
  matchedDemandNumber: string | null;
  matchedBuyerName: string | null;
  matchedUnitNumber: string | null;
  confidence: number;
  matchReasons: string[];
  status: PaymentEmailStatus;
  appliedAmount: number | null;
  tdsDeducted: boolean;
  note: string | null;
  createdAt: string;
}

export interface PortfolioMetrics {
  contractCount: number;
  projectCount: number;
  bookValue: number;
  scheduledTotal: number;
  collected: number;
  awaiting: number;
  overdue: number;
  upcoming: number;
  awaitingCount: number;
  overdueCount: number;
  collectedPct: number;
}

export interface ProjectSummary {
  id: string;
  code: string;
  name: string;
  tower: string;
  location: string;
  reraNumber: string;
  contractCount: number;
  stages: StageRefDTO[];
  completedStages: number;
  totalStages: number;
  billedPct: number;
  activeStage: StageRefDTO | null;
  bookValue: number;
  scheduledTotal: number;
  collected: number;
  outstanding: number;
  overdue: number;
  collectedPct: number;
  queuedBuyers: number;
  queuedAmount: number;
}

export interface NextAction {
  projectId: string;
  projectName: string;
  tower: string;
  milestoneId: string;
  milestoneCode: string;
  milestoneName: string;
  percent: number;
  buyers: number;
  amount: number;
}

export interface ActivityDTO {
  id: string;
  userName: string;
  userRole: string;
  action: string;
  entityType: string;
  summary: string;
  createdAt: string;
}

export interface IssuedDemandDTO {
  id: string;
  demandNumber: string;
  contractId: string;
  buyerName: string;
  unitNumber: string;
  totalAmount: number;
  emailStatus: string;
  whatsappStatus: string;
  bankCcStatus: string;
}
