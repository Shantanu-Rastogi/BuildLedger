import type { Metadata } from "next";
import { requirePageRole } from "@/lib/auth";
import { getState } from "@/lib/prisma";
import { companyProfile } from "@/lib/demand-engine";
import { firstParam } from "@/lib/http";
import { hasLivePaymentInbox, isSandboxMessaging } from "@/lib/notifications";
import { buildDemandDTOs, buildPaymentEmailDTOs } from "@/lib/view-models";
import { PageHeader } from "@/components/ui/PageHeader";
import { WorkflowSteps } from "@/components/ui/Workflow";
import { DemandsWorkspace } from "@/components/DemandsWorkspace";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Demands" };

export default async function DemandsPage({
  searchParams,
}: {
  searchParams: { open?: string | string[]; view?: string | string[] };
}) {
  await requirePageRole(["ADMIN", "FINANCE"]);
  const state = getState();
  const profile = companyProfile(state);
  const openId = firstParam(searchParams.open);
  const viewParam = firstParam(searchParams.view);

  return (
    <>
      <WorkflowSteps current="demands" />
      <PageHeader
        title="Demands"
        subtitle="Track every issued demand letter, auto-detect incoming bank payments from email, and issue official GST receipts."
      />
      <DemandsWorkspace
        initialDemands={buildDemandDTOs(state)}
        initialEmails={buildPaymentEmailDTOs(state)}
        initialOpenId={openId}
        initialView={viewParam === "inbox" ? "inbox" : "letters"}
        initialAutoReconcile={profile.autoReconcilePaymentEmails ?? true}
        webhookLive={hasLivePaymentInbox()}
        companyName={profile.companyName}
        sandbox={isSandboxMessaging()}
      />
    </>
  );
}
