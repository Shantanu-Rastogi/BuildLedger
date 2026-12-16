import type { StockStatus } from "./types";

export type InventoryStatus = StockStatus;

export const INVENTORY_CATEGORIES = [
  "Cement & Concrete",
  "Steel & Rebar",
  "Aggregates & Sand",
  "Masonry & Blocks",
  "Finishing & Tiles",
  "Electrical & Plumbing",
] as const;

export const INVENTORY_UNITS = [
  "Bags",
  "Metric Tons",
  "Brass",
  "Pieces",
  "Boxes",
  "Coils",
  "Litres",
] as const;

/**
 * A manager's flag always wins. Without one, status follows the count:
 * nothing left is Over, at or below the alert level is Low, above yard capacity is Overfull.
 */
export function computeInventoryStatus(
  currentQty: number,
  minThreshold: number,
  maxCapacity: number,
  manualOverrideStatus?: string | null
): InventoryStatus {
  if (
    manualOverrideStatus === "OUT_OF_STOCK" ||
    manualOverrideStatus === "LOW_STOCK" ||
    manualOverrideStatus === "OPTIMAL" ||
    manualOverrideStatus === "OVERFULL"
  ) {
    return manualOverrideStatus;
  }

  if (currentQty <= 0) return "OUT_OF_STOCK";
  if (currentQty <= minThreshold) return "LOW_STOCK";
  if (currentQty > maxCapacity) return "OVERFULL";
  return "OPTIMAL";
}
