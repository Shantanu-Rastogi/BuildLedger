import { NextResponse } from "next/server";
import { getState } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { buildMilestoneProjects } from "@/lib/view-models";

export async function GET() {
  const { error } = await requireApiRole(["ADMIN", "FINANCE"], "Milestones");
  if (error) return error;

  return NextResponse.json({ projects: buildMilestoneProjects(getState()) });
}
