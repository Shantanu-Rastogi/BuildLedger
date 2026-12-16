/**
 * Stored record shapes. These mirror prisma/schema.prisma one-to-one so the
 * local JSON store can be swapped for PostgreSQL without reshaping data.
 */

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: string;
  phone: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CompanySettingRecord {
  id: string;
  companyName: string;
  gstin: string;
  reraRegPrefix: string;
  registeredAddress: string;
  supportEmail: string;
  supportPhone: string;
  defaultPaymentDays: number;
  lateInterestRatePct?: number;
  autoReconcilePaymentEmails?: boolean;
  ccLoanBankByDefault: boolean;
  updatedAt: Date;
}

export interface ProjectRecord {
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
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MilestoneRecord {
  id: string;
  projectId: string;
  orderIndex: number;
  code: string;
  name: string;
  defaultPercent: number;
  status: string; // "PENDING" | "IN_PROGRESS" | "COMPLETED"
  completedAt: Date | null;
  certifiedBy: string | null;
  completionNotes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ContractRecord {
  id: string;
  contractNumber: string;
  projectId: string;
  unitNumber: string;
  floorNumber: number;
  carpetAreaSqFt: number;
  buyerName: string;
  buyerEmail: string;
  buyerWhatsApp: string;
  coApplicantName: string | null;
  loanBankName: string | null;
  loanAccountRef: string | null;
  bankOfficerEmail: string | null;
  totalContractValue: number;
  gstRate: number;
  agreementDate: Date;
  sourceFileName: string | null;
  extractedRawText: string | null;
  extractionMethod: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentScheduleItemRecord {
  id: string;
  contractId: string;
  milestoneId: string | null;
  stageOrder: number;
  stageName: string;
  percentage: number;
  baseAmount: number;
  gstAmount: number;
  totalAmount: number;
  /** Stored lifecycle: "UPCOMING" | "DEMANDED" | "PARTIAL" | "PAID". "Overdue" is always derived from dueDate. */
  status: string;
  dueDate: Date | null;
  paidAmount: number;
  paidAt: Date | null;
  paymentRef: string | null;
}

export interface DemandNoticeRecord {
  id: string;
  demandNumber: string;
  contractId: string;
  milestoneId: string;
  scheduleItemId: string;
  baseAmount: number;
  gstAmount: number;
  totalAmount: number;
  dueDate: Date;
  /** Stored lifecycle: "SENT" | "PARTIAL" | "PAID". "Overdue" is always derived from dueDate. */
  status: string;
  emailStatus: string;
  whatsappStatus: string;
  bankCcStatus: string;
  sentAt: Date;
  paidAmount: number;
  paidAt: Date | null;
  paymentRef: string | null;
  /** Section 194-IA (1% TDS) Form 16B / 26QB verification state. */
  tdsStatus?: string | null;
  tdsChallanRef?: string | null;
  tdsVerifiedAt?: Date | null;
}

export interface NotificationLogRecord {
  id: string;
  demandNoticeId: string;
  channel: string; // "EMAIL" | "WHATSAPP"
  mode: string; // "LIVE" | "SANDBOX"
  recipient: string;
  subject: string | null;
  bodyPreview: string;
  payloadJson: string;
  status: string; // "DELIVERED" | "SANDBOX_LOGGED" | "FAILED"
  providerRef: string | null;
  errorMessage: string | null;
  createdAt: Date;
}

export interface InventoryItemRecord {
  id: string;
  sku: string;
  projectId: string;
  name: string;
  category: string;
  unit: string;
  currentQty: number;
  minThreshold: number;
  maxCapacity: number;
  unitCostInr: number;
  supplierName: string;
  storageZone: string;
  status: string;
  manualOverrideStatus: string | null;
  managerNote: string | null;
  lastUpdatedById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface InventoryLogRecord {
  id: string;
  itemId: string;
  userId: string | null;
  action: string;
  quantityDelta: number;
  previousQty: number;
  newQty: number;
  previousStatus: string;
  newStatus: string;
  note: string | null;
  createdAt: Date;
}

export interface MaterialRequestRecord {
  id: string;
  requestNumber: string;
  itemId: string;
  projectId: string;
  quantity: number;
  neededBy: Date;
  note: string | null;
  /** "PENDING" | "APPROVED" | "DECLINED" | "DELIVERED" */
  status: string;
  requestedById: string;
  requestedByName: string;
  reviewedById: string | null;
  reviewedByName: string | null;
  reviewedAt: Date | null;
  reviewNote: string | null;
  deliveredAt: Date | null;
  challanRef: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentEmailRecord {
  id: string;
  source: string; // "WEBHOOK" | "GMAIL" | "MANUAL_PASTE"
  fromAddress: string;
  subject: string;
  bodyText: string;
  receivedAt: Date;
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
  /** "AUTO_APPLIED" | "NEEDS_REVIEW" | "CONFIRMED" | "IGNORED" | "DUPLICATE" */
  status: string;
  appliedAmount: number | null;
  tdsDeducted: boolean;
  note: string | null;
  createdAt: Date;
}

export interface AuditLogRecord {
  id: string;
  userId: string | null;
  userName: string;
  userRole: string;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  metadataJson: string | null;
  createdAt: Date;
}

export interface DatabaseState {
  users: UserRecord[];
  companySettings: CompanySettingRecord[];
  projects: ProjectRecord[];
  milestones: MilestoneRecord[];
  contracts: ContractRecord[];
  paymentScheduleItems: PaymentScheduleItemRecord[];
  demandNotices: DemandNoticeRecord[];
  notificationLogs: NotificationLogRecord[];
  inventoryItems: InventoryItemRecord[];
  inventoryLogs: InventoryLogRecord[];
  materialRequests: MaterialRequestRecord[];
  paymentEmails: PaymentEmailRecord[];
  auditLogs: AuditLogRecord[];
}
