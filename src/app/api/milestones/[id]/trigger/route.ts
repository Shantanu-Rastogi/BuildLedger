import { NextResponse } from "next/server";
import { z } from "zod";
import { mutateState } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { issueDemands } from "@/lib/demand-engine";
import { formatINR } from "@/lib/format";

const triggerSchema = z.object({
  certifiedBy: z.string().trim().min(2).default("Project Engineer"),
  completionNotes: z.string().optional().default(""),
  dueInDays: z.number().int().min(3).max(60).default(15),
  sendEmail: z.boolean().default(true),
  sendWhatsApp: z.boolean().default(true),
  ccLoanBank: z.boolean().default(true),
});

export async function POST(request: Request, context: { params: { id: string } }) {
  const { user, error } = await requireApiRole(["ADMIN", "FINANCE"], "Certify milestone");
  if (error || !user) return error!;

  const body = await request.json().catch(() => ({}));
  const parsed = triggerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Please check the certification details." }, { status: 400 });
  }
  const opts = parsed.data;
  if (opts.sendWhatsApp && !opts.sendEmail) {
    // The approved WhatsApp template tells the buyer that the letter is in their email.
    return NextResponse.json(
      { error: "The WhatsApp message points the buyer to the emailed letter, so email has to be switched on too." },
      { status: 400 }
    );
  }
  const now = new Date();

  // Certify the stage and move the tower on to the next one, in a single write.
  const certified = mutateState((state) => {
    const milestone = state.milestones.find((m) => m.id === context.params.id);
    if (!milestone) return { failure: { status: 404, message: "Milestone not found." } } as const;

    if (milestone.status === "PENDING") {
      const blocking = state.milestones
        .filter((m) => m.projectId === milestone.projectId && m.orderIndex < milestone.orderIndex)
        .find((m) => m.status !== "COMPLETED");
      if (blocking) {
        return {
          failure: {
            status: 409,
            message: `${blocking.name} must be certified before ${milestone.name}.`,
          },
        } as const;
      }
    }

    const wasCompleted = milestone.status === "COMPLETED";
    milestone.status = "COMPLETED";
    milestone.completedAt = milestone.completedAt ?? now;
    milestone.certifiedBy = opts.certifiedBy;
    milestone.completionNotes = opts.completionNotes || `Certified complete by ${opts.certifiedBy}.`;
    milestone.updatedAt = now;

    const next = state.milestones.find(
      (m) =>
        m.projectId === milestone.projectId &&
        m.orderIndex === milestone.orderIndex + 1 &&
        m.status === "PENDING"
    );
    if (next) {
      next.status = "IN_PROGRESS";
      next.updatedAt = now;
    }

    const activeContracts = new Set(
      state.contracts.filter((c) => c.status === "ACTIVE").map((c) => c.id)
    );
    const eligible = state.paymentScheduleItems
      .filter(
        (s) => s.milestoneId === milestone.id && s.status === "UPCOMING" && activeContracts.has(s.contractId)
      )
      .map((s) => s.id);

    const project = state.projects.find((p) => p.id === milestone.projectId);
    return {
      milestoneId: milestone.id,
      code: milestone.code,
      name: milestone.name,
      projectLabel: project ? `${project.name} ${project.tower}` : "the tower",
      nextStageName: next?.name ?? null,
      wasCompleted,
      eligible,
    } as const;
  });

  if ("failure" in certified && certified.failure) {
    return NextResponse.json({ error: certified.failure.message }, { status: certified.failure.status });
  }

  try {
    const issued = await issueDemands([...certified.eligible], {
      sendEmail: opts.sendEmail,
      sendWhatsApp: opts.sendWhatsApp,
      ccLoanBank: opts.ccLoanBank,
      dueInDays: opts.dueInDays,
      now,
    });
    const totalDemanded = issued.reduce((sum, d) => sum + d.totalAmount, 0);

    await recordAuditLog({
      user,
      action: "MILESTONE_DEMAND_DISPATCH",
      entityType: "MILESTONE",
      entityId: certified.milestoneId,
      summary: `${certified.wasCompleted ? "Billed remaining buyers for" : "Certified"} ${certified.name} on ${certified.projectLabel} and issued ${issued.length} demand letter${issued.length === 1 ? "" : "s"} worth ${formatINR(totalDemanded)}.`,
      metadata: {
        milestoneId: certified.milestoneId,
        count: issued.length,
        totalDemanded,
        sendEmail: opts.sendEmail,
        sendWhatsApp: opts.sendWhatsApp,
      },
    });

    return NextResponse.json({
      ok: true,
      milestoneId: certified.milestoneId,
      milestoneName: certified.name,
      nextStageName: certified.nextStageName,
      dispatchedCount: issued.length,
      totalDemanded,
      dispatchedNotices: issued,
    });
  } catch (err) {
    console.error("Milestone dispatch error:", err);
    return NextResponse.json(
      { error: "The stage was certified, but sending demand letters failed. Open Milestones to retry." },
      { status: 500 }
    );
  }
}
