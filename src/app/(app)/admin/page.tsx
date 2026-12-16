import type { Metadata } from "next";
import { requirePageRole } from "@/lib/auth";
import { getState } from "@/lib/prisma";
import { companyProfile } from "@/lib/demand-engine";
import { firstParam } from "@/lib/http";
import { getIntegrationStatuses, WHATSAPP_TEMPLATE_BODY } from "@/lib/notifications";
import { DEFAULT_LATE_INTEREST_RATE_PCT } from "@/lib/compliance";
import { buildActivity, buildAdminProjectDTOs } from "@/lib/view-models";
import { PageHeader } from "@/components/ui/PageHeader";
import { AdminWorkspace, type AdminTab } from "@/components/AdminWorkspace";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Team & settings" };

const TABS: AdminTab[] = ["team", "towers", "integrations", "company", "activity"];

export default async function AdminPage({
  searchParams,
}: {
  searchParams: { tab?: string | string[] };
}) {
  const user = await requirePageRole(["ADMIN"]);
  const state = getState();
  const company = companyProfile(state);
  const requested = firstParam(searchParams.tab);
  const initialTab = TABS.includes(requested as AdminTab) ? (requested as AdminTab) : "team";

  const users = [...state.users]
    .sort((a, b) => a.role.localeCompare(b.role) || a.createdAt.getTime() - b.createdAt.getTime())
    .map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      active: u.active,
    }));

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="Team & settings"
        subtitle="Manage team access, towers and RERA escrow details, messaging integrations, and demand letter defaults."
      />
      <AdminWorkspace
        currentUserId={user.id}
        initialUsers={users}
        initialProjects={buildAdminProjectDTOs(state)}
        initialSettings={{
          companyName: company.companyName,
          gstin: company.gstin,
          registeredAddress: company.registeredAddress,
          supportEmail: company.supportEmail,
          supportPhone: company.supportPhone,
          defaultPaymentDays: company.defaultPaymentDays,
          lateInterestRatePct: company.lateInterestRatePct ?? DEFAULT_LATE_INTEREST_RATE_PCT,
          ccLoanBankByDefault: company.ccLoanBankByDefault,
        }}
        integrations={getIntegrationStatuses()}
        whatsappTemplate={WHATSAPP_TEMPLATE_BODY}
        whatsappTemplateName={process.env.WHATSAPP_TEMPLATE_NAME?.trim() || "clp_demand_notice"}
        initialActivity={buildActivity(state, 60)}
        initialTab={initialTab}
      />
    </>
  );
}
