import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { processInboundPaymentEmail } from "@/lib/payment-mail-parser";
import { checkRateLimit, clientIpFromRequest } from "@/lib/rate-limit";

const MAX_BODY_CHARS = 100_000;

const webhookSchema = z.object({
  from: z.string().trim().min(3).max(200),
  subject: z.string().trim().min(1).max(300),
  text: z.string().max(MAX_BODY_CHARS).optional(),
  html: z.string().max(MAX_BODY_CHARS).optional(),
  body: z.string().max(MAX_BODY_CHARS).optional(),
  receivedAt: z.string().max(64).optional(),
});

function sha256(value: string): Buffer {
  return crypto.createHash("sha256").update(value).digest();
}

function validSecret(request: Request): boolean {
  const configured = process.env.INBOUND_EMAIL_WEBHOOK_SECRET?.trim();
  if (!configured) return false;
  const headerSecret = request.headers.get("x-webhook-secret")?.trim();
  const auth = request.headers.get("authorization")?.trim();
  const bearer = auth?.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : null;
  const candidate = headerSecret || bearer;
  if (!candidate) return false;
  // Compare fixed-length SHA-256 digests so secret length is never leaked via timing.
  return crypto.timingSafeEqual(sha256(configured), sha256(candidate));
}

/**
 * Production Inbound Email Webhook.
 *
 * Forward HDFC / SBI / ICICI / Axis bank NEFT/RTGS credit alerts from Gmail (via Apps Script),
 * Resend Inbound, Postmark Inbound, or SendGrid Inbound Parse to this endpoint with:
 *   x-webhook-secret: <INBOUND_EMAIL_WEBHOOK_SECRET>
 *
 * High-confidence matches (>= 85% with a unique UTR) are reconciled automatically; ambiguous
 * emails are queued safely under Demands -> Payment inbox for 1-click Finance confirmation.
 */
export async function POST(request: Request) {
  if (!process.env.INBOUND_EMAIL_WEBHOOK_SECRET?.trim()) {
    return NextResponse.json(
      { error: "Inbound payment email webhook is not configured on this server (set INBOUND_EMAIL_WEBHOOK_SECRET)." },
      { status: 503 }
    );
  }

  const ip = clientIpFromRequest(request);
  const rate = checkRateLimit(`webhook:${ip}`, 60, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  if (!validSecret(request)) {
    return NextResponse.json({ error: "Invalid webhook secret." }, { status: 401 });
  }

  const raw = await request.json().catch(() => null);
  const parsed = webhookSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Expected JSON with from, subject, and text/html/body (max 100 KB)." }, { status: 400 });
  }

  const content = parsed.data.text || parsed.data.body || parsed.data.html || "";
  if (!content.trim()) {
    return NextResponse.json({ error: "Email body is empty." }, { status: 400 });
  }

  const receivedAt = parsed.data.receivedAt ? new Date(parsed.data.receivedAt) : new Date();
  const res = await processInboundPaymentEmail(
    {
      from: parsed.data.from,
      subject: parsed.data.subject,
      body: content,
      receivedAt: Number.isNaN(receivedAt.getTime()) ? new Date() : receivedAt,
    },
    {
      source: "WEBHOOK",
      actor: { id: null, name: "Payment Email Bot", role: "SYSTEM" },
    }
  );

  return NextResponse.json(
    {
      ok: true,
      id: res.record.id,
      status: res.record.status,
      confidence: res.record.confidence,
      matchedDemandNumber: res.record.matchedDemandNumber,
      appliedAmount: res.record.appliedAmount,
    },
    { status: 201 }
  );
}
