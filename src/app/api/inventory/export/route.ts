import { getState } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { buildInventoryDTOs } from "@/lib/view-models";
import { buildCsv } from "@/lib/compliance";
import { csvResponse } from "@/lib/http";
import { STOCK_STATUS_LABEL } from "@/lib/status";
import { formatDateIN } from "@/lib/format";

/** Site stock register CSV (strictly Owner + Site Manager — Finance receives 403). */
export async function GET() {
  const { error } = await requireApiRole(["ADMIN", "INVENTORY"], "Export site inventory");
  if (error) return error;

  const now = new Date();
  const items = buildInventoryDTOs(getState());
  const headers = [
    "SKU",
    "Material",
    "Category",
    "Project",
    "Tower",
    "Storage Zone",
    "In Stock",
    "Unit",
    "Low Alert Level",
    "Yard Capacity",
    "Status",
    "Unit Cost (INR)",
    "Estimated Value (INR)",
    "Supplier",
    "Last Updated",
    "Updated By",
  ];

  const rows = items.map((i) => [
    i.sku,
    i.name,
    i.category,
    i.projectName,
    i.tower,
    i.storageZone,
    i.currentQty,
    i.unit,
    i.minThreshold,
    i.maxCapacity,
    STOCK_STATUS_LABEL[i.status],
    i.unitCostInr,
    Math.round(i.currentQty * i.unitCostInr),
    i.supplierName,
    formatDateIN(i.updatedAt),
    i.lastUpdatedByName ?? "",
  ]);

  const csv = buildCsv(headers, rows);
  const stamp = now.toISOString().slice(0, 10);
  return csvResponse(csv, `BuildLedger-Inventory-${stamp}.csv`);
}
