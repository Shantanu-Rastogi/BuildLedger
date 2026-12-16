"use client";

import type { FormEvent } from "react";
import { Check, Loader2, PackageCheck, PackagePlus } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatINR, formatQty, round2 } from "@/lib/format";
import { INVENTORY_CATEGORIES, INVENTORY_UNITS } from "@/lib/inventory";
import type { InventoryItemDTO, MaterialRequestDTO, SiteOptionDTO } from "@/lib/types";
import { Field, FormError } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Overlay";
import { Select } from "@/components/ui/Select";

const USAGE_REASONS = [
  "Slab casting",
  "Brickwork & plaster",
  "Column & beam work",
  "Flooring & tiling",
  "Waterproofing",
  "Plumbing / electrical",
  "Site repair",
];

export interface UsageFormState {
  itemId: string;
  quantity: string;
  reason: string;
  usedBy: string;
}

export interface ReceiveFormState {
  itemId: string;
  quantity: string;
  note: string;
}

export interface NewMaterialFormState {
  projectId: string;
  name: string;
  sku: string;
  category: string;
  unit: string;
  currentQty: string;
  minThreshold: string;
  maxCapacity: string;
  unitCostInr: string;
  supplierName: string;
  storageZone: string;
}

export interface RequestFormState {
  itemId: string;
  quantity: string;
  neededBy: string;
  note: string;
}

