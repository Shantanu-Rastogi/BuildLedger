import { NextResponse } from "next/server";

/** Extracts the first scalar value from a Next.js searchParams entry. */
export function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Strips unsafe characters from download filenames so Content-Disposition stays valid. */
export function safeFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]/g, "_").replace(/_+/g, "_").slice(0, 120) || "document";
}

/** Returns a private, non-cacheable PDF response. */
export function pdfResponse(
  bytes: Uint8Array,
  filename: string,
  disposition: "inline" | "attachment" = "inline"
): NextResponse {
  const clean = safeFilename(filename.endsWith(".pdf") ? filename : `${filename}.pdf`);
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${disposition}; filename="${clean}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Returns a private UTF-8 CSV download response. */
export function csvResponse(csv: string, filename: string): NextResponse {
  const clean = safeFilename(filename.endsWith(".csv") ? filename : `${filename}.csv`);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${clean}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
