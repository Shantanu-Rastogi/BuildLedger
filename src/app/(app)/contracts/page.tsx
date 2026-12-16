import type { Metadata } from "next";
import { requirePageRole } from "@/lib/auth";
import { getState } from "@/lib/prisma";
import { hasGemini } from "@/lib/notifications";
import { firstParam } from "@/lib/http";
import { buildContractDTOs, buildProjectOptions } from "@/lib/view-models";
import { PageHeader } from "@/components/ui/PageHeader";
import { WorkflowSteps } from "@/components/ui/Workflow";
import { ContractsWorkspace } from "@/components/ContractsWorkspace";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Contracts" };

export default async function ContractsPage({
  searchParams,
}: {
  searchParams: { upload?: string | string[] };
}) {
  await requirePageRole(["ADMIN", "FINANCE"]);
  const state = getState();
  const highlightUpload = firstParam(searchParams.upload) === "1";

  return (
    <>
      <WorkflowSteps current="contracts" />
      <PageHeader
        title="Contracts"
        subtitle="Upload a buyer's PDF contract or enter details manually. We read their name, flat, bank, and payment stages so you can verify and save."
      />
      <ContractsWorkspace
        initialContracts={buildContractDTOs(state)}
        projects={buildProjectOptions(state)}
        aiReader={hasGemini()}
        highlightUpload={highlightUpload}
      />
    </>
  );
}
