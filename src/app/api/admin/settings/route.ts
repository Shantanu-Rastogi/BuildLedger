import { NextResponse } from "next/server";
import { z } from "zod";
import { getState, prisma } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { getIntegrationStatuses, WHATSAPP_TEMPLATE_BODY } from "@/lib/notifications";
import { recordAuditLog } from "@/lib/audit";
import { companyProfile } from "@/lib/demand-engine";
import { buildActivity, buildAdminProjectDTOs } from "@/lib/view-models";

const settingsSchema = z.object({
  companyName: z.string().trim().min(2).max(160),
  gstin: z.string().trim().min(5).max(32),
  registeredAddress: z.string().trim().min(5).max(300),
  supportEmail: z.string().trim().email().max(160),
  supportPhone: z.string().trim().min(6).max(40),
  defaultPaymentDays: z.number().int().min(3).max(60),
  lateInterestRatePct: z.number().min(0).max(36).optional(),
  ccLoanBankByDefault: z.boolean(),
});

export async function GET() {
  const { error } = await requireApiRole(["ADMIN"], "Settings and activity");
  if (error) return error;

  const state = getState();
  return NextResponse.json({
    settings: companyProfile(state),
    projects: buildAdminProjectDTOs(state),
    integrations: getIntegrationStatuses(),
    whatsappTemplateBody: WHATSAPP_TEMPLATE_BODY,
    activity: buildActivity(state, 60),
  });
}

export async function PATCH(request: Request) {
  const { user, error } = await requireApiRole(["ADMIN"], "Update company settings");
  if (error || !user) return error!;

  const body = await request.json().catch(() => ({}));
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    const fields = Object.keys(parsed.error.flatten().fieldErrors);
    return NextResponse.json(
      { error: `Please check: ${fields.length > 0 ? fields.join(", ") : "the settings"}.` },
      { status: 400 }
    );
  }

  const updated = await prisma.companySetting.upsert({
    where: { id: "default" },
    create: { id: "default", ...parsed.data },
    update: parsed.data,
  });

  await recordAuditLog({
    user,
    action: "SETTINGS_UPDATED",
    entityType: "SETTINGS",
    entityId: "default",
    summary: `Updated company details (${updated.companyName}, payment window ${updated.defaultPaymentDays} days).`,
  });

  return NextResponse.json({ settings: updated });
}
