import { NextResponse } from "next/server";
import { z } from "zod";
import { getState, mutateState } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { applyDemandPayment } from "@/lib/demand-engine";
import { buildDemandDTOs, buildPaymentEmailDTOs } from "@/lib/view-models";
import { formatINR } from "@/lib/format";

const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("CONFIRM"),
    demandId: z.string().trim().min(1).max(80),
    amount: z.number().positive(),
    paymentRef: z.string().trim().min(2).max(80),
    tdsChallanRef: z.string().trim().max(60).optional(),
  }),
  z.object({
    action: z.literal("IGNORE"),
  }),
]);

export async function PATCH(request: Request, context: { params: { id: string } }) {
  const { user, error } = await requireApiRole(["ADMIN", "FINANCE"], "Review payment email");
  if (error || !user) return error!;

  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Please check the payment confirmation details." }, { status: 400 });
  }

  const input = parsed.data;
  const now = new Date();

  if (input.action === "IGNORE") {
    const res = mutateState((state) => {
      const mail = (state.paymentEmails ?? []).find((e) => e.id === context.params.id);
      if (!mail) return { failure: { status: 404, message: "Payment email not found." } } as const;
      if (mail.status === "AUTO_APPLIED" || mail.status === "CONFIRMED") {
        return { failure: { status: 409, message: "This payment has already been applied." } } as const;
      }
      mail.status = "IGNORED";
      mail.note = `Ignored by ${user.name}.`;
      return { ok: true as const };
    });
    if ("failure" in res && res.failure) {
      return NextResponse.json({ error: res.failure.message }, { status: res.failure.status });
    }
    const latest = getState();
    return NextResponse.json({
      ok: true,
      emails: buildPaymentEmailDTOs(latest),
      demands: buildDemandDTOs(latest),
    });
  }

  // CONFIRM: apply the reviewed email to the selected open demand letter.
  const res = mutateState((state) => {
    const mail = (state.paymentEmails ?? []).find((e) => e.id === context.params.id);
    if (!mail) return { failure: { status: 404, message: "Payment email not found." } } as const;
    if (mail.status === "AUTO_APPLIED" || mail.status === "CONFIRMED") {
      return { failure: { status: 409, message: "This payment email was already applied." } } as const;
    }

    const applied = applyDemandPayment(state, {
      demandId: input.demandId,
      amount: input.amount,
      paymentRef: input.paymentRef,
      tdsChallanRef: input.tdsChallanRef,
      now,
    });
    if (!applied.ok) {
      return { failure: { status: applied.status, message: applied.message } } as const;
    }

    mail.matchedDemandId = applied.demandId;
    mail.matchedDemandNumber = applied.demandNumber;
    mail.matchedBuyerName = applied.buyerName;
    mail.matchedUnitNumber = applied.unitNumber;
    mail.extractedUtr = input.paymentRef;
    mail.appliedAmount = applied.appliedAmount;
    mail.status = "CONFIRMED";
    mail.note = `Confirmed by ${user.name} (${applied.fullyPaid ? "Paid in full" : "Part payment"}).`;

    return { applied } as const;
  });

  if ("failure" in res && res.failure) {
    return NextResponse.json({ error: res.failure.message }, { status: res.failure.status });
  }

  await recordAuditLog({
    user,
    action: "AUTO_PAYMENT_RECONCILED",
    entityType: "DEMAND",
    entityId: res.applied.demandId,
    summary: `Confirmed email payment of ${formatINR(res.applied.appliedAmount)} for ${res.applied.buyerName} (${res.applied.unitNumber}) on ${res.applied.demandNumber}. Ref ${input.paymentRef}.`,
  });

  const latest = getState();
  return NextResponse.json({
    ok: true,
    emails: buildPaymentEmailDTOs(latest),
    demands: buildDemandDTOs(latest),
  });
}
