import type { Metadata } from "next";
import { requirePageRole } from "@/lib/auth";
import { getState } from "@/lib/prisma";
import { firstParam } from "@/lib/http";
import {
  buildInventoryDTOs,
  buildInventoryUsageLogDTOs,
  buildMaterialRequestDTOs,
  buildSiteOptions,
} from "@/lib/view-models";
import { PageHeader } from "@/components/ui/PageHeader";
import { InventoryWorkspace } from "@/components/InventoryWorkspace";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Inventory" };

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: { view?: string | string[]; action?: string | string[] };
}) {
  const user = await requirePageRole(["ADMIN", "INVENTORY"]);
  const state = getState();
  const requestedView = firstParam(searchParams.view);
  const requestedAction = firstParam(searchParams.action);

  const initialView =
    requestedView === "requests" ? "requests" : requestedView === "log" ? "log" : "stock";

  return (
    <>
      <PageHeader
        eyebrow="Site"
        title="Inventory"
        subtitle="See what is left on site, record materials used with a reason, and request more when stock runs low."
      />
      <InventoryWorkspace
        initialItems={buildInventoryDTOs(state)}
        initialLogs={buildInventoryUsageLogDTOs(state)}
        initialRequests={buildMaterialRequestDTOs(state)}
        sites={buildSiteOptions(state)}
        userRole={user.role === "ADMIN" ? "ADMIN" : "INVENTORY"}
        initialView={initialView}
        initialOpenUse={requestedAction === "use"}
      />
    </>
  );
}
