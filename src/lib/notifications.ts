import { formatDateIN, formatINR } from "./format";

/* -------------------------------------------------------------------------- */
/*  Integration status                                                         */
/* -------------------------------------------------------------------------- */

export interface IntegrationStatus {
  id: "pdf_extraction" | "email_dispatch" | "whatsapp_dispatch" | "payment_email_inbox";
  name: string;
  provider: string;
  mode: "LIVE" | "SANDBOX";
  envVars: string[];
  description: string;
}

export function hasLiveEmail(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export function hasLiveWhatsApp(): boolean {
  return Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
  );
}

export function hasGemini(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function hasLivePaymentInbox(): boolean {
  return Boolean(process.env.INBOUND_EMAIL_WEBHOOK_SECRET?.trim());
}

/** True while either buyer-facing channel is only previewed, not delivered. */
export function isSandboxMessaging(): boolean {
  return !hasLiveEmail() || !hasLiveWhatsApp();
}

export function getIntegrationStatuses(): IntegrationStatus[] {
  return [
    {
      id: "email_dispatch",
      name: "Email demand letters",
      provider: "Resend email API",
      mode: hasLiveEmail() ? "LIVE" : "SANDBOX",
      envVars: ["RESEND_API_KEY", "EMAIL_FROM"],
      description: hasLiveEmail()
        ? "Demand emails are delivered to buyers with the GST letter attached, and the loan bank is copied."
        : "Emails are written and kept in the Demands outbox so you can see exactly what a buyer would get. Nothing is delivered until a key is added.",
    },
    {
      id: "whatsapp_dispatch",
      name: "WhatsApp messages",
      provider: "Meta WhatsApp Business Cloud API",
      mode: hasLiveWhatsApp() ? "LIVE" : "SANDBOX",
      envVars: ["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_TEMPLATE_NAME"],
      description: hasLiveWhatsApp()
        ? "Messages are delivered through your approved WhatsApp Business template."
        : "Messages are prepared in the exact format Meta expects and kept in the outbox. Nothing is delivered until the business number is connected.",
    },
    {
      id: "pdf_extraction",
      name: "Contract reading",
      provider: hasGemini() ? "Google Gemini + built-in reader" : "Built-in reader",
      mode: hasGemini() ? "LIVE" : "SANDBOX",
      envVars: ["GEMINI_API_KEY"],
      description: hasGemini()
        ? "Gemini reads contracts in any layout; the built-in reader is the fallback."
        : "The built-in reader handles typed PDFs with clearly labelled fields. Add a Gemini key to read any layout.",
    },
    {
      id: "payment_email_inbox",
      name: "Payment email auto-reconcile",
      provider: "Inbound Email Webhook (Gmail / Resend / Postmark)",
      mode: hasLivePaymentInbox() ? "LIVE" : "SANDBOX",
      envVars: ["INBOUND_EMAIL_WEBHOOK_SECRET"],
      description: hasLivePaymentInbox()
        ? "Bank NEFT/RTGS credit alerts forwarded to /api/integrations/email-webhook are parsed and matched to open demand letters automatically."
        : "Paste any bank NEFT/RTGS credit email in Demands -> Payment inbox, or set INBOUND_EMAIL_WEBHOOK_SECRET to receive forwarded alerts automatically.",
    },
  ];
}

/* -------------------------------------------------------------------------- */
/*  Message rendering (pure: no network, safe to use when seeding sample data) */
/* -------------------------------------------------------------------------- */

export interface DemandMessageContext {
  demandNumber: string;
  companyName: string;
  projectName: string;
  tower: string;
  unitNumber: string;
  buyerName: string;
  buyerEmail: string;
  buyerWhatsApp: string;
  bankOfficerEmail?: string | null;
  ccLoanBank: boolean;
  milestoneName: string;
  milestoneCode: string;
  stagePercentage: number;
  baseAmount: number;
  gstAmount: number;
  gstRate?: number;
  totalAmount: number;
  dueDate: Date;
  escrowAccountName: string;
  escrowAccountNo: string;
  escrowIfsc: string;
  isReminder?: boolean;
}

/** Buyer names and other fields come from uploaded PDFs, so never trust them inside HTML. */
function esc(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface RenderedEmail {
  from: string;
  to: string[];
  cc: string[];
  subject: string;
  html: string;
  text: string;
  attachmentName: string;
}

export function renderDemandEmail(ctx: DemandMessageContext): RenderedEmail {
  const due = formatDateIN(ctx.dueDate);
  const cc =
    ctx.ccLoanBank && ctx.bankOfficerEmail && ctx.bankOfficerEmail.includes("@")
      ? [ctx.bankOfficerEmail]
      : [];
  const subject = `${ctx.isReminder ? "Reminder: " : ""}Payment due ${formatINR(ctx.totalAmount)} | ${ctx.projectName} ${ctx.unitNumber} | ${ctx.milestoneName}`;
  const gstLabel = ctx.gstRate !== undefined ? `GST (${ctx.gstRate}%)` : "GST";

  const row = (label: string, value: string, strong = false) => `
        <tr>
          <td style="padding:11px 0;border-bottom:1px solid #EAE6DF;font-size:14px;color:${strong ? "#141311" : "#6F6A61"};font-weight:${strong ? 600 : 400};">${label}</td>
          <td style="padding:11px 0;border-bottom:1px solid #EAE6DF;font-size:14px;text-align:right;color:#141311;font-weight:${strong ? 700 : 500};white-space:nowrap;">${value}</td>
        </tr>`;

  const html = `
<div style="margin:0;padding:28px 16px;background:#F2F0EB;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#141311;">
  <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #DFDAD0;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:22px 28px;border-bottom:1px solid #EAE6DF;">
        <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;">
          <tr>
            <td style="font-size:15px;font-weight:700;color:#141311;">${esc(ctx.companyName)}</td>
            <td style="text-align:right;font-size:12px;color:#6F6A61;">${ctx.isReminder ? "Payment reminder" : "Demand letter"} · ${esc(ctx.demandNumber)}</td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:28px 28px 8px 28px;">
        <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#D64810;font-weight:600;">Payment due by ${esc(due)}</div>
        <div style="font-size:34px;line-height:1.15;font-weight:700;color:#141311;margin-top:6px;">${esc(formatINR(ctx.totalAmount))}</div>
        <p style="font-size:14px;line-height:1.6;color:#524E47;margin:18px 0 0 0;">
          Dear ${esc(ctx.buyerName)},<br/>
          The <strong>${esc(ctx.milestoneName)}</strong> stage (${esc(ctx.milestoneCode)}) of
          <strong>${esc(ctx.projectName)}, ${esc(ctx.tower)}</strong> has been certified complete.
          As per the construction-linked payment plan for Unit <strong>${esc(ctx.unitNumber)}</strong>,
          the instalment below is now due.
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:12px 28px 4px 28px;">
        <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;">
          ${row(`Stage instalment (${esc(ctx.stagePercentage)}% of agreement value)`, esc(formatINR(ctx.baseAmount)))}
          ${row(esc(gstLabel), esc(formatINR(ctx.gstAmount)))}
          ${row("Total payable", esc(formatINR(ctx.totalAmount)), true)}
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:20px 28px 8px 28px;">
        <div style="background:#FAFAF8;border:1px solid #EAE6DF;border-radius:12px;padding:16px 18px;font-size:13px;line-height:1.7;color:#524E47;">
          <div style="font-weight:600;color:#141311;margin-bottom:2px;">Pay into the RERA escrow account</div>
          ${esc(ctx.escrowAccountName)}<br/>
          A/C <strong>${esc(ctx.escrowAccountNo)}</strong> &nbsp;·&nbsp; IFSC <strong>${esc(ctx.escrowIfsc)}</strong><br/>
          Quote <strong>${esc(ctx.demandNumber)} / ${esc(ctx.unitNumber)}</strong> in the transfer remarks.
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 28px 26px 28px;font-size:12px;line-height:1.6;color:#6F6A61;">
        The GST demand letter is attached as a PDF.
        ${cc.length > 0 ? "Your home-loan bank has been copied on this email so the disbursement can be released." : "If this purchase is financed by a home loan, please forward the letter to your bank."}
      </td>
    </tr>
  </table>
</div>`.trim();

  const text = [
    `Dear ${ctx.buyerName},`,
    `The ${ctx.milestoneName} stage (${ctx.milestoneCode}) of ${ctx.projectName}, ${ctx.tower} is complete.`,
    `Total payable for Unit ${ctx.unitNumber}: ${formatINR(ctx.totalAmount)} (instalment ${formatINR(ctx.baseAmount)} + GST ${formatINR(ctx.gstAmount)}), due by ${due}.`,
    `Escrow A/C ${ctx.escrowAccountNo}, IFSC ${ctx.escrowIfsc}. Ref ${ctx.demandNumber}.`,
  ].join(" ");

  return {
    from: process.env.EMAIL_FROM?.trim() || "billing@meridianbuildcon.in",
    to: [ctx.buyerEmail],
    cc,
    subject,
    html,
    text,
    attachmentName: `${ctx.demandNumber}-${ctx.unitNumber}.pdf`,
  };
}

/**
 * The exact body to register as a "Utility" template in Meta Business Manager.
 * The preview shown in the app is this text with the six variables filled in.
 */
export const WHATSAPP_TEMPLATE_BODY = [
  "Hello {{1}},",
  "",
  "The *{{2}}* stage is now complete for *{{3}}*.",
  "",
  "*Total due: {{4}}* (incl. GST)",
  "Pay by: *{{5}}*",
  "Ref: {{6}}",
  "",
  "Your official demand letter with bank details has been emailed to you.",
].join("\n");

export interface RenderedWhatsApp {
  templateName: string;
  to: string;
  parameters: string[];
  payload: Record<string, unknown>;
  bodyPreview: string;
}

export function renderDemandWhatsApp(ctx: DemandMessageContext): RenderedWhatsApp {
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME?.trim() || "clp_demand_notice";
  const to = ctx.buyerWhatsApp.replace(/\D/g, "");
  const parameters = [
    ctx.buyerName,
    ctx.milestoneName,
    `${ctx.projectName}, Unit ${ctx.unitNumber}`,
    formatINR(ctx.totalAmount),
    formatDateIN(ctx.dueDate),
    ctx.demandNumber,
  ];

  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "template",
    template: {
      name: templateName,
      language: { code: "en" },
      components: [
        {
          type: "body",
          parameters: parameters.map((text) => ({ type: "text", text })),
        },
      ],
    },
  };

  const body = WHATSAPP_TEMPLATE_BODY.replace(/\{\{(\d)\}\}/g, (_, n: string) => parameters[Number(n) - 1] ?? "");
  const bodyPreview = `${body}\n\n${ctx.companyName}`;

  return { templateName, to, parameters, payload, bodyPreview };
}

/* -------------------------------------------------------------------------- */
/*  Dispatch (live when keys exist, otherwise kept in the outbox)              */
/* -------------------------------------------------------------------------- */

export interface DispatchResult {
  channel: "EMAIL" | "WHATSAPP";
  mode: "LIVE" | "SANDBOX";
  recipient: string;
  subject?: string;
  bodyPreview: string;
  payloadJson: string;
  status: "DELIVERED" | "SANDBOX_LOGGED" | "FAILED";
  providerRef?: string;
  errorMessage?: string;
}

export type DemandDispatchContext = DemandMessageContext & { pdfBytes?: Uint8Array };

function emailRecipientLabel(email: RenderedEmail): string {
  return email.cc.length > 0 ? `${email.to[0]} (CC: ${email.cc.join(", ")})` : email.to[0];
}

function emailPayloadJson(email: RenderedEmail): string {
  return JSON.stringify({
    from: email.from,
    to: email.to,
    cc: email.cc,
    subject: email.subject,
    html: email.html,
    attachmentName: email.attachmentName,
  });
}

/** Sandbox record for a rendered email: used for sample data and when no key is configured. */
export function sandboxEmailResult(email: RenderedEmail, ref: string): DispatchResult {
  return {
    channel: "EMAIL",
    mode: "SANDBOX",
    recipient: emailRecipientLabel(email),
    subject: email.subject,
    bodyPreview: email.text,
    payloadJson: emailPayloadJson(email),
    status: "SANDBOX_LOGGED",
    providerRef: ref,
  };
}

export function sandboxWhatsAppResult(wa: RenderedWhatsApp, recipient: string, ref: string): DispatchResult {
  return {
    channel: "WHATSAPP",
    mode: "SANDBOX",
    recipient,
    subject: `Template: ${wa.templateName}`,
    bodyPreview: wa.bodyPreview,
    payloadJson: JSON.stringify(wa.payload, null, 2),
    status: "SANDBOX_LOGGED",
    providerRef: ref,
  };
}

const PROVIDER_TIMEOUT_MS = 18_000;

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function dispatchDemandEmail(ctx: DemandDispatchContext): Promise<DispatchResult> {
  const email = renderDemandEmail(ctx);
  const apiKey = process.env.RESEND_API_KEY?.trim();

  if (!apiKey) {
    return sandboxEmailResult(email, `outbox-email-${Date.now()}`);
  }

  const base: Omit<DispatchResult, "status"> = {
    channel: "EMAIL",
    mode: "LIVE",
    recipient: emailRecipientLabel(email),
    subject: email.subject,
    bodyPreview: email.text,
    payloadJson: emailPayloadJson(email),
  };

  try {
    const res = await fetchWithTimeout("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: email.from,
        to: email.to,
        cc: email.cc.length > 0 ? email.cc : undefined,
        subject: email.subject,
        html: email.html,
        text: email.text,
        attachments: ctx.pdfBytes
          ? [{ filename: email.attachmentName, content: Buffer.from(ctx.pdfBytes).toString("base64") }]
          : undefined,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return { ...base, status: "FAILED", errorMessage: `Resend HTTP ${res.status}: ${errText.slice(0, 200)}` };
    }

    const json = (await res.json()) as { id?: string };
    return { ...base, status: "DELIVERED", providerRef: json.id || `resend-${Date.now()}` };
  } catch (err) {
    return {
      ...base,
      status: "FAILED",
      errorMessage: err instanceof Error ? err.message : "Email dispatch failed",
    };
  }
}

export async function dispatchDemandWhatsApp(ctx: DemandMessageContext): Promise<DispatchResult> {
  const wa = renderDemandWhatsApp(ctx);
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();

  if (!accessToken || !phoneNumberId) {
    return sandboxWhatsAppResult(wa, ctx.buyerWhatsApp, `outbox-wamid.${Date.now()}`);
  }

  const base: Omit<DispatchResult, "status"> = {
    channel: "WHATSAPP",
    mode: "LIVE",
    recipient: ctx.buyerWhatsApp,
    subject: `Template: ${wa.templateName}`,
    bodyPreview: wa.bodyPreview,
    payloadJson: JSON.stringify(wa.payload, null, 2),
  };

  try {
    const res = await fetchWithTimeout(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(wa.payload),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      return { ...base, status: "FAILED", errorMessage: `Meta Cloud API HTTP ${res.status}: ${errText.slice(0, 200)}` };
    }

    const json = (await res.json()) as { messages?: Array<{ id?: string }> };
    return { ...base, status: "DELIVERED", providerRef: json.messages?.[0]?.id || `wamid.${Date.now()}` };
  } catch (err) {
    return {
      ...base,
      status: "FAILED",
      errorMessage: err instanceof Error ? err.message : "WhatsApp dispatch failed",
    };
  }
}
