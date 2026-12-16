import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth";
import { buildPdfInput, loadDemandParts } from "@/lib/demand-engine";
import { pdfResponse } from "@/lib/http";
import { generateDemandLetterPdf } from "@/lib/pdf-generator";

export async function GET(_request: Request, context: { params: { id: string } }) {
  const { error } = await requireApiRole(["ADMIN", "FINANCE"], "Demand letter PDF");
  if (error) return error;

  const parts = loadDemandParts(context.params.id);
  if (!parts) {
    return NextResponse.json({ error: "Demand letter not found." }, { status: 404 });
  }

  const bytes = await generateDemandLetterPdf(buildPdfInput(parts));
  return pdfResponse(bytes, `${parts.demandNumber}-${parts.contract.unitNumber}.pdf`);
}
