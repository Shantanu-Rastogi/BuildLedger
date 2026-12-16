import { NextResponse } from "next/server";
import { z } from "zod";
import { getState, mutateState } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { companyProfile } from "@/lib/demand-engine";
import { hasLivePaymentInbox } from "@/lib/notifications";
import { processInboundPaymentEmail } from "@/lib/payment-mail-parser";
import { buildDemandDTOs, buildPaymentEmailDTOs } from "@/lib/view-models";

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("PARSE_EMAIL"),
    from: z.string().trim().min(3).max(200),
    subject: z.string().trim().min(2).max(300),
    body: z.string().trim().min(5).max(100_000),
    autoApply: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("TOGGLE_AUTO"),
    enabled: z.boolean(),
  }),
]);

export async function GET() {
  const { error } = await requireApiRole(["ADMIN", "FINANCE"], "Payment email inbox");
  if (error) return error;

  const state = getState();
  const profile = companyProfile(state);
  return NextResponse.json({
    emails: buildPaymentEmailDTOs(state),
    autoReconcile: profile.autoReconcilePaymentEmails ?? true,
    webhookLive: hasLivePaymentInbox(),
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiRole(["ADMIN", "FINANCE"], "Process payment emails");
  if (error || !user) return error!;

  const body = await request.json().catch(() => null);
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Please check the email details and try again." }, { status: 400 });
  }
  const input = parsed.data;
  const actor = { id: user.id, name: user.name, role: user.role };

  if (input.action === "TOGGLE_AUTO") {
    mutateState((state) => {
      const setting = state.companySettings.find((c) => c.id === "default");
      if (setting) {
        setting.autoReconcilePaymentEmails = input.enabled;
        setting.updatedAt = new Date();
      }
    });
    await recordAuditLog({
      user,
      action: "SETTINGS_UPDATED",
      entityType: "SETTINGS",
      entityId: "default",
      summary: input.enabled
        ? "Enabled automatic payment marking for high-confidence bank credit emails."
        : "Switched payment emails to manual review before marking demands paid.",
    });
    return NextResponse.json({ ok: true, autoReconcile: input.enabled });
  }

  const res = await processInboundPaymentEmail(
    { from: input.from, subject: input.subject, body: input.body },
    { source: "MANUAL_PASTE", autoApplyOverride: input.autoApply, actor }
  );
  const latest = getState();
  return NextResponse.json(
    {
      ok: true,
      record: res.record,
      emails: buildPaymentEmailDTOs(latest),
      demands: buildDemandDTOs(latest),
    },
    { status: 201 }
  );
}
