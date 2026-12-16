import { NextResponse } from "next/server";
import { getState } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { buildDemandDTOs } from "@/lib/view-models";

export async function GET() {
  const { error } = await requireApiRole(["ADMIN", "FINANCE"], "Demand letters");
  if (error) return error;

  return NextResponse.json({ demands: buildDemandDTOs(getState()) });
}
