import { NextResponse } from "next/server";
import { z } from "zod";
import { getState, mutateState } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import {
  appendNotificationLogs,
  applyDemandPayment,
  buildMessageContext,
  buildPdfInput,
  loadDemandParts,
} from "@/lib/demand-engine";
import {
  dispatchDemandEmail,
  dispatchDemandWhatsApp,
  hasLiveEmail,
  type DispatchResult,
} from "@/lib/notifications";
import { generateDemandLetterPdf } from "@/lib/pdf-generator";
import { buildDemandDTOs } from "@/lib/view-models";
import { formatINR } from "@/lib/format";

const patchDemandSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("MARK_PAID"),
    paymentRef: z.string().trim().min(2).max(80),
    /** Amount received now. Defaults to the full outstanding balance. */
    amount: z.number().positive().optional(),
  }),
  z.object({
    action: z.literal("RESEND"),
    sendEmail: z.boolean().default(true),
    sendWhatsApp: z.boolean().default(true),
  }),
  z.object({
    action: z.literal("VERIFY_TDS"),
    challanRef: z.string().trim().min(3).max(60),
  }),
]);

export async function PATCH(request: Request, context: { params: { id: string } }) {
  const { user, error } = await requireApiRole(["ADMIN", "FINANCE"], "Update demand letter");
  if (error || !user) return error!;

  const { id } = context.params;
  const body = await request.json().catch(() => ({}));
  const parsed = patchDemandSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Please check the details and try again." }, { status: 400 });
  }
  const action = parsed.data;

  if (action.action === "MARK_PAID") {
    const outcome = mutateState((state) =>
      applyDemandPayment(state, {
        demandId: id,
        amount: action.amount,
        paymentRef: action.paymentRef,
      })
    );

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.message }, { status: outcome.status });
    }

    await recordAuditLog({
      user,
      action: "PAYMENT_RECORDED",
      entityType: "DEMAND",
      entityId: id,
      summary: `Recorded ${outcome.fullyPaid ? "full" : "part"} payment of ${formatINR(outcome.appliedAmount)} from ${outcome.buyerName} (${outcome.unitNumber}) against ${outcome.demandNumber}. Ref ${action.paymentRef}.`,
    });

    const demand = buildDemandDTOs(getState()).find((d) => d.id === id) ?? null;
    return NextResponse.json({ demand, fullyPaid: outcome.fullyPaid });
  }

  if (action.action === "VERIFY_TDS") {
    const now = new Date();
    const res = mutateState((state) => {
      const demand = state.demandNotices.find((d) => d.id === id);
      if (!demand) return { failure: { status: 404, message: "Demand letter not found." } } as const;
      const contract = state.contracts.find((c) => c.id === demand.contractId);
      demand.tdsStatus = "VERIFIED";
      demand.tdsChallanRef = action.challanRef.toUpperCase();
      demand.tdsVerifiedAt = now;
      return {
        demandNumber: demand.demandNumber,
        buyerName: contract?.buyerName ?? "buyer",
        unitNumber: contract?.unitNumber ?? "",
      } as const;
    });

    if ("failure" in res && res.failure) {
      return NextResponse.json({ error: res.failure.message }, { status: res.failure.status });
    }

    await recordAuditLog({
      user,
      action: "TDS_VERIFIED",
      entityType: "DEMAND",
      entityId: id,
      summary: `Verified Form 16B / 26QB (${action.challanRef}) for ${res.buyerName} (${res.unitNumber}) on ${res.demandNumber}.`,
    });

    const demand = buildDemandDTOs(getState()).find((d) => d.id === id) ?? null;
    return NextResponse.json({ ok: true, demand });
  }

  // RESEND: send the same letter again as a reminder.
  const parts = loadDemandParts(id);
  if (!parts) {
    return NextResponse.json({ error: "Demand letter not found." }, { status: 404 });
  }
  const current = getState().demandNotices.find((d) => d.id === id);
  if (current && current.paidAmount >= current.totalAmount) {
    return NextResponse.json({ error: "This demand is already paid, so no reminder is needed." }, { status: 409 });
  }
  if (!action.sendEmail && !action.sendWhatsApp) {
    return NextResponse.json({ error: "Choose at least one channel for the reminder." }, { status: 400 });
  }
  if (action.sendWhatsApp && !action.sendEmail) {
    return NextResponse.json(
      { error: "The WhatsApp message points the buyer to the emailed letter, so the reminder must include email." },
      { status: 400 }
    );
  }

  const ctx = buildMessageContext(parts, {
    ccLoanBank: parts.company.ccLoanBankByDefault && Boolean(parts.contract.bankOfficerEmail),
    isReminder: true,
  });
  const results: DispatchResult[] = [];
  if (action.sendEmail) {
    const pdfBytes = hasLiveEmail() ? await generateDemandLetterPdf(buildPdfInput(parts)) : undefined;
    results.push(await dispatchDemandEmail({ ...ctx, pdfBytes }));
  }
  if (action.sendWhatsApp) results.push(await dispatchDemandWhatsApp(ctx));

  const now = new Date();
  mutateState((state) => {
    appendNotificationLogs(state, id, results, now);
  });

  const channels = results.map((r) => (r.channel === "EMAIL" ? "email" : "WhatsApp")).join(" and ");
  const allOutbox = results.every((r) => r.mode === "SANDBOX");
  await recordAuditLog({
    user,
    action: "DEMAND_REMINDER_SENT",
    entityType: "DEMAND",
    entityId: id,
    summary: allOutbox
      ? `Prepared a payment reminder for ${parts.demandNumber} to ${parts.contract.buyerName} by ${channels} (saved to outbox).`
      : `Sent a payment reminder for ${parts.demandNumber} to ${parts.contract.buyerName} by ${channels}.`,
  });

  const demand = buildDemandDTOs(getState()).find((d) => d.id === id) ?? null;
  return NextResponse.json({
    ok: true,
    demand,
    sentChannels: results.map((r) => r.channel),
    failed: results.filter((r) => r.status === "FAILED").map((r) => r.channel),
  });
}
