import { NextResponse } from "next/server";
import { getState, mutateState } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import {
  appendNotificationLogs,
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
import { deriveDemandStatus } from "@/lib/status";
import { buildDemandDTOs } from "@/lib/view-models";

/** Sends reminder emails (with PDF + bank CC when enabled) and WhatsApp notices to every currently overdue buyer. */
export async function POST() {
  const { user, error } = await requireApiRole(["ADMIN", "FINANCE"], "Send overdue reminders");
  if (error || !user) return error!;

  const now = new Date();
  const state = getState();
  const overdueIds = state.demandNotices
    .filter((d) => deriveDemandStatus(d, now) === "OVERDUE")
    .map((d) => d.id);

  if (overdueIds.length === 0) {
    return NextResponse.json({ error: "There are no overdue demand letters right now." }, { status: 400 });
  }

  const liveEmail = hasLiveEmail();
  const batched: Array<{ demandId: string; results: DispatchResult[] }> = [];
  for (const id of overdueIds) {
    const parts = loadDemandParts(id);
    if (!parts) continue;
    const ctx = buildMessageContext(parts, {
      ccLoanBank: parts.company.ccLoanBankByDefault && Boolean(parts.contract.bankOfficerEmail),
      isReminder: true,
    });
    const pdfBytes = liveEmail ? await generateDemandLetterPdf(buildPdfInput(parts)) : undefined;
    const email = await dispatchDemandEmail({ ...ctx, pdfBytes });
    const whatsapp = await dispatchDemandWhatsApp(ctx);
    batched.push({ demandId: id, results: [email, whatsapp] });
  }

  mutateState((s) => {
    for (const entry of batched) {
      appendNotificationLogs(s, entry.demandId, entry.results, now);
    }
  });

  const allResults = batched.flatMap((b) => b.results);
  const allOutbox = allResults.every((r) => r.mode === "SANDBOX");
  const count = batched.length;

  await recordAuditLog({
    user,
    action: "BULK_REMINDER_SENT",
    entityType: "DEMAND",
    summary: allOutbox
      ? `Prepared overdue payment reminders for ${count} buyer${count === 1 ? "" : "s"} by email and WhatsApp (saved to outbox).`
      : `Sent overdue payment reminders to ${count} buyer${count === 1 ? "" : "s"} by email and WhatsApp.`,
  });

  return NextResponse.json({
    ok: true,
    count,
    sentIds: batched.map((b) => b.demandId),
    allSandbox: allOutbox,
    demands: buildDemandDTOs(getState(), now),
  });
}
