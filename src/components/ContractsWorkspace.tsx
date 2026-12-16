"use client";

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  FileDown,
  FilePenLine,
  FileUp,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { ApiError, apiJson } from "@/lib/api-client";
import { formatINR, sleep } from "@/lib/format";
import { useFlashId } from "@/lib/hooks";
import { linkSchedule } from "@/lib/stage-linking";
import type { ParsedContractResult } from "@/lib/pdf-parser";
import type { CompletedStageHandling, ContractDTO, ProjectOptionDTO } from "@/lib/types";
import { ContractDetail } from "@/components/contracts/ContractDetail";
import { Field, FormError, SearchInput } from "@/components/ui/Form";
import { Drawer } from "@/components/ui/Overlay";
import { ProgressBar } from "@/components/ui/Motion";
import { Pill } from "@/components/ui/Pills";
import { Select } from "@/components/ui/Select";
import { EmptyState } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";

interface DraftRow {
  stageName: string;
  percentage: number;
  baseAmount: number;
}

interface Draft {
  fileName: string;
  projectId: string;
  contractNumber: string;
  unitNumber: string;
  floorNumber: number;
  carpetAreaSqFt: number;
  buyerName: string;
  coApplicantName: string;
  buyerEmail: string;
  buyerWhatsApp: string;
  loanBankName: string;
  loanAccountRef: string;
  bankOfficerEmail: string;
  totalContractValue: number;
  gstRate: number;
  agreementDate: string;
  rows: DraftRow[];
  extractionMethod: ParsedContractResult["extractionMethod"] | "MANUAL";
  fieldsFound: number;
  fieldsExpected: number;
  warnings: string[];
  rawTextPreview: string;
}

function toDraft(fileName: string, suggestedProjectId: string, fallbackProjectId: string, p: ParsedContractResult): Draft {
  return {
    fileName,
    projectId: suggestedProjectId || fallbackProjectId,
    contractNumber: p.contractNumber,
    unitNumber: p.unitNumber,
    floorNumber: p.floorNumber,
    carpetAreaSqFt: p.carpetAreaSqFt,
    buyerName: p.buyerName,
    coApplicantName: p.coApplicantName,
    buyerEmail: p.buyerEmail,
    buyerWhatsApp: p.buyerWhatsApp,
    loanBankName: p.loanBankName,
    loanAccountRef: p.loanAccountRef,
    bankOfficerEmail: p.bankOfficerEmail,
    totalContractValue: p.totalContractValue,
    gstRate: p.gstRate,
    agreementDate: p.agreementDate,
    rows: p.schedule.map((s) => ({
      stageName: s.stageName,
      percentage: s.percentage,
      baseAmount: s.baseAmount,
    })),
    extractionMethod: p.extractionMethod,
    fieldsFound: p.fieldsFound,
    fieldsExpected: p.fieldsExpected,
    warnings: p.warnings,
    rawTextPreview: p.rawTextPreview,
  };
}

