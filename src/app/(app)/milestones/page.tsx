import type { Metadata } from "next";
import { requirePageRole } from "@/lib/auth";
import { getState } from "@/lib/prisma";
import { companyProfile } from "@/lib/demand-engine";
import { firstParam } from "@/lib/http";
import { isSandboxMessaging } from "@/lib/notifications";
import { buildMilestoneProjects } from "@/lib/view-models";
import { PageHeader } from "@/components/ui/PageHeader";
import { WorkflowSteps } from "@/components/ui/Workflow";
import { MilestonesWorkspace } from "@/components/MilestonesWorkspace";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Milestones" };

export default async function MilestonesPage({
  searchParams,
}: {
  searchParams: { project?: string | string[]; stage?: string | string[] };
}) {
  await requirePageRole(["ADMIN", "FINANCE"]);
  const state = getState();
  const company = companyProfile(state);

  return (
    <>
      <WorkflowSteps current="milestones" />
      <PageHeader
        title="Milestones"
        subtitle="When a stage is finished on site, certify it here. Every buyer in that tower is billed straight away, by email and WhatsApp."
      />
      <MilestonesWorkspace
        initialProjects={buildMilestoneProjects(state)}
        initialProjectId={firstParam(searchParams.project)}
        initialStageId={firstParam(searchParams.stage)}
        defaultDueDays={company.defaultPaymentDays}
        defaultCcBank={company.ccLoanBankByDefault}
        sandbox={isSandboxMessaging()}
      />
    </>
  );
}
