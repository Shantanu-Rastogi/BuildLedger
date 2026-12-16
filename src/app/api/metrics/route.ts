import { NextResponse } from "next/server";
import { getState } from "@/lib/prisma";
import { requireApiRole } from "@/lib/auth";
import { computeNextAction, computePortfolio } from "@/lib/metrics";

export async function GET() {
  const { error } = await requireApiRole(["ADMIN", "FINANCE"], "Collections metrics");
  if (error) return error;

  const state = getState();
  const now = new Date();
  return NextResponse.json({
    portfolio: computePortfolio(state, now),
    nextAction: computeNextAction(state, now),
  });
}
