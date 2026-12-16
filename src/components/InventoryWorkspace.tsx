"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  ClipboardList,
  ClipboardPlus,
  Download,
  Loader2,
  MinusCircle,
  PackageCheck,
  PackagePlus,
  Plus,
  Search,
  X,
} from "lucide-react";
import { ApiError, apiJson } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { formatDateIN, formatDateTimeIN, formatINR, formatQty } from "@/lib/format";
import { replaceQueryParam, useFlashId } from "@/lib/hooks";
import { INVENTORY_CATEGORIES, INVENTORY_UNITS } from "@/lib/inventory";
import { STOCK_STATUS_LABEL } from "@/lib/status";
import type {
  InventoryItemDTO,
  InventoryUsageEntryDTO,
  MaterialRequestDTO,
  SiteOptionDTO,
  StockStatus,
} from "@/lib/types";
import { InventoryDetailDrawer, type AdjustAction } from "@/components/inventory/InventoryDetailDrawer";
import {
  AddMaterialModal,
  AddStockModal,
  ConfirmOverModal,
  MarkDeliveredModal,
  RecordUsageModal,
  RequestOrderModal,
  type NewMaterialFormState,
  type ReceiveFormState,
  type RequestFormState,
  type UsageFormState,
} from "@/components/inventory/InventoryModals";
import { INVENTORY_LOG_LABEL, StockMeter } from "@/components/inventory/StockMeter";
import { SearchInput } from "@/components/ui/Form";
import { EmptyState } from "@/components/ui/PageHeader";
import { MaterialRequestStatusPill, StockStatusPill } from "@/components/ui/Pills";
import { Segmented } from "@/components/ui/Segmented";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toast";

type ViewTab = "stock" | "log" | "requests";
type Filter = "ALL" | StockStatus;
type LogFilter = "ALL" | "STOCK_OUT" | "STOCK_IN" | "OTHER";
type QuickFlag = "OUT_OF_STOCK" | "OVERFULL" | "AUTO";