export function RecordUsageModal({
  open,
  onClose,
  items,
  form,
  onChange,
  error,
  busy,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  items: InventoryItemDTO[];
  form: UsageFormState;
  onChange: (next: UsageFormState) => void;
  error: string | null;
  busy: boolean;
  onSubmit: (event: FormEvent) => void;
}) {
  const item = items.find((i) => i.id === form.itemId) ?? null;
  const qtyNum = Number(form.quantity);
  const remaining =
    item && form.quantity.trim() !== "" && Number.isFinite(qtyNum) && qtyNum > 0
      ? round2(item.currentQty - qtyNum)
      : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="md"
      title="Record material used"
      subtitle="Enter how much was taken from the yard and what work it was used for. Stock updates automatically."
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="1. Which material was used?" as="div">
          <Select
            ariaLabel="Which material was used"
            value={form.itemId}
            onChange={(itemId) => onChange({ ...form, itemId })}
            options={items.map((i) => ({
              value: i.id,
              label: `${i.name} (${i.tower}) — ${formatQty(i.currentQty)} ${i.unit} left`,
            }))}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`2. How much was used? (${item?.unit ?? "Units"})`}>
            <input
              className="input num text-base font-medium"
              type="number"
              min={0.01}
              step="any"
              required
              value={form.quantity}
              onChange={(e) => onChange({ ...form, quantity: e.target.value })}
              placeholder="e.g. 50"
            />
            {item && (
              <span className="num mt-1.5 block text-xs">
                {remaining !== null && remaining >= 0 ? (
                  <span className="text-emerald-700">
                    Left after this: <strong>{formatQty(remaining)} {item.unit}</strong>
                  </span>
                ) : remaining !== null && remaining < 0 ? (
                  <span className="text-red-600">
                    Only {formatQty(item.currentQty)} {item.unit} available in stock.
                  </span>
                ) : (
                  <span className="text-ink-500">
                    Currently in stock: {formatQty(item.currentQty)} {item.unit}
                  </span>
                )}
              </span>
            )}
          </Field>

          <Field label="Floor or contractor (optional)">
            <input
              className="input"
              value={form.usedBy}
              onChange={(e) => onChange({ ...form, usedBy: e.target.value })}
              placeholder="e.g. 5th floor, Contractor Ramesh"
            />
          </Field>
        </div>

        <div>
          <span className="field-label">3. What was it used for? (Reason)</span>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {USAGE_REASONS.map((chip) => {
              const active = form.reason.toLowerCase() === chip.toLowerCase();
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => onChange({ ...form, reason: chip })}
                  className={cn(
                    "cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition",
                    active
                      ? "border-brand-500 bg-brand-50 text-brand-700"
                      : "border-ink-200 bg-ink-25 text-ink-600 hover:border-ink-300 hover:text-ink-900"
                  )}
                >
                  {chip}
                </button>
              );
            })}
          </div>
          <input
            className="input"
            required
            minLength={2}
            value={form.reason}
            onChange={(e) => onChange({ ...form, reason: e.target.value })}
            placeholder="e.g. 5th floor slab casting — Tower A"
          />
        </div>

        <FormError message={error} />

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-brand" disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            Save usage entry
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function AddStockModal({
  open,
  onClose,
  items,
  form,
  onChange,
  error,
  busy,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  items: InventoryItemDTO[];
  form: ReceiveFormState;
  onChange: (next: ReceiveFormState) => void;
  error: string | null;
  busy: boolean;
  onSubmit: (event: FormEvent) => void;
}) {
  const item = items.find((i) => i.id === form.itemId) ?? null;
  const qtyNum = Number(form.quantity);
  const after =
    item && form.quantity.trim() !== "" && Number.isFinite(qtyNum) && qtyNum > 0
      ? round2(item.currentQty + qtyNum)
      : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="md"
      title="Add stock received"
      subtitle="Record new material delivered to the site yard."
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Material" as="div">
          <Select
            ariaLabel="Material received"
            value={form.itemId}
            onChange={(itemId) => onChange({ ...form, itemId })}
            options={items.map((i) => ({
              value: i.id,
              label: `${i.name} (${i.tower}) — ${formatQty(i.currentQty)} ${i.unit} in yard`,
            }))}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Quantity received (${item?.unit ?? "Units"})`}>
            <input
              className="input num text-base font-medium"
              type="number"
              min={0.01}
              step="any"
              required
              value={form.quantity}
              onChange={(e) => onChange({ ...form, quantity: e.target.value })}
              placeholder="e.g. 200"
            />
            {item && after !== null && (
              <span className="num mt-1.5 block text-xs text-emerald-700">
                New stock total: <strong>{formatQty(after)} {item.unit}</strong>
              </span>
            )}
          </Field>
          <Field label="Supplier bill / challan note">
            <input
              className="input"
              value={form.note}
              onChange={(e) => onChange({ ...form, note: e.target.value })}
              placeholder="e.g. Challan #4812 from UltraTech"
            />
          </Field>
        </div>
        <FormError message={error} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-brand" disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackagePlus className="h-4 w-4" />}
            Add to stock
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ConfirmOverModal({
  item,
  onClose,
  onConfirm,
}: {
  item: InventoryItemDTO | null;
  onClose: () => void;
  onConfirm: (item: InventoryItemDTO) => void;
}) {
  return (
    <Modal
      open={item !== null}
      onClose={onClose}
      title={item ? `Mark ${item.name} as finished?` : ""}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary !bg-red-600 hover:!bg-red-700"
            onClick={() => {
              if (item) onConfirm(item);
              onClose();
            }}
          >
            Yes, it is over
          </button>
        </>
      }
    >
      {item && (
        <p className="text-sm leading-relaxed text-ink-600">
          The current count is{" "}
          <span className="num font-medium text-ink-900">
            {formatQty(item.currentQty)} {item.unit}
          </span>
          . Marking it Over sets the count to 0 and alerts the owner to reorder.
        </p>
      )}
    </Modal>
  );
}

export function AddMaterialModal({
  open,
  onClose,
  sites,
  form,
  onChange,
  error,
  busy,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  sites: SiteOptionDTO[];
  form: NewMaterialFormState;
  onChange: (next: NewMaterialFormState) => void;
  error: string | null;
  busy: boolean;
  onSubmit: (event: FormEvent) => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      width="md"
      title="Add a new material"
      subtitle="Add a material you want to track on site."
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Material name" className="sm:col-span-2">
            <input
              className="input"
              required
              value={form.name}
              onChange={(e) => onChange({ ...form, name: e.target.value })}
              placeholder="ACC Gold PPC Cement"
            />
          </Field>
          <Field label="Site" as="div">
            <Select
              ariaLabel="Site"
              value={form.projectId}
              onChange={(projectId) => onChange({ ...form, projectId })}
              options={sites.map((s) => ({ value: s.id, label: `${s.name}, ${s.tower}` }))}
            />
          </Field>
          <Field label="Short code (SKU)">
            <input
              className="input ref uppercase"
              required
              minLength={3}
              value={form.sku}
              onChange={(e) => onChange({ ...form, sku: e.target.value })}
              placeholder="MAT-CEM-PPC"
            />
          </Field>
          <Field label="Category" as="div">
            <Select
              ariaLabel="Category"
              value={form.category}
              onChange={(category) => onChange({ ...form, category })}
              options={INVENTORY_CATEGORIES.map((c) => ({ value: c, label: c }))}
            />
          </Field>
          <Field label="Counted in" as="div">
            <Select
              ariaLabel="Counted in"
              value={form.unit}
              onChange={(unit) => onChange({ ...form, unit })}
              options={INVENTORY_UNITS.map((u) => ({ value: u, label: u }))}
            />
          </Field>
          <Field label="In stock right now">
            <input
              className="input num"
              type="number"
              min={0}
              step="any"
              required
              value={form.currentQty}
              onChange={(e) => onChange({ ...form, currentQty: e.target.value })}
              placeholder="0"
            />
          </Field>
          <Field label="Cost per unit (₹)">
            <input
              className="input num"
              type="number"
              min={0}
              step="any"
              required
              value={form.unitCostInr}
              onChange={(e) => onChange({ ...form, unitCostInr: e.target.value })}
              placeholder="0"
            />
          </Field>
          <Field label="Warn when below">
            <input
              className="input num"
              type="number"
              min={0}
              step="any"
              required
              value={form.minThreshold}
              onChange={(e) => onChange({ ...form, minThreshold: e.target.value })}
              placeholder="0"
            />
          </Field>
          <Field label="Max yard space">
            <input
              className="input num"
              type="number"
              min={1}
              step="any"
              required
              value={form.maxCapacity}
              onChange={(e) => onChange({ ...form, maxCapacity: e.target.value })}
              placeholder="0"
            />
          </Field>
          <Field label="Supplier name">
            <input
              className="input"
              required
              minLength={2}
              value={form.supplierName}
              onChange={(e) => onChange({ ...form, supplierName: e.target.value })}
              placeholder="Sahyadri Building Supplies"
            />
          </Field>
          <Field label="Where it is stored">
            <input
              className="input"
              required
              minLength={2}
              value={form.storageZone}
              onChange={(e) => onChange({ ...form, storageZone: e.target.value })}
              placeholder="Yard A, Shed 2"
            />
          </Field>
        </div>

        <FormError message={error} />

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-brand" disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Add material
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function RequestOrderModal({
  open,
  onClose,
  items,
  form,
  onChange,
  error,
  busy,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  items: InventoryItemDTO[];
  form: RequestFormState;
  onChange: (next: RequestFormState) => void;
  error: string | null;
  busy: boolean;
  onSubmit: (event: FormEvent) => void;
}) {
  const item = items.find((i) => i.id === form.itemId) ?? null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="md"
      title="Request new stock order"
      subtitle="Send an order request to the owner for approval before calling the supplier."
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Material" as="div">
          <Select
            ariaLabel="Material"
            value={form.itemId}
            onChange={(itemId) => onChange({ ...form, itemId })}
            options={items.map((i) => ({ value: i.id, label: `${i.name} (${i.tower})` }))}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={`Quantity needed (${item?.unit ?? "Units"})`}
            hint={
              item && Number(form.quantity) > 0
                ? `Est. cost: ${formatINR(Math.round(Number(form.quantity) * item.unitCostInr))} (${item.supplierName})`
                : undefined
            }
          >
            <input
              className="input num"
              type="number"
              min={1}
              step="any"
              required
              value={form.quantity}
              onChange={(e) => onChange({ ...form, quantity: e.target.value })}
            />
          </Field>
          <Field label="Needed by">
            <input
              className="input num"
              type="date"
              required
              value={form.neededBy}
              onChange={(e) => onChange({ ...form, neededBy: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Why it is needed">
          <input
            className="input"
            value={form.note}
            onChange={(e) => onChange({ ...form, note: e.target.value })}
            placeholder="e.g. Needed before 5th floor slab pour"
          />
        </Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-brand" disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Send request
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function MarkDeliveredModal({
  request,
  onClose,
  challanRef,
  onChallanChange,
  error,
  busy,
  onSubmit,
}: {
  request: MaterialRequestDTO | null;
  onClose: () => void;
  challanRef: string;
  onChallanChange: (value: string) => void;
  error: string | null;
  busy: boolean;
  onSubmit: (event: FormEvent) => void;
}) {
  return (
    <Modal
      open={request !== null}
      onClose={onClose}
      title={request ? `Mark ${request.requestNumber} delivered` : ""}
      subtitle={request ? `${formatQty(request.quantity)} ${request.itemUnit} of ${request.itemName}` : undefined}
    >
      {request && (
        <form onSubmit={onSubmit} className="space-y-4">
          <p className="text-sm leading-relaxed text-ink-600">
            Enter the supplier bill or challan number to add{" "}
            <span className="num font-medium text-ink-900">
              {formatQty(request.quantity)} {request.itemUnit}
            </span>{" "}
            straight into site stock.
          </p>
          <Field label="Supplier bill / challan number">
            <input
              className="input ref"
              required
              minLength={2}
              value={challanRef}
              onChange={(e) => onChallanChange(e.target.value)}
              placeholder="e.g. DC-2026-4812"
            />
          </Field>
          <FormError message={error} />
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-brand" disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageCheck className="h-4 w-4" />}
              Confirm delivery
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
