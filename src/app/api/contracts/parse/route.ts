import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth";
import { getState } from "@/lib/prisma";
import { parseContractPdfBuffer } from "@/lib/pdf-parser";

const MAX_PDF_BYTES = 10 * 1024 * 1024;

export async function POST(request: Request) {
  const { error } = await requireApiRole(["ADMIN", "FINANCE"], "Read contract PDF");
  if (error) return error;

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "Please attach a contract PDF." }, { status: 400 });
    }
    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      return NextResponse.json({ error: "Only PDF files can be read." }, { status: 400 });
    }
    if (file.size > MAX_PDF_BYTES) {
      return NextResponse.json({ error: "This PDF is larger than 10 MB." }, { status: 400 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength > MAX_PDF_BYTES) {
      return NextResponse.json({ error: "This PDF is larger than 10 MB." }, { status: 400 });
    }
    if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") {
      return NextResponse.json({ error: "This file does not look like a PDF." }, { status: 400 });
    }

    const parsed = await parseContractPdfBuffer(bytes);

    // Suggest the tower this contract belongs to. A project-name match wins (better still with the
    // tower name too); a tower-only or unit-prefix match is used only when it points at one tower.
    const projects = getState().projects;
    const hint = parsed.projectHint.toLowerCase();
    const unit = parsed.unitNumber.toUpperCase();
    const scored = projects
      .map((p) => ({
        project: p,
        score: (hint.includes(p.name.toLowerCase()) ? 2 : 0) + (hint.includes(p.tower.toLowerCase()) ? 1 : 0),
      }))
      .sort((a, b) => b.score - a.score);
    let match = scored[0] && scored[0].score >= 2 ? scored[0].project : null;
    if (!match) {
      const towerOnly = scored.filter((entry) => entry.score === 1);
      if (towerOnly.length === 1) match = towerOnly[0].project;
    }
    if (!match && unit) {
      const byUnit = projects.filter((p) => {
        const last = p.tower.trim().slice(-1).toUpperCase();
        return /[A-Z]/.test(last) && unit.startsWith(`${last}-`);
      });
      if (byUnit.length === 1) match = byUnit[0];
    }

    return NextResponse.json({
      fileName: file.name,
      suggestedProjectId: match?.id ?? "",
      parsed,
    });
  } catch (err) {
    console.error("PDF parse error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "This PDF could not be read. Please check that it contains selectable text.",
      },
      { status: 422 }
    );
  }
}