function defaultNeededDate(): string {
  const d = new Date(Date.now() + 3 * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const EMPTY_FORM: Omit<NewMaterialFormState, "projectId"> = {
  name: "",
  sku: "",
  category: INVENTORY_CATEGORIES[0] as string,
  unit: INVENTORY_UNITS[0] as string,
  currentQty: "",
  minThreshold: "",
  maxCapacity: "",
  unitCostInr: "",
  supplierName: "",
  storageZone: "",
};

export function InventoryWorkspace({
  initialItems,
  initialLogs,
  initialRequests,
  sites,
  userRole,
  initialView = "stock",
  initialOpenUse = false,
}: {
  initialItems: InventoryItemDTO[];
  initialLogs: InventoryUsageEntryDTO[];
  initialRequests: MaterialRequestDTO[];
  sites: SiteOptionDTO[];
  userRole: "ADMIN" | "INVENTORY";
  initialView?: ViewTab;
  initialOpenUse?: boolean;
}) {
  const toast = useToast();
  const [view, setView] = useState<ViewTab>(initialView);
  const [items, setItems] = useState<InventoryItemDTO[]>(initialItems);
  const [logs, setLogs] = useState<InventoryUsageEntryDTO[]>(initialLogs);
  const [requests, setRequests] = useState<MaterialRequestDTO[]>(initialRequests);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [logFilter, setLogFilter] = useState<LogFilter>("ALL");
  const [site, setSite] = useState("ALL");
  const [query, setQuery] = useState("");
  const [logQuery, setLogQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [flashId, flashItem] = useFlashId();
  const didInitUseRef = useRef(false);

  const firstUsable = initialItems.find((i) => i.currentQty > 0) ?? initialItems[0];
  const [useOpen, setUseOpen] = useState(false);
  const [useForm, setUseForm] = useState<UsageFormState>({
    itemId: firstUsable?.id ?? "",
    quantity: "",
    reason: "",
    usedBy: "",
  });
  const [useError, setUseError] = useState<string | null>(null);

  const [receiveOpen, setReceiveOpen] = useState(false);
  const [receiveForm, setReceiveForm] = useState<ReceiveFormState>({
    itemId: initialItems[0]?.id ?? "",
    quantity: "",
    note: "",
  });
  const [receiveError, setReceiveError] = useState<string | null>(null);

  const [openId, setOpenId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [action, setAction] = useState<AdjustAction>("STOCK_OUT");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const [confirmOverId, setConfirmOverId] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState<NewMaterialFormState>({ ...EMPTY_FORM, projectId: sites[0]?.id ?? "" });
  const [addError, setAddError] = useState<string | null>(null);

  const [reqOpen, setReqOpen] = useState(false);
  const [reqForm, setReqForm] = useState<RequestFormState>({
    itemId: initialItems[0]?.id ?? "",
    quantity: "",
    neededBy: defaultNeededDate(),
    note: "",
  });
  const [reqError, setReqError] = useState<string | null>(null);

  const [deliverReqId, setDeliverReqId] = useState<string | null>(null);
  const [challanRef, setChallanRef] = useState("");
  const [deliverError, setDeliverError] = useState<string | null>(null);

  // Open "Record material used" once when arriving from Home's quick action (?action=use), then clear param.
  useEffect(() => {
    if (didInitUseRef.current) return;
    didInitUseRef.current = true;
    if (initialOpenUse && initialItems.length > 0) {
      const target = initialItems.find((i) => i.currentQty > 0) ?? initialItems[0];
      setUseForm({ itemId: target.id, quantity: "", reason: "", usedBy: "" });
      setUseError(null);
      setUseOpen(true);
      replaceQueryParam("action", null);
    }
  }, [initialOpenUse, initialItems]);

  const current = items.find((i) => i.id === openId) ?? null;
  const confirmOver = items.find((i) => i.id === confirmOverId) ?? null;
  const deliverTarget = requests.find((r) => r.id === deliverReqId) ?? null;
  const useItem = items.find((i) => i.id === useForm.itemId) ?? null;
  const receiveItem = items.find((i) => i.id === receiveForm.itemId) ?? null;

  const pendingRequestCount = useMemo(() => requests.filter((r) => r.status === "PENDING").length, [requests]);
  const openRequestCount = useMemo(
    () => requests.filter((r) => r.status === "PENDING" || r.status === "APPROVED").length,
    [requests]
  );
  const usageEntryCount = useMemo(() => logs.filter((l) => l.action === "STOCK_OUT").length, [logs]);

  function changeView(next: ViewTab) {
    setView(next);
    replaceQueryParam("view", next === "stock" ? null : next);
    replaceQueryParam("action", null);
  }

  function openRecordUsage(preset?: InventoryItemDTO) {
    const target = preset ?? items.find((i) => i.currentQty > 0) ?? items[0];
    setUseForm({ itemId: target?.id ?? "", quantity: "", reason: "", usedBy: "" });
    setUseError(null);
    setUseOpen(true);
  }

  function openRecordDelivery(preset?: InventoryItemDTO) {
    const target = preset ?? items[0];
    setReceiveForm({ itemId: target?.id ?? "", quantity: "", note: "" });
    setReceiveError(null);
    setReceiveOpen(true);
  }

  function openNewRequest(preset?: InventoryItemDTO) {
    const target = preset ?? items[0];
    const suggested = target ? Math.max(1, Math.round(target.maxCapacity - target.currentQty)) : 100;
    setReqForm({
      itemId: target?.id ?? "",
      quantity: String(suggested),
      neededBy: defaultNeededDate(),
      note: "",
    });
    setReqError(null);
    setReqOpen(true);
  }

  const scoped = useMemo(() => (site === "ALL" ? items : items.filter((i) => i.projectId === site)), [items, site]);

  const counts = useMemo(
    () => ({
      ALL: scoped.length,
      OUT_OF_STOCK: scoped.filter((i) => i.status === "OUT_OF_STOCK").length,
      LOW_STOCK: scoped.filter((i) => i.status === "LOW_STOCK").length,
      OVERFULL: scoped.filter((i) => i.status === "OVERFULL").length,
      OPTIMAL: scoped.filter((i) => i.status === "OPTIMAL").length,
    }),
    [scoped]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scoped.filter((item) => {
      if (filter !== "ALL" && item.status !== filter) return false;
      if (!q) return true;
      return [item.name, item.sku, item.storageZone, item.supplierName, item.category, item.managerNote ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [scoped, filter, query]);

  const filteredLogs = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    return logs.filter((entry) => {
      if (site !== "ALL" && entry.projectId !== site) return false;
      if (logFilter === "STOCK_OUT" && entry.action !== "STOCK_OUT") return false;
      if (logFilter === "STOCK_IN" && entry.action !== "STOCK_IN") return false;
      if (logFilter === "OTHER" && (entry.action === "STOCK_OUT" || entry.action === "STOCK_IN")) return false;
      if (!q) return true;
      return [entry.itemName, entry.tower, entry.projectName, entry.note ?? "", entry.userName ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [logs, logFilter, logQuery, site]);

  function replaceItem(next: InventoryItemDTO, nextLogs?: InventoryUsageEntryDTO[]) {
    setItems((list) => list.map((i) => (i.id === next.id ? next : i)));
    if (nextLogs) setLogs(nextLogs);
    flashItem(next.id);
  }

  function openItem(item: InventoryItemDTO, presetAction: AdjustAction = "STOCK_OUT") {
    setOpenId(item.id);
    setAction(presetAction);
    setAmount("");
    setNote("");
    setAdjustError(null);
    setDrawerOpen(true);
  }

  async function patchItem(
    id: string,
    body: Record<string, unknown>
  ): Promise<{ item: InventoryItemDTO; logs?: InventoryUsageEntryDTO[] }> {
    const data = await apiJson<{ item?: InventoryItemDTO; logs?: InventoryUsageEntryDTO[] }>(
      `/api/inventory/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        fallbackError: "The stock could not be updated.",
        body,
      }
    );
    if (!data.item) throw new Error("The stock could not be updated.");
    return { item: data.item, logs: data.logs };
  }

  async function applyFlag(item: InventoryItemDTO, flag: QuickFlag) {
    setBusyId(item.id);
    try {
      const { item: next, logs: nextLogs } = await patchItem(item.id, { mode: "QUICK_FLAG", flag });
      replaceItem(next, nextLogs);
      toast({
        title:
          flag === "AUTO"
            ? `${item.name} is back to ${STOCK_STATUS_LABEL[next.status]}`
            : `${item.name} marked ${STOCK_STATUS_LABEL[next.status]}`,
        description:
          flag === "OUT_OF_STOCK"
            ? "The owner can see this on the home screen."
            : flag === "OVERFULL"
            ? "Hold further deliveries until the yard clears."
            : undefined,
      });
    } catch (err) {
      toast({ title: "Not updated", description: err instanceof Error ? err.message : undefined, tone: "error" });
    } finally {
      setBusyId(null);
    }
  }

  function handleMark(item: InventoryItemDTO, target: "OVER" | "OK" | "OVERFULL") {
    if (busyId) return;
    if (target === "OVER") {
      if (item.status === "OUT_OF_STOCK") return;
      if (item.currentQty > 0) setConfirmOverId(item.id);
      else void applyFlag(item, "OUT_OF_STOCK");
      return;
    }
    if (target === "OVERFULL") {
      if (item.status !== "OVERFULL") void applyFlag(item, "OVERFULL");
      return;
    }
    if (item.currentQty <= 0) {
      openRecordDelivery(item);
      toast({ title: "Add the delivery first", description: "Enter how much arrived to bring it back in stock.", tone: "info" });
      return;
    }
    if (item.manualOverrideStatus) void applyFlag(item, "AUTO");
  }

  async function submitUsage(event: FormEvent) {
    event.preventDefault();
    setUseError(null);
    const useQtyNum = Number(useForm.quantity);
    if (!useItem) {
      setUseError("Please pick a material.");
      return;
    }
    if (!Number.isFinite(useQtyNum) || useQtyNum <= 0) {
      setUseError("Enter how much was used.");
      return;
    }
    if (useQtyNum > useItem.currentQty) {
      setUseError(`Only ${formatQty(useItem.currentQty)} ${useItem.unit} are left in stock.`);
      return;
    }
    if (useForm.reason.trim().length < 2) {
      setUseError("Please mention what it was used for (or tap one of the quick reasons above).");
      return;
    }
    setBusyId("use:save");
    try {
      const { item: next, logs: nextLogs } = await patchItem(useItem.id, {
        mode: "ADJUST_STOCK",
        action: "STOCK_OUT",
        quantity: useQtyNum,
        note: useForm.reason.trim(),
        usedBy: useForm.usedBy.trim() || undefined,
      });
      replaceItem(next, nextLogs);
      setUseOpen(false);
      toast({
        title: `Recorded: ${formatQty(useQtyNum)} ${useItem.unit} used`,
        description: `${useItem.name} now has ${formatQty(next.currentQty)} ${next.unit} left (${useForm.reason.trim()}).`,
      });
    } catch (err) {
      setUseError(err instanceof Error ? err.message : "Could not save usage entry.");
    } finally {
      setBusyId(null);
    }
  }

  async function submitReceive(event: FormEvent) {
    event.preventDefault();
    setReceiveError(null);
    const receiveQtyNum = Number(receiveForm.quantity);
    if (!receiveItem) {
      setReceiveError("Please pick a material.");
      return;
    }
    if (!Number.isFinite(receiveQtyNum) || receiveQtyNum <= 0) {
      setReceiveError("Enter how much arrived.");
      return;
    }
    setBusyId("receive:save");
    try {
      const { item: next, logs: nextLogs } = await patchItem(receiveItem.id, {
        mode: "ADJUST_STOCK",
        action: "STOCK_IN",
        quantity: receiveQtyNum,
        note: receiveForm.note.trim() || `Delivery received from ${receiveItem.supplierName}`,
      });
      replaceItem(next, nextLogs);
      setReceiveOpen(false);
      toast({
        title: `Added ${formatQty(receiveQtyNum)} ${receiveItem.unit}`,
        description: `${receiveItem.name} now has ${formatQty(next.currentQty)} ${next.unit} in stock.`,
      });
    } catch (err) {
      setReceiveError(err instanceof Error ? err.message : "Could not save delivery.");
    } finally {
      setBusyId(null);
    }
  }

  async function submitAdjust(event: FormEvent) {
    event.preventDefault();
    if (!current) return;
    const amountValue = Number(amount);
    const amountValid = amount.trim() !== "" && Number.isFinite(amountValue) && amountValue >= 0;
    if (!amountValid || (action !== "AUDIT_ADJUST" && amountValue <= 0)) {
      setAdjustError("Enter a quantity.");
      return;
    }
    if (action === "STOCK_OUT" && amountValue > current.currentQty) {
      setAdjustError(`Only ${formatQty(current.currentQty)} ${current.unit} in stock.`);
      return;
    }
    setAdjustError(null);
    setBusyId(current.id);
    try {
      const { item: next, logs: nextLogs } = await patchItem(current.id, {
        mode: "ADJUST_STOCK",
        action,
        quantity: amountValue,
        note: note.trim() || undefined,
      });
      replaceItem(next, nextLogs);
      setAmount("");
      setNote("");
      toast({
        title: `${current.name}: ${formatQty(next.currentQty)} ${next.unit}`,
        description: `Status is now ${STOCK_STATUS_LABEL[next.status]}.`,
      });
    } catch (err) {
      setAdjustError(err instanceof Error ? err.message : "The stock could not be updated.");
    } finally {
      setBusyId(null);
    }
  }

  async function submitRequest(event: FormEvent) {
    event.preventDefault();
    setReqError(null);
    const qtyNum = Number(reqForm.quantity);
    if (!reqForm.itemId || !Number.isFinite(qtyNum) || qtyNum <= 0) {
      setReqError("Enter a valid material and quantity.");
      return;
    }
    setBusyId("req:new");
    try {
      const data = await apiJson<{ request?: MaterialRequestDTO }>("/api/inventory/requests", {
        method: "POST",
        fallbackError: "The request could not be sent.",
        body: {
          itemId: reqForm.itemId,
          quantity: qtyNum,
          neededBy: reqForm.neededBy,
          note: reqForm.note.trim() || undefined,
        },
      });
      if (!data.request) {
        setReqError("The request could not be sent.");
        return;
      }
      setRequests((list) => [data.request!, ...list]);
      setReqOpen(false);
      changeView("requests");
      toast({
        title: `Order request ${data.request.requestNumber} sent`,
        description:
          userRole === "ADMIN"
            ? `${formatQty(data.request.quantity)} ${data.request.itemUnit} of ${data.request.itemName}.`
            : "Sent to the owner for approval.",
      });
    } catch (err) {
      setReqError(err instanceof ApiError ? err.message : "Could not reach the server. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function reviewRequest(req: MaterialRequestDTO, decision: "APPROVE" | "DECLINE") {
    setBusyId(`req:${req.id}`);
    try {
      const data = await apiJson<{ request?: MaterialRequestDTO }>(
        `/api/inventory/requests/${encodeURIComponent(req.id)}`,
        {
          method: "PATCH",
          fallbackError: "Please try again.",
          body: { action: decision },
        }
      );
      if (!data.request) {
        toast({ title: "Not updated", description: "Please try again.", tone: "error" });
        return;
      }
      setRequests((list) => list.map((r) => (r.id === data.request!.id ? data.request! : r)));
      toast({
        title: decision === "APPROVE" ? `${req.requestNumber} approved` : `${req.requestNumber} declined`,
        description:
          decision === "APPROVE"
            ? `Site manager can now log delivery of ${formatQty(req.quantity)} ${req.itemUnit}.`
            : `${req.itemName} request closed.`,
      });
    } catch (err) {
      toast({
        title: "Not updated",
        description: err instanceof ApiError ? err.message : "Could not reach the server.",
        tone: "error",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function submitDelivery(event: FormEvent) {
    event.preventDefault();
    if (!deliverTarget) return;
    if (challanRef.trim().length < 2) {
      setDeliverError("Enter the supplier bill or delivery challan number.");
      return;
    }
    setBusyId(`req:${deliverTarget.id}`);
    setDeliverError(null);
    try {
      const data = await apiJson<{
        request?: MaterialRequestDTO;
        item?: InventoryItemDTO;
        logs?: InventoryUsageEntryDTO[];
      }>(`/api/inventory/requests/${encodeURIComponent(deliverTarget.id)}`, {
        method: "PATCH",
        fallbackError: "Could not log delivery.",
        body: { action: "MARK_DELIVERED", challanRef: challanRef.trim() },
      });
      if (!data.request) {
        setDeliverError("Could not log delivery.");
        return;
      }
      setRequests((list) => list.map((r) => (r.id === data.request!.id ? data.request! : r)));
      if (data.item) replaceItem(data.item, data.logs);
      setDeliverReqId(null);
      setChallanRef("");
      toast({
        title: `Delivery recorded (${challanRef.trim()})`,
        description: `Added ${formatQty(deliverTarget.quantity)} ${deliverTarget.itemUnit} to ${deliverTarget.itemName}.`,
      });
    } catch (err) {
      setDeliverError(err instanceof ApiError ? err.message : "Could not reach the server. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function submitAdd(event: FormEvent) {
    event.preventDefault();
    setAddError(null);
    setBusyId("new");
    try {
      const data = await apiJson<{ item?: InventoryItemDTO }>("/api/inventory", {
        method: "POST",
        fallbackError: "The material could not be added.",
        body: {
          sku: form.sku,
          projectId: form.projectId,
          name: form.name,
          category: form.category,
          unit: form.unit,
          currentQty: Number(form.currentQty) || 0,
          minThreshold: Number(form.minThreshold) || 0,
          maxCapacity: Number(form.maxCapacity) || 0,
          unitCostInr: Number(form.unitCostInr) || 0,
          supplierName: form.supplierName,
          storageZone: form.storageZone,
        },
      });
      if (!data.item) {
        setAddError("The material could not be added.");
        return;
      }
      const created = data.item;
      setItems((list) => [created, ...list]);
      flashItem(created.id);
      setAddOpen(false);
      setForm({ ...EMPTY_FORM, projectId: form.projectId });
      toast({ title: `${created.name} added`, description: `${formatQty(created.currentQty)} ${created.unit} at ${created.tower}.` });
    } catch (err) {
      setAddError(err instanceof ApiError ? err.message : "Could not reach the server. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  function rowKey(event: KeyboardEvent<HTMLTableRowElement>, item: InventoryItemDTO) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openItem(item);
    }
  }

  return (
    <div className="stagger space-y-5">
      {/* -------------------------------------- Primary action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<ViewTab>
          ariaLabel="Inventory view"
          value={view}
          onChange={changeView}
          options={[
            { value: "stock", label: "Materials", count: items.length },
            { value: "log", label: "Usage log", count: usageEntryCount, dotClassName: "bg-brand-500" },
            {
              value: "requests",
              label: "Order requests",
              count: openRequestCount,
              dotClassName: pendingRequestCount > 0 ? "bg-amber-500" : undefined,
            },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-brand" disabled={items.length === 0} onClick={() => openRecordUsage()}>
            <MinusCircle className="h-4 w-4" />
            Record usage
          </button>
          <button type="button" className="btn btn-secondary" disabled={items.length === 0} onClick={() => openRecordDelivery()}>
            <PackagePlus className="h-4 w-4 text-emerald-700" />
            Add stock
          </button>
          {view === "requests" ? (
            <button type="button" className="btn btn-primary" disabled={items.length === 0} onClick={() => openNewRequest()}>
              <ClipboardPlus className="h-4 w-4" />
              Request order
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setAddError(null);
                setAddOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              New material
            </button>
          )}
          <a
            href="/api/inventory/export"
            className="btn btn-ghost btn-icon"
            title="Download Excel / CSV stock sheet"
            aria-label="Download stock sheet CSV"
          >
            <Download className="h-4 w-4" />
          </a>
        </div>
      </div>

      {/* -------------------------------------- Quick glance strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            changeView("stock");
            setFilter(filter === "OUT_OF_STOCK" ? "ALL" : "OUT_OF_STOCK");
          }}
          className={cn(
            "card card-hover cursor-pointer p-4 text-left",
            view === "stock" && filter === "OUT_OF_STOCK" && "border-red-300 ring-1 ring-red-200"
          )}
        >
          <div className="flex items-center gap-2 text-xs font-medium text-ink-500">
            <span className="dot bg-red-500" />
            Out of stock
          </div>
          <div className="num mt-2 text-2xl font-semibold text-red-600">{counts.OUT_OF_STOCK}</div>
        </button>
        <button
          type="button"
          onClick={() => {
            changeView("stock");
            setFilter(filter === "LOW_STOCK" ? "ALL" : "LOW_STOCK");
          }}
          className={cn(
            "card card-hover cursor-pointer p-4 text-left",
            view === "stock" && filter === "LOW_STOCK" && "border-amber-300 ring-1 ring-amber-200"
          )}
        >
          <div className="flex items-center gap-2 text-xs font-medium text-ink-500">
            <span className="dot bg-amber-500" />
            Running low
          </div>
          <div className="num mt-2 text-2xl font-semibold text-amber-700">{counts.LOW_STOCK}</div>
        </button>
        <button
          type="button"
          onClick={() => {
            changeView("stock");
            setFilter(filter === "OVERFULL" ? "ALL" : "OVERFULL");
          }}
          className={cn(
            "card card-hover cursor-pointer p-4 text-left",
            view === "stock" && filter === "OVERFULL" && "border-blue-300 ring-1 ring-blue-200"
          )}
        >
          <div className="flex items-center gap-2 text-xs font-medium text-ink-500">
            <span className="dot bg-blue-600" />
            Too full
          </div>
          <div className="num mt-2 text-2xl font-semibold text-blue-700">{counts.OVERFULL}</div>
        </button>
        <button
          type="button"
          onClick={() => changeView("log")}
          className={cn(
            "card card-hover cursor-pointer p-4 text-left",
            view === "log" && "border-brand-300 ring-1 ring-brand-200"
          )}
        >
          <div className="flex items-center gap-2 text-xs font-medium text-ink-500">
            <span className="dot bg-brand-500" />
            Usage entries
          </div>
          <div className="num mt-2 text-2xl font-semibold text-brand-700">{usageEntryCount}</div>
        </button>
      </div>

      {/* ================================================= VIEW 1: USAGE LOG */}
      {view === "log" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented<LogFilter>
              ariaLabel="Filter usage log"
              value={logFilter}
              onChange={setLogFilter}
              options={[
                { value: "ALL", label: "All entries", count: logs.length },
                { value: "STOCK_OUT", label: "Used on site", count: usageEntryCount, dotClassName: "bg-brand-500" },
                { value: "STOCK_IN", label: "Deliveries", dotClassName: "bg-emerald-600" },
                { value: "OTHER", label: "Status changes" },
              ]}
            />
            <div className="flex flex-wrap items-center gap-2.5">
              <SearchInput
                value={logQuery}
                onChange={setLogQuery}
                placeholder="Search material or reason"
                ariaLabel="Search usage log"
                className="w-56 sm:w-64"
              />
              <Select
                ariaLabel="Site"
                value={site}
                onChange={setSite}
                align="end"
                className="w-auto min-w-[132px]"
                options={[
                  { value: "ALL", label: "All sites" },
                  ...sites.map((s) => ({ value: s.id, label: `${s.name}, ${s.tower}` })),
                ]}
              />
            </div>
          </div>

          <section className="card overflow-hidden">
            {filteredLogs.length === 0 ? (
              <EmptyState
                icon={<ClipboardList className="h-5 w-5" />}
                title="No entries match"
                body="Click Record usage above whenever cement, steel, sand or any other material is used on site."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-sm">
                  <thead className="table-head">
                    <tr>
                      <th className="sm:!pl-6">Material &amp; site</th>
                      <th className="!text-right">Quantity</th>
                      <th>Reason / used for</th>
                      <th className="!text-right">Left after</th>
                      <th className="sm:!pr-6">Recorded by</th>
                    </tr>
                  </thead>
                  <tbody className="stagger-rows">
                    {filteredLogs.map((entry) => {
                      const isUsed = entry.action === "STOCK_OUT";
                      const isIn = entry.action === "STOCK_IN";
                      return (
                        <tr key={entry.id} className="border-t border-ink-200/60 first:border-t-0">
                          <td className="px-5 py-3.5 sm:pl-6">
                            <div className="font-medium text-ink-900">{entry.itemName}</div>
                            <div className="text-xs text-ink-500">
                              {entry.projectName} · {entry.tower}
                            </div>
                          </td>
                          <td className="num whitespace-nowrap px-5 py-3.5 text-right">
                            {isUsed ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">
                                <ArrowUpRight className="h-3 w-3" />
                                Used {formatQty(Math.abs(entry.quantityDelta))} {entry.unit}
                              </span>
                            ) : isIn ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                                <ArrowDownLeft className="h-3 w-3" />
                                +{formatQty(Math.abs(entry.quantityDelta))} {entry.unit}
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-full bg-ink-100 px-2.5 py-0.5 text-xs font-medium text-ink-600">
                                {INVENTORY_LOG_LABEL[entry.action] ?? entry.action}
                              </span>
                            )}
                          </td>
                          <td className="max-w-md px-5 py-3.5 text-[13.5px] leading-snug text-ink-800">
                            {entry.note || "No reason noted"}
                          </td>
                          <td className="num whitespace-nowrap px-5 py-3.5 text-right text-xs text-ink-600">
                            <span className="font-semibold text-ink-900">{formatQty(entry.newQty)}</span> {entry.unit}
                          </td>
                          <td className="whitespace-nowrap px-5 py-3.5 text-xs text-ink-500 sm:pr-6">
                            <div className="font-medium text-ink-700">{entry.userName ?? "Site team"}</div>
                            <div className="text-ink-400">{formatDateTimeIN(entry.createdAt)}</div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : view === "requests" ? (
        /* ============================================ VIEW 2: ORDER REQUESTS */
        <section className="card overflow-hidden">
          {requests.length === 0 ? (
            <EmptyState
              icon={<ClipboardPlus className="h-5 w-5" />}
              title="No order requests yet"
              body="When a material runs low or finishes, click Request order to send it to the owner for approval."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-sm">
                <thead className="table-head">
                  <tr>
                    <th className="sm:!pl-6">Material &amp; note</th>
                    <th className="!text-right">Quantity</th>
                    <th className="!text-right">Est. cost</th>
                    <th>Needed by</th>
                    <th>Status</th>
                    <th className="sm:!pr-6" />
                  </tr>
                </thead>
                <tbody className="stagger-rows">
                  {requests.map((req) => {
                    const rowBusy = busyId === `req:${req.id}`;
                    return (
                      <tr key={req.id} className="border-t border-ink-200/60 first:border-t-0">
                        <td className="px-5 py-4 sm:pl-6">
                          <div className="font-medium text-ink-900">{req.itemName}</div>
                          <div className="mt-0.5 text-xs text-ink-500">
                            <span className="ref whitespace-nowrap text-ink-400">{req.requestNumber}</span> · {req.projectName},{" "}
                            {req.tower} · Asked by {req.requestedByName}
                          </div>
                          {req.note && <div className="mt-1 text-xs text-ink-600">{req.note}</div>}
                          {req.challanRef && (
                            <div className="ref mt-1 text-xs text-emerald-700">
                              Challan / bill: {req.challanRef} · {formatDateIN(req.deliveredAt)}
                            </div>
                          )}
                        </td>
                        <td className="num whitespace-nowrap px-5 py-4 text-right font-medium text-ink-900">
                          {formatQty(req.quantity)} {req.itemUnit}
                        </td>
                        <td className="num whitespace-nowrap px-5 py-4 text-right text-ink-700">
                          {formatINR(req.estimatedCost, { compact: true })}
                        </td>
                        <td className="num whitespace-nowrap px-5 py-4 text-ink-600">{formatDateIN(req.neededBy)}</td>
                        <td className="whitespace-nowrap px-5 py-4">
                          <MaterialRequestStatusPill status={req.status} />
                          {req.reviewedByName && req.status !== "PENDING" && (
                            <div className="mt-1 text-[11px] text-ink-400">by {req.reviewedByName}</div>
                          )}
                        </td>
                        <td className="whitespace-nowrap py-4 pl-2 pr-5 text-right sm:pr-6">
                          {req.status === "PENDING" && userRole === "ADMIN" && (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                className="btn btn-brand btn-sm"
                                disabled={rowBusy}
                                onClick={() => void reviewRequest(req, "APPROVE")}
                              >
                                {rowBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                                Approve
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                disabled={rowBusy}
                                onClick={() => void reviewRequest(req, "DECLINE")}
                              >
                                <X className="h-3.5 w-3.5" />
                                Decline
                              </button>
                            </div>
                          )}
                          {req.status === "PENDING" && userRole !== "ADMIN" && (
                            <span className="text-xs text-ink-400">Waiting for owner</span>
                          )}
                          {req.status === "APPROVED" && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={rowBusy}
                              onClick={() => {
                                setDeliverReqId(req.id);
                                setChallanRef("");
                                setDeliverError(null);
                              }}
                            >
                              <PackageCheck className="h-3.5 w-3.5 text-emerald-700" />
                              Mark delivered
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
      ) : (
        /* ============================================== VIEW 3: ALL MATERIALS */
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented<Filter>
              ariaLabel="Filter by stock status"
              value={filter}
              onChange={setFilter}
              options={[
                { value: "ALL", label: "All", count: counts.ALL },
                { value: "OUT_OF_STOCK", label: "Over", count: counts.OUT_OF_STOCK, dotClassName: "bg-red-500" },
                { value: "LOW_STOCK", label: "Low", count: counts.LOW_STOCK, dotClassName: "bg-amber-500" },
                { value: "OVERFULL", label: "Overfull", count: counts.OVERFULL, dotClassName: "bg-blue-600" },
                { value: "OPTIMAL", label: "OK", count: counts.OPTIMAL, dotClassName: "bg-emerald-500" },
              ]}
            />
            <div className="flex flex-wrap items-center gap-2.5">
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder="Search materials"
                ariaLabel="Search materials"
                className="w-48 sm:w-56"
              />
              <Select
                ariaLabel="Site"
                value={site}
                onChange={setSite}
                align="end"
                className="w-auto min-w-[132px]"
                options={[
                  { value: "ALL", label: "All sites" },
                  ...sites.map((s) => ({ value: s.id, label: `${s.name}, ${s.tower}` })),
                ]}
              />
            </div>
          </div>

          <section className="card overflow-hidden">
            {filtered.length === 0 ? (
              <EmptyState
                icon={<Search className="h-5 w-5" />}
                title={items.length === 0 ? "No materials yet" : "Nothing matches"}
                body={items.length === 0 ? "Click New material to add your first item." : "Try another filter, site or search."}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[840px] text-sm">
                  <thead className="table-head">
                    <tr>
                      <th className="sm:!pl-6">Material &amp; yard</th>
                      <th className="w-[210px]">Left in stock</th>
                      <th>Status</th>
                      <th>Quick actions</th>
                      <th className="w-9 sm:!pr-6" />
                    </tr>
                  </thead>
                  <tbody className="stagger-rows" key={`${filter}-${site}`}>
                    {filtered.map((item) => {
                      const busy = busyId === item.id;
                      return (
                        <tr
                          key={item.id}
                          tabIndex={0}
                          onClick={() => openItem(item)}
                          onKeyDown={(event) => rowKey(event, item)}
                          className={cn(
                            "row-hover cursor-pointer border-t border-ink-200/60 outline-none focus-visible:bg-ink-50",
                            item.id === flashId && "animate-flash"
                          )}
                        >
                          <td className="px-5 py-3.5 sm:pl-6">
                            <div className="font-medium text-ink-900">{item.name}</div>
                            <div className="text-xs text-ink-500">
                              {item.projectName} · {item.storageZone}
                            </div>
                            {item.managerNote && (
                              <div className="mt-1 max-w-xs truncate text-[11.5px] text-ink-400">
                                Last note: {item.managerNote}
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="num mb-2 text-[13px]">
                              <span className="font-semibold text-ink-900">{formatQty(item.currentQty)}</span>
                              <span className="text-ink-400">
                                {" "}
                                of {formatQty(item.maxCapacity)} {item.unit}
                              </span>
                            </div>
                            <StockMeter item={item} />
                          </td>
                          <td className="whitespace-nowrap px-5 py-3.5">
                            <StockStatusPill status={item.status} />
                          </td>
                          <td
                            className="whitespace-nowrap px-5 py-3.5"
                            onClick={(event) => event.stopPropagation()}
                            onKeyDown={(event) => event.stopPropagation()}
                          >
                            <div className="flex items-center gap-1.5">
                              {item.currentQty > 0 ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => openRecordUsage(item)}
                                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-2.5 text-xs font-medium text-brand-700 transition hover:bg-brand-100 disabled:opacity-50"
                                >
                                  <MinusCircle className="h-3.5 w-3.5" />
                                  Used
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => openNewRequest(item)}
                                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-2.5 text-xs font-medium text-brand-700 transition hover:bg-brand-100 disabled:opacity-50"
                                >
                                  <ClipboardPlus className="h-3.5 w-3.5" />
                                  Order
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => openRecordDelivery(item)}
                                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-ink-200 bg-white px-2.5 text-xs font-medium text-ink-700 transition hover:border-ink-300 hover:bg-ink-25 disabled:opacity-50"
                              >
                                <Plus className="h-3.5 w-3.5 text-emerald-700" />
                                Add
                              </button>
                              <div
                                className="ml-1 inline-flex items-center rounded-lg bg-ink-100 p-0.5"
                                role="group"
                                aria-label={`Mark ${item.name} status`}
                              >
                                {(
                                  [
                                    { key: "OVER", label: "Over", on: item.status === "OUT_OF_STOCK", cls: "bg-red-600 text-white" },
                                    { key: "OK", label: "OK", on: item.status === "OPTIMAL", cls: "bg-white text-ink-900 shadow-card" },
                                    { key: "OVERFULL", label: "Full", on: item.status === "OVERFULL", cls: "bg-blue-600 text-white" },
                                  ] as const
                                ).map((option) => (
                                  <button
                                    key={option.key}
                                    type="button"
                                    aria-pressed={option.on}
                                    disabled={busy}
                                    onClick={() => handleMark(item, option.key)}
                                    className={cn(
                                      "h-7 cursor-pointer rounded-md px-2 text-[11.5px] font-medium transition-all",
                                      option.on ? option.cls : "text-ink-500 hover:text-ink-900"
                                    )}
                                  >
                                    {option.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 pr-5 text-ink-300 sm:pr-6">
                            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ChevronRight className="h-4 w-4" />}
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

      <RecordUsageModal
        open={useOpen}
        onClose={() => busyId !== "use:save" && setUseOpen(false)}
        items={items}
        form={useForm}
        onChange={(next) => {
          setUseForm(next);
          setUseError(null);
        }}
        error={useError}
        busy={busyId === "use:save"}
        onSubmit={submitUsage}
      />

      <AddStockModal
        open={receiveOpen}
        onClose={() => busyId !== "receive:save" && setReceiveOpen(false)}
        items={items}
        form={receiveForm}
        onChange={(next) => {
          setReceiveForm(next);
          setReceiveError(null);
        }}
        error={receiveError}
        busy={busyId === "receive:save"}
        onSubmit={submitReceive}
      />

      <InventoryDetailDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        item={current}
        action={action}
        onActionChange={(next) => {
          setAction(next);
          setAdjustError(null);
        }}
        amount={amount}
        onAmountChange={(val) => {
          setAmount(val);
          setAdjustError(null);
        }}
        note={note}
        onNoteChange={setNote}
        adjustError={adjustError}
        busy={current !== null && busyId === current.id}
        onSubmit={submitAdjust}
        onRequestOrder={(item) => {
          setDrawerOpen(false);
          openNewRequest(item);
        }}
      />

      <ConfirmOverModal
        item={confirmOver}
        onClose={() => setConfirmOverId(null)}
        onConfirm={(item) => void applyFlag(item, "OUT_OF_STOCK")}
      />

      <AddMaterialModal
        open={addOpen}
        onClose={() => busyId !== "new" && setAddOpen(false)}
        sites={sites}
        form={form}
        onChange={setForm}
        error={addError}
        busy={busyId === "new"}
        onSubmit={submitAdd}
      />

      <RequestOrderModal
        open={reqOpen}
        onClose={() => busyId !== "req:new" && setReqOpen(false)}
        items={items}
        form={reqForm}
        onChange={setReqForm}
        error={reqError}
        busy={busyId === "req:new"}
        onSubmit={submitRequest}
      />

      <MarkDeliveredModal
        request={deliverTarget}
        onClose={() => !busyId?.startsWith("req:") && setDeliverReqId(null)}
        challanRef={challanRef}
        onChallanChange={setChallanRef}
        error={deliverError}
        busy={deliverTarget !== null && busyId === `req:${deliverTarget.id}`}
        onSubmit={submitDelivery}
      />
    </div>
  );
}