function createManualDraft(projects: ProjectOptionDTO[]): Draft {
  const tower = projects[0] ?? null;
  const today = new Date().toISOString().slice(0, 10);
  const year = today.slice(0, 4);
  return {
    fileName: "",
    projectId: tower?.id ?? "",
    contractNumber: `AGR-${year}-`,
    unitNumber: "",
    floorNumber: 1,
    carpetAreaSqFt: 0,
    buyerName: "",
    coApplicantName: "",
    buyerEmail: "",
    buyerWhatsApp: "",
    loanBankName: "",
    loanAccountRef: "",
    bankOfficerEmail: "",
    totalContractValue: 0,
    gstRate: tower?.gstRate ?? 5,
    agreementDate: today,
    rows: tower
      ? tower.stages.map((stage) => ({
          stageName: stage.name,
          percentage: stage.percent,
          baseAmount: 0,
        }))
      : [],
    extractionMethod: "MANUAL",
    fieldsFound: 0,
    fieldsExpected: 0,
    warnings: [],
    rawTextPreview: "",
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const HANDLING_CHOICES: Array<{ value: CompletedStageHandling; title: string; body: string }> = [
  {
    value: "SETTLED",
    title: "Yes, already paid",
    body: "Marks built floors as paid. Future floors will bill automatically.",
  },
  {
    value: "BILL_NOW",
    title: "No, send bills now",
    body: "Sends payment letters for the built floors right after saving.",
  },
  {
    value: "LATER",
    title: "Skip for now",
    body: "Leaves them unbilled so you can bill them later from Milestones.",
  },
];

export function ContractsWorkspace({
  initialContracts,
  projects,
  aiReader,
  highlightUpload = false,
}: {
  initialContracts: ContractDTO[];
  projects: ProjectOptionDTO[];
  /** True when a Gemini key is configured, so scanned PDFs and custom layouts can also be read. */
  aiReader: boolean;
  highlightUpload?: boolean;
}) {
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [contracts, setContracts] = useState<ContractDTO[]>(initialContracts);
  const [reading, setReading] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [draft, setDraft] = useState<Draft | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [showExtraDetails, setShowExtraDetails] = useState(false);
  const [handling, setHandling] = useState<CompletedStageHandling>("SETTLED");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [detail, setDetail] = useState<ContractDTO | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [freshId, flashContract] = useFlashId();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contracts;
    return contracts.filter((c) =>
      [c.buyerName, c.coApplicantName ?? "", c.unitNumber, c.contractNumber, c.projectName, c.tower, c.loanBankName ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [contracts, query]);

  /* ------------------------------ Reading ------------------------------ */

  async function readFile(file: File) {
    setUploadError(null);
    setReading(file.name);
    const started = Date.now();
    try {
      const formData = new FormData();
      formData.append("file", file);
      const data = await apiJson<{
        fileName?: string;
        suggestedProjectId?: string;
        parsed?: ParsedContractResult;
      }>("/api/contracts/parse", { method: "POST", formData, fallbackError: "This PDF could not be read." });
      if (!data.parsed) {
        throw new Error("This PDF could not be read.");
      }
      const elapsed = Date.now() - started;
      if (elapsed < 900) await sleep(900 - elapsed);

      const onlyTower = projects.length === 1 ? projects[0].id : "";
      const nextDraft = toDraft(data.fileName ?? file.name, data.suggestedProjectId ?? "", onlyTower, data.parsed);
      setDraft(nextDraft);
      const missingSecondary =
        nextDraft.contractNumber.trim().length < 2 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(nextDraft.agreementDate) ||
        !(nextDraft.carpetAreaSqFt > 0);
      setShowExtraDetails(missingSecondary);
      setHandling("SETTLED");
      setFormError(null);
      setReviewOpen(true);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "This PDF could not be read.");
    } finally {
      setReading(null);
    }
  }

  function openManualEntry() {
    setUploadError(null);
    setDraft(createManualDraft(projects));
    setShowExtraDetails(true);
    setHandling("SETTLED");
    setFormError(null);
    setReviewOpen(true);
  }

  /* ------------------------------- Draft ------------------------------- */

  function patchDraft(patch: Partial<Draft>) {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }

  function setAgreementValue(value: number) {
    setDraft((current) =>
      current
        ? {
            ...current,
            totalContractValue: value,
            rows: current.rows.map((row) => ({ ...row, baseAmount: Math.round((value * row.percentage) / 100) })),
          }
        : current
    );
  }

  function patchRow(index: number, patch: Partial<DraftRow>) {
    setDraft((current) => {
      if (!current) return current;
      const rows = current.rows.map((row, i) => {
        if (i !== index) return row;
        const next = { ...row, ...patch };
        if (patch.percentage !== undefined) {
          next.baseAmount = Math.round((current.totalContractValue * next.percentage) / 100);
        }
        return next;
      });
      return { ...current, rows };
    });
  }

  function addRow() {
    setDraft((current) =>
      current
        ? {
            ...current,
            rows: [...current.rows, { stageName: `Stage ${current.rows.length + 1}`, percentage: 0, baseAmount: 0 }],
          }
        : current
    );
  }

  /** Fills the plan with the selected tower's own stages and shares. Only ever done on request. */
  function fillFromTowerStages() {
    setDraft((current) => {
      if (!current) return current;
      const tower = projects.find((project) => project.id === current.projectId);
      if (!tower) return current;
      return {
        ...current,
        rows: tower.stages.map((stage) => ({
          stageName: stage.name,
          percentage: stage.percent,
          baseAmount: Math.round((current.totalContractValue * stage.percent) / 100),
        })),
      };
    });
  }

  function removeRow(index: number) {
    setDraft((current) =>
      current ? { ...current, rows: current.rows.filter((_, i) => i !== index) } : current
    );
  }

  const draftProject = draft ? projects.find((p) => p.id === draft.projectId) ?? null : null;
  const links = useMemo(
    () => (draft && draftProject ? linkSchedule(draft.rows, draftProject.stages) : []),
    [draft, draftProject]
  );

  const gstOf = (base: number) => (draft ? Math.round((Math.round(base) * draft.gstRate) / 100) : 0);
  const pctSum = draft ? draft.rows.reduce((sum, r) => sum + (Number(r.percentage) || 0), 0) : 0;
  const baseSum = draft ? draft.rows.reduce((sum, r) => sum + Math.round(r.baseAmount), 0) : 0;
  const gstSum = draft ? draft.rows.reduce((sum, r) => sum + gstOf(r.baseAmount), 0) : 0;
  const pctOk = Math.abs(pctSum - 100) <= 0.5;

  const builtRows = draft
    ? draft.rows.map((row, i) => ({ row, stage: links[i] ?? null })).filter((x) => x.stage?.status === "COMPLETED")
    : [];
  const builtAmount = builtRows.reduce((sum, x) => sum + Math.round(x.row.baseAmount) + gstOf(x.row.baseAmount), 0);
  const needsHandling = builtRows.length > 0;

  const problems: string[] = [];
  if (draft) {
    if (!draftProject) problems.push("Choose the tower this contract belongs to.");
    if (draft.buyerName.trim().length < 2) problems.push("Add the buyer's name.");
    if (!EMAIL_RE.test(draft.buyerEmail.trim())) problems.push("Add a valid buyer email.");
    if (draft.buyerWhatsApp.replace(/\D/g, "").length < 10) problems.push("Add the buyer's WhatsApp number.");
    if (!draft.unitNumber.trim()) problems.push("Add the unit number.");
    if (draft.contractNumber.trim().length < 2) problems.push("Add the contract number.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.agreementDate)) problems.push("Add the agreement date.");
    if (!(draft.carpetAreaSqFt > 0)) problems.push("Add the carpet area.");
    if (draft.bankOfficerEmail.trim() && !EMAIL_RE.test(draft.bankOfficerEmail.trim())) {
      problems.push("The bank officer email is not valid.");
    }
    if (!(draft.totalContractValue > 0)) problems.push("Add the agreement value.");
    if (draft.rows.length === 0) problems.push("Add the payment stages.");
    else if (!pctOk) problems.push(`Payment stages add up to ${pctSum.toFixed(1)}%. They must total 100%.`);
  }
  const canSave = draft !== null && problems.length === 0 && !saving;

  async function refreshContracts(): Promise<ContractDTO[]> {
    const data = await apiJson<{ contracts?: ContractDTO[] }>("/api/contracts");
    if (data.contracts) {
      setContracts(data.contracts);
      return data.contracts;
    }
    return contracts;
  }

  async function saveDraft() {
    if (!draft || !canSave) return;
    setSaving(true);
    setFormError(null);
    try {
      const data = await apiJson<{
        contract?: ContractDTO;
        settledCount?: number;
        issued?: Array<{ demandNumber: string }>;
      }>("/api/contracts", {
        method: "POST",
        fallbackError: "The contract could not be saved.",
        body: {
          contractNumber: draft.contractNumber.trim(),
          projectId: draft.projectId,
          unitNumber: draft.unitNumber.trim(),
          floorNumber: Math.max(0, Math.round(draft.floorNumber || 0)),
          carpetAreaSqFt: Math.round(draft.carpetAreaSqFt),
          buyerName: draft.buyerName.trim(),
          coApplicantName: draft.coApplicantName.trim() || null,
          buyerEmail: draft.buyerEmail.trim(),
          buyerWhatsApp: draft.buyerWhatsApp.trim(),
          loanBankName: draft.loanBankName.trim() || "Self-Funded",
          loanAccountRef: draft.loanAccountRef.trim() || null,
          bankOfficerEmail: draft.bankOfficerEmail.trim() || null,
          totalContractValue: draft.totalContractValue,
          gstRate: draft.gstRate,
          agreementDate: draft.agreementDate,
          sourceFileName: draft.fileName || null,
          extractedRawText: draft.rawTextPreview || null,
          extractionMethod: draft.extractionMethod,
          schedule: draft.rows.map((row, i) => ({
            stageOrder: i + 1,
            stageName: row.stageName.trim(),
            percentage: Number(row.percentage) || 0,
            baseAmount: Math.round(row.baseAmount),
          })),
          completedStageHandling: handling,
        },
      });
      if (!data.contract) {
        setFormError("The contract could not be saved.");
        return;
      }

      await refreshContracts();
      flashContract(data.contract.id);
      setReviewOpen(false);

      const issued = data.issued?.length ?? 0;
      const settled = data.settledCount ?? 0;
      toast({
        title: `Contract saved for ${data.contract.buyerName}`,
        description:
          issued > 0
            ? `${issued} catch-up demand letter${issued === 1 ? "" : "s"} issued. Later stages bill automatically.`
            : settled > 0
            ? `${settled} earlier stage${settled === 1 ? "" : "s"} recorded as paid. Later stages bill automatically.`
            : "Every stage will be billed automatically as it is certified.",
      });
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not reach the server. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  function openDetail(contract: ContractDTO) {
    setDetail(contract);
    setDetailOpen(true);
  }

  function rowKey(event: KeyboardEvent<HTMLTableRowElement>, contract: ContractDTO) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openDetail(contract);
    }
  }

  const isReading = reading !== null;

  return (
    <div className="stagger space-y-6">
      {/* ---------------------------------------------------- Upload */}
      <section className={cn("card overflow-hidden", highlightUpload && "border-brand-300 ring-2 ring-brand-100")}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 bg-ink-25 px-5 py-3.5 text-xs text-ink-600 sm:px-7">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
            <span className="inline-flex items-center gap-2 font-medium text-ink-900">
              <span className="num grid h-5 w-5 place-items-center rounded-full bg-brand-500 text-[11px] font-semibold text-white">
                1
              </span>
              Upload buyer&apos;s PDF
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="num grid h-5 w-5 place-items-center rounded-full bg-ink-200/80 text-[11px] font-semibold text-ink-600">
                2
              </span>
              Check what we read
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="num grid h-5 w-5 place-items-center rounded-full bg-ink-200/80 text-[11px] font-semibold text-ink-600">
                3
              </span>
              Save &amp; auto-bill on every floor
            </span>
          </div>
          <span className="text-ink-400">
            {aiReader ? "Supports typed & scanned PDFs (up to 10 MB)" : "Supports text-based PDFs (up to 10 MB)"}
          </span>
        </div>

        <div className="p-5 sm:p-7">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void readFile(file);
              event.target.value = "";
            }}
          />
          <div
            role="button"
            tabIndex={isReading ? -1 : 0}
            aria-label="Upload a contract PDF"
            aria-busy={isReading}
            onClick={() => !isReading && fileInputRef.current?.click()}
            onKeyDown={(event) => {
              if (!isReading && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(event) => {
              event.preventDefault();
              if (!isReading) setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragOver(false);
              const file = event.dataTransfer.files?.[0];
              if (file && !isReading) void readFile(file);
            }}
            className={cn(
              "relative flex min-h-[204px] flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-all duration-300",
              isReading
                ? "cursor-progress border-brand-300 bg-brand-50/40"
                : dragOver
                ? "scale-[1.005] cursor-copy border-brand-400 bg-brand-50"
                : "cursor-pointer border-ink-200 bg-ink-25/70 hover:border-brand-300 hover:bg-brand-50/25"
            )}
          >
            {isReading ? (
              <div className="animate-pop flex flex-col items-center">
                <div className="relative h-[132px] w-[104px] overflow-hidden rounded-lg border border-ink-200 bg-white p-3 shadow-lift">
                  <div className="h-2 w-12 rounded-full bg-brand-200" />
                  <div className="mt-2.5 space-y-1.5">
                    {[88, 64, 76, 52, 82, 60, 70].map((width, i) => (
                      <div key={i} className="h-1.5 rounded-full bg-ink-100" style={{ width: `${width}%` }} />
                    ))}
                  </div>
                  <div className="scan-line absolute inset-x-0 top-0 h-[12%] bg-gradient-to-b from-brand-400/0 via-brand-400/35 to-brand-500/70">
                    <div className="absolute inset-x-0 bottom-0 h-px bg-brand-500" />
                  </div>
                </div>
                <div className="mt-4 flex items-center gap-2 text-sm font-medium text-ink-900">
                  <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
                  Reading details from PDF...
                </div>
                <div className="mt-1 max-w-xs truncate text-xs text-ink-500">{reading}</div>
              </div>
            ) : (
              <>
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-500 text-white shadow-glow">
                  <FileUp className="h-5 w-5" />
                </span>
                <div className="mt-4 text-[17px] font-semibold tracking-tight text-ink-900">
                  Upload a buyer&apos;s Sale Agreement PDF
                </div>
                <p className="mt-1 text-sm text-ink-500">
                  Drag and drop the file here, or click to pick a PDF from your computer.
                </p>
                <span className="btn btn-brand mt-4">
                  <FileUp className="h-4 w-4" />
                  Choose PDF file
                </span>
              </>
            )}
          </div>

          <FormError message={uploadError} className="mt-4" />

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-ink-200/60 pt-4">
            <span className="text-xs text-ink-500">
              Working from a paper agreement or need to add a buyer without a PDF?
            </span>
            <button
              type="button"
              disabled={isReading || projects.length === 0}
              onClick={openManualEntry}
              className="btn btn-secondary btn-sm"
            >
              <FilePenLine className="h-3.5 w-3.5 text-brand-600" />
              Enter details manually
            </button>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ Contracts */}
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-ink-900">Buyers on file</h2>
            <p className="mt-0.5 text-[13px] text-ink-500">
              {contracts.length} contract{contracts.length === 1 ? "" : "s"}. Click a buyer to see their payment plan.
            </p>
          </div>
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search buyer, unit or bank"
            ariaLabel="Search contracts"
            className="w-full sm:w-64"
          />
        </div>

        {filtered.length === 0 ? (
          <div className="border-t border-ink-200/70">
            <EmptyState
              icon={<Search className="h-5 w-5" />}
              title={contracts.length === 0 ? "No contracts yet" : "No buyer matches that search"}
              body={contracts.length === 0 ? "Upload a sale agreement above to add your first buyer." : "Try a name, a unit number or a bank."}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="table-head">
                <tr>
                  <th className="sm:!pl-6">Buyer</th>
                  <th>Lender</th>
                  <th className="!text-right">Agreement value</th>
                  <th className="w-[200px]">Collected</th>
                  <th className="!text-right">Open</th>
                  <th className="w-10 sm:!pr-6" />
                </tr>
              </thead>
              <tbody className="stagger-rows">
                {filtered.map((c) => (
                  <tr
                    key={c.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => openDetail(c)}
                    onKeyDown={(event) => rowKey(event, c)}
                    className={cn(
                      "row-hover cursor-pointer border-t border-ink-200/60 outline-none focus-visible:bg-ink-50",
                      c.id === freshId && "animate-flash"
                    )}
                  >
                    <td className="px-5 py-3.5 sm:pl-6">
                      <div className="flex items-center gap-3 whitespace-nowrap">
                        <span className="ref w-[68px] shrink-0 rounded-md bg-ink-100 px-2 py-1 text-center text-xs font-medium text-ink-700">
                          {c.unitNumber}
                        </span>
                        <div className="min-w-0">
                          <div className="font-medium text-ink-900">{c.buyerName}</div>
                          <div className="text-xs text-ink-500">
                            {c.projectName} · {c.tower}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-ink-600">{c.loanBankName || "Self-funded"}</td>
                    <td className="num whitespace-nowrap px-5 py-3.5 text-right font-medium text-ink-900">{formatINR(c.totalContractValue)}</td>
                    <td className="px-5 py-3.5">
                      <div className="mb-1.5 flex items-baseline justify-between gap-2 whitespace-nowrap">
                        <span className="num text-[13px] text-ink-700">{formatINR(c.collected, { compact: true })}</span>
                        <span className="num text-xs text-ink-400">{c.collectedPct}%</span>
                      </div>
                      <ProgressBar value={c.collectedPct} barClassName="bg-emerald-600" />
                    </td>
                    <td className="num whitespace-nowrap px-5 py-3.5 text-right">
                      {c.outstanding > 0 ? (
                        <>
                          <div className={cn("font-medium", c.overdue > 0 ? "text-red-600" : "text-ink-900")}>
                            {formatINR(c.outstanding, { compact: true })}
                          </div>
                          {c.overdue > 0 && <div className="text-xs text-red-600">overdue</div>}
                        </>
                      ) : (
                        <span className="text-ink-300">—</span>
                      )}
                    </td>
                    <td className="py-3.5 pr-5 text-ink-300 sm:pr-6">
                      <ChevronRight className="h-4 w-4" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ------------------------------------------------- Review drawer */}
      <Drawer
        open={reviewOpen}
        onClose={() => !saving && setReviewOpen(false)}
        width="xl"
        eyebrow={draft?.extractionMethod === "MANUAL" ? "New buyer contract" : "Check what was read"}
        title={draft ? `${draft.buyerName || "New buyer"} · ${draft.unitNumber || "Unit"}` : "Review contract"}
        subtitle={draft?.fileName || undefined}
        headerExtra={
          draft && (
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone="brand" dot={false}>
                {draft.extractionMethod === "MANUAL" ? (
                  <FilePenLine className="h-3 w-3" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                {draft.extractionMethod === "GEMINI_AI"
                  ? "Read by Gemini"
                  : draft.extractionMethod === "MANUAL"
                  ? "Manual entry"
                  : "Read by built-in parser"}
              </Pill>
              {draft.extractionMethod !== "MANUAL" && (
                <Pill tone={draft.fieldsFound === draft.fieldsExpected ? "green" : "amber"}>
                  {draft.fieldsFound} of {draft.fieldsExpected} details found
                </Pill>
              )}
            </div>
          )
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1 text-[13px]">
              {formError ? (
                <span className="flex items-start gap-2 text-red-600">
                  <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  {formError}
                </span>
              ) : problems.length > 0 ? (
                <span className="text-ink-500">{problems[0]}</span>
              ) : (
                <span className="flex items-center gap-2 text-emerald-700">
                  <Check className="h-4 w-4" />
                  Everything looks right.
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => setReviewOpen(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-brand" disabled={!canSave} onClick={() => void saveDraft()}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                Save contract
              </button>
            </div>
          </div>
        }
      >
        {draft && (
          <div className="stagger space-y-6 px-6 py-6">
            {draft.warnings.length > 0 && (
              <div className="rounded-2xl bg-amber-50 px-4 py-3.5 text-[13px] text-amber-900">
                <div className="mb-1 font-medium">Please check these items</div>
                <ul className="list-disc space-y-0.5 pl-4">
                  {draft.warnings.map((warning, i) => (
                    <li key={i}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Essential 6 details in plain English */}
            <div>
              <h3 className="eyebrow mb-3">1. Buyer &amp; flat details</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Buyer full name">
                  <input className="input" value={draft.buyerName} onChange={(e) => patchDraft({ buyerName: e.target.value })} />
                </Field>
                <Field label="Building / tower" as="div">
                  <Select
                    ariaLabel="Building or tower"
                    value={draft.projectId}
                    onChange={(projectId) => patchDraft({ projectId })}
                    options={projects.map((p) => ({ value: p.id, label: `${p.name}, ${p.tower}` }))}
                  />
                </Field>
                <Field label="Flat number">
                  <input className="input ref" value={draft.unitNumber} onChange={(e) => patchDraft({ unitNumber: e.target.value })} />
                </Field>
                <Field label="Total flat price (₹)" hint={`Equal to ${formatINR(draft.totalContractValue, { compact: true })}`}>
                  <input
                    className="input num font-medium"
                    type="number"
                    min={0}
                    value={draft.totalContractValue}
                    onChange={(e) => setAgreementValue(Number(e.target.value))}
                  />
                </Field>
                <Field label="Buyer email" hint="Bills and receipts are emailed here.">
                  <input
                    className="input"
                    type="email"
                    value={draft.buyerEmail}
                    onChange={(e) => patchDraft({ buyerEmail: e.target.value })}
                  />
                </Field>
                <Field label="Buyer WhatsApp number" hint="Payment messages are sent here.">
                  <input
                    className="input num"
                    value={draft.buyerWhatsApp}
                    onChange={(e) => patchDraft({ buyerWhatsApp: e.target.value })}
                  />
                </Field>
                <Field label="Home loan bank" className="sm:col-span-2">
                  <input
                    className="input"
                    value={draft.loanBankName}
                    placeholder="e.g. HDFC Home Loans or Self-Funded"
                    onChange={(e) => patchDraft({ loanBankName: e.target.value })}
                  />
                </Field>
              </div>
            </div>

            {/* Extra fields tucked neatly away unless needed */}
            <div className="rounded-2xl border border-ink-200/80 bg-ink-25/70">
              <button
                type="button"
                onClick={() => setShowExtraDetails((open) => !open)}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left text-[13px]"
              >
                <div className="min-w-0">
                  <div className="font-medium text-ink-800">
                    {draft.extractionMethod === "MANUAL"
                      ? "Agreement reference, area & bank copy"
                      : "Extra contract details (already read from PDF)"}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-ink-500">
                    Ref {draft.contractNumber || "—"} · Floor {draft.floorNumber} · {draft.carpetAreaSqFt || "—"} sq.ft ·{" "}
                    {draft.gstRate}% GST · {draft.agreementDate || "No date"}
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-brand-700">
                  {showExtraDetails ? "Hide" : "Edit"}
                  <ChevronDown className={cn("h-4 w-4 transition-transform", showExtraDetails && "rotate-180")} />
                </span>
              </button>
              {showExtraDetails && (
                <div className="grid gap-4 border-t border-ink-200/70 bg-white p-4 sm:grid-cols-6">
                  <Field label="Contract number" className="sm:col-span-3">
                    <input
                      className="input ref"
                      value={draft.contractNumber}
                      onChange={(e) => patchDraft({ contractNumber: e.target.value })}
                    />
                  </Field>
                  <Field label="Co-applicant (optional)" className="sm:col-span-3">
                    <input
                      className="input"
                      value={draft.coApplicantName}
                      placeholder="Optional"
                      onChange={(e) => patchDraft({ coApplicantName: e.target.value })}
                    />
                  </Field>
                  <Field label="Floor" className="sm:col-span-2">
                    <input
                      className="input num"
                      type="number"
                      min={0}
                      value={draft.floorNumber}
                      onChange={(e) => patchDraft({ floorNumber: Number(e.target.value) })}
                    />
                  </Field>
                  <Field label="Carpet area (sq.ft.)" className="sm:col-span-2">
                    <input
                      className="input num"
                      type="number"
                      min={1}
                      value={draft.carpetAreaSqFt}
                      onChange={(e) => patchDraft({ carpetAreaSqFt: Number(e.target.value) })}
                    />
                  </Field>
                  <Field label="GST %" className="sm:col-span-2">
                    <input
                      className="input num"
                      type="number"
                      min={0}
                      max={28}
                      step={0.5}
                      value={draft.gstRate}
                      onChange={(e) => patchDraft({ gstRate: Number(e.target.value) })}
                    />
                  </Field>
                  <Field label="Agreement date" className="sm:col-span-2">
                    <input
                      className="input num"
                      type="date"
                      value={draft.agreementDate}
                      onChange={(e) => patchDraft({ agreementDate: e.target.value })}
                    />
                  </Field>
                  <Field label="Loan ref (optional)" className="sm:col-span-2">
                    <input
                      className="input ref"
                      value={draft.loanAccountRef}
                      placeholder="Optional"
                      onChange={(e) => patchDraft({ loanAccountRef: e.target.value })}
                    />
                  </Field>
                  <Field label="Bank officer email" className="sm:col-span-2" hint="CC'd on bills.">
                    <input
                      className="input"
                      type="email"
                      value={draft.bankOfficerEmail}
                      placeholder="Optional"
                      onChange={(e) => patchDraft({ bankOfficerEmail: e.target.value })}
                    />
                  </Field>
                </div>
              )}
            </div>

            {/* Built stages question surfaced clearly right before the table */}
            {needsHandling && draftProject && (
              <div className="animate-pop rounded-2xl border border-brand-200 bg-brand-50/50 p-5">
                <div className="text-[15px] font-semibold text-ink-900">
                  2. {builtRows.length} stage{builtRows.length === 1 ? " is" : "s are"} already built on {draftProject.tower} — has this buyer already paid for {builtRows.length === 1 ? "it" : "them"}?
                </div>
                <p className="mt-1 text-[13px] leading-relaxed text-ink-600">
                  {builtRows.map((x) => x.row.stageName).join(", ")} (
                  <span className="num font-medium text-ink-900">{formatINR(builtAmount)}</span> incl. GST).
                </p>
                <div className="mt-3.5 grid gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label="Stages already built">
                  {HANDLING_CHOICES.map((choice) => {
                    const active = handling === choice.value;
                    return (
                      <button
                        key={choice.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setHandling(choice.value)}
                        className={cn(
                          "flex h-full cursor-pointer flex-col items-start justify-start rounded-xl border bg-white p-3.5 text-left transition-all duration-200",
                          active ? "border-brand-500 shadow-card ring-1 ring-brand-500" : "border-ink-200 hover:border-ink-400"
                        )}
                      >
                        <span className="flex items-center gap-2 text-[13px] font-semibold text-ink-900">
                          <span
                            className={cn(
                              "grid h-4 w-4 shrink-0 place-items-center rounded-full border transition-colors",
                              active ? "border-brand-500 bg-brand-500" : "border-ink-300"
                            )}
                          >
                            {active && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                          </span>
                          {choice.title}
                        </span>
                        <span className="mt-1.5 block text-xs leading-relaxed text-ink-500">{choice.body}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <h3 className="eyebrow">
                    {needsHandling ? "3." : "2."} Payment stages
                    {draft.extractionMethod === "MANUAL" ? "" : " read from PDF"}
                  </h3>
                  {draft.rows.length > 0 && (
                    <Pill tone={pctOk ? "green" : "red"} dot={false}>
                      {pctOk ? "Adds up to 100%" : `Adds up to ${pctSum.toFixed(1)}%`}
                    </Pill>
                  )}
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={addRow}>
                  <Plus className="h-3.5 w-3.5" />
                  Add a stage
                </button>
              </div>
              <div className="overflow-x-auto rounded-2xl border border-ink-200/80">
                <table className="w-full min-w-[640px] text-[13px]">
                  <thead className="table-head">
                    <tr>
                      <th className="w-8 !px-3">#</th>
                      <th className="!px-2">Stage</th>
                      <th className="w-[76px] !px-2 !text-right">%</th>
                      <th className="!px-3 !text-right">Instalment</th>
                      <th className="!px-3 !text-right">With GST</th>
                      <th className="!px-3">On site</th>
                      <th className="w-8 !px-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {draft.rows.map((row, i) => {
                      const stage = links[i] ?? null;
                      const gst = gstOf(row.baseAmount);
                      return (
                        <tr key={i} className="border-t border-ink-200/60 first:border-t-0">
                          <td className="num px-3 py-1.5 text-ink-400">{i + 1}</td>
                          <td className="px-2 py-1.5">
                            <input
                              className="input input-sm min-w-[230px] border-transparent bg-transparent hover:border-ink-200 focus:bg-white"
                              value={row.stageName}
                              aria-label={`Stage ${i + 1} name`}
                              onChange={(e) => patchRow(i, { stageName: e.target.value })}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              className="input input-sm num text-right"
                              type="number"
                              min={0}
                              max={100}
                              step={0.5}
                              value={row.percentage}
                              aria-label={`Stage ${i + 1} percentage`}
                              onChange={(e) => patchRow(i, { percentage: Number(e.target.value) })}
                            />
                          </td>
                          <td className="num whitespace-nowrap px-3 py-1.5 text-right text-ink-600">{formatINR(row.baseAmount)}</td>
                          <td className="num whitespace-nowrap px-3 py-1.5 text-right font-medium text-ink-900">{formatINR(Math.round(row.baseAmount) + gst)}</td>
                          <td className="whitespace-nowrap px-3 py-1.5">
                            {stage ? (
                              stage.status === "COMPLETED" ? (
                                <Pill tone="neutral" className="!bg-ink-900 !text-white" dot={false}>
                                  Built
                                </Pill>
                              ) : stage.status === "IN_PROGRESS" ? (
                                <Pill tone="brand">Building</Pill>
                              ) : (
                                <Pill tone="neutral">Later</Pill>
                              )
                            ) : (
                              <span className="text-xs text-ink-400" title="No matching construction stage on this tower">
                                No match
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5">
                            <button
                              type="button"
                              onClick={() => removeRow(i)}
                              aria-label={`Remove stage ${i + 1}`}
                              className="grid h-7 w-7 cursor-pointer place-items-center rounded-lg text-ink-300 transition hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {draft.rows.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-5 py-8 text-center">
                          <div className="text-sm font-medium text-ink-900">No payment stages added yet</div>
                          <p className="mx-auto mt-1 max-w-sm text-[13px] leading-relaxed text-ink-500">
                            Add stages one by one, or copy the building&apos;s standard schedule in one click.
                          </p>
                          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                            {draftProject && (
                              <button type="button" className="btn btn-brand btn-sm" onClick={fillFromTowerStages}>
                                Use {draftProject.tower}&apos;s stages
                              </button>
                            )}
                            <button type="button" className="btn btn-secondary btn-sm" onClick={addRow}>
                              <Plus className="h-3.5 w-3.5" />
                              Add a stage
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {draft.rows.length > 0 && (
                    <tfoot>
                      <tr className="border-t border-ink-200/80 bg-ink-25 font-medium">
                        <td className="px-3 py-2.5" />
                        <td className="px-4 py-2.5 text-ink-600">Total</td>
                        <td className={cn("num px-3 py-2.5 text-right", pctOk ? "text-emerald-700" : "text-red-600")}>
                          {pctSum.toFixed(pctSum % 1 === 0 ? 0 : 1)}%
                        </td>
                        <td className="num whitespace-nowrap px-3 py-2.5 text-right text-ink-600">{formatINR(baseSum)}</td>
                        <td className="num whitespace-nowrap px-3 py-2.5 text-right text-ink-900">{formatINR(baseSum + gstSum)}</td>
                        <td colSpan={2} />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* ------------------------------------------------- Detail drawer */}
      <Drawer
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        width="lg"
        eyebrow={detail?.contractNumber}
        title={detail?.buyerName ?? ""}
        subtitle={detail ? `${detail.unitNumber} · ${detail.projectName}, ${detail.tower}` : undefined}
        headerExtra={
          detail && (
            <a
              href={`/api/contracts/${encodeURIComponent(detail.id)}/soa`}
              target="_blank"
              rel="noreferrer"
              className="btn btn-secondary btn-sm"
            >
              <FileDown className="h-3.5 w-3.5" />
              Statement of account (PDF)
            </a>
          )
        }
      >
        {detail && <ContractDetail contract={detail} />}
      </Drawer>
    </div>
  );
}
