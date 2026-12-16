"use client";

import { Fragment, useCallback, useRef, useState, type ReactNode } from "react";
import { BadgeCheck, CheckCheck, ChevronLeft, Mic, Paperclip, Phone, Plus, Video } from "lucide-react";
import { cn } from "@/lib/cn";
import { initials, shortCompanyName } from "@/lib/format";

/** Renders WhatsApp's light markup: *bold* and `monospace`. Everything else is plain text. */
function renderWhatsAppLine(line: string, lineKey: number): ReactNode {
  const parts = line.split(/(\*[^*\n]+\*|`[^`\n]+`)/g).filter((p) => p !== "");
  return (
    <Fragment key={lineKey}>
      {parts.map((part, i) => {
        if (part.length > 2 && part.startsWith("*") && part.endsWith("*")) {
          return (
            <strong key={i} className="font-semibold">
              {part.slice(1, -1)}
            </strong>
          );
        }
        if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) {
          return (
            <span key={i} className="font-mono text-[0.92em]">
              {part.slice(1, -1)}
            </span>
          );
        }
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </Fragment>
  );
}

function WhatsAppText({ body }: { body: string }) {
  const lines = body.split("\n");
  return (
    <>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {renderWhatsAppLine(line, i)}
          {i < lines.length - 1 && <br />}
        </Fragment>
      ))}
    </>
  );
}

/** A phone showing the WhatsApp notice exactly as the buyer receives it. */
export function WhatsAppPhone({
  businessName,
  body,
  time,
  day = "Today",
  delivered = false,
  className,
}: {
  businessName: string;
  body: string;
  time: string;
  /** The date chip above the message: "Today", "Yesterday" or a date. */
  day?: string;
  /** True only when the message was delivered through the Meta WhatsApp Cloud API. */
  delivered?: boolean;
  className?: string;
}) {
  const displayName = shortCompanyName(businessName) || businessName;
  return (
    <div
      className={cn(
        "relative w-[292px] shrink-0 rounded-[42px] bg-ink-950 p-[9px] shadow-pop ring-1 ring-black/40",
        className
      )}
    >
      <div className="absolute left-1/2 top-[17px] z-10 h-[18px] w-[76px] -translate-x-1/2 rounded-full bg-ink-950" />
      <div className="flex h-[560px] flex-col overflow-hidden rounded-[34px] bg-[#EFE9E1]">
        {/* Chat header */}
        <div className="flex items-center gap-2 bg-[#F6F5F2] px-3 pb-2.5 pt-10">
          <ChevronLeft className="h-5 w-5 shrink-0 text-[#1F8AFF]" />
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink-900 text-[11px] font-semibold text-white">
            {initials(displayName)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1">
              <span className="truncate text-[13px] font-semibold text-ink-900">{displayName}</span>
              <BadgeCheck className="h-3.5 w-3.5 shrink-0 fill-[#25D366] text-white" />
            </div>
            <div className="text-[10.5px] leading-tight text-ink-500">Business account</div>
          </div>
          <Video className="h-4 w-4 shrink-0 text-[#1F8AFF]" />
          <Phone className="h-4 w-4 shrink-0 text-[#1F8AFF]" />
        </div>

        {/* Conversation */}
        <div className="scroll-area flex-1 overflow-y-auto px-3 py-3">
          <div className="mb-3 flex justify-center">
            <span className="rounded-md bg-white/85 px-2 py-0.5 text-[10.5px] font-medium text-ink-500 shadow-sm">
              {day}
            </span>
          </div>

          <div className="animate-pop max-w-[236px] origin-top-left rounded-2xl rounded-tl-md bg-white px-3 pb-1.5 pt-2.5 shadow-sm">
            <div className="text-[12.5px] leading-[1.45] text-[#111B21]">
              <WhatsAppText body={body} />
            </div>
            <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-ink-400">
              {time}
              {delivered && <CheckCheck className="h-3 w-3 text-[#53BDEB]" />}
            </div>
          </div>
        </div>

        {/* Composer */}
        <div className="flex items-center gap-2 bg-[#F6F5F2] px-2.5 pb-4 pt-2">
          <Plus className="h-5 w-5 shrink-0 text-[#1F8AFF]" />
          <div className="flex h-8 flex-1 items-center justify-end rounded-full border border-ink-200 bg-white px-3">
            <Paperclip className="h-3.5 w-3.5 text-ink-400" />
          </div>
          <Mic className="h-5 w-5 shrink-0 text-[#1F8AFF]" />
        </div>
      </div>
    </div>
  );
}

/**
 * An email shown the way a mail client renders it. The HTML body runs inside a sandboxed
 * iframe with a strict CSP so no scripts or external network calls can execute.
 */
export function EmailPreview({
  from,
  to,
  cc,
  subject,
  html,
  attachmentName,
  attachmentHref,
  height = 560,
  fitContent = false,
  className,
}: {
  from: string;
  to: string;
  cc?: string[];
  subject: string;
  html: string;
  attachmentName?: string;
  attachmentHref?: string;
  height?: number;
  fitContent?: boolean;
  className?: string;
}) {
  const csp = "default-src 'none'; style-src 'unsafe-inline'; img-src data:;";
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"></head><body style="margin:0">${html}</body></html>`;
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [fitted, setFitted] = useState<number | null>(null);

  // "allow-same-origin" only lets this page read scrollHeight when fitContent is requested; scripts remain blocked.
  const measure = useCallback(() => {
    if (!fitContent) return;
    const body = frameRef.current?.contentDocument?.body;
    if (body && body.scrollHeight > 0) setFitted(body.scrollHeight);
  }, [fitContent]);

  return (
    <div className={cn("overflow-hidden rounded-2xl border border-ink-200/80 bg-white", className)}>
      <div className="space-y-1.5 border-b border-ink-200/70 px-5 py-4">
        <div className="text-[15px] font-semibold leading-snug text-ink-900">{subject}</div>
        <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-0.5 text-[13px]">
          <dt className="text-ink-400">From</dt>
          <dd className="truncate text-ink-700">{from}</dd>
          <dt className="text-ink-400">To</dt>
          <dd className="truncate text-ink-700">{to}</dd>
          {cc && cc.length > 0 && (
            <>
              <dt className="text-ink-400">CC</dt>
              <dd className="truncate text-ink-700">
                {cc.join(", ")} <span className="text-ink-400">(loan bank)</span>
              </dd>
            </>
          )}
        </dl>
        {attachmentName &&
          (attachmentHref ? (
            <a
              href={attachmentHref}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex items-center gap-2 rounded-lg border border-ink-200 bg-ink-25 px-2.5 py-1.5 text-xs font-medium text-ink-700 transition hover:border-ink-300 hover:bg-white"
            >
              <Paperclip className="h-3.5 w-3.5 text-ink-400" />
              {attachmentName}
            </a>
          ) : (
            <span className="mt-2 inline-flex items-center gap-2 rounded-lg border border-ink-200 bg-ink-25 px-2.5 py-1.5 text-xs font-medium text-ink-700">
              <Paperclip className="h-3.5 w-3.5 text-ink-400" />
              {attachmentName}
            </span>
          ))}
      </div>
      <iframe
        ref={frameRef}
        title={`Email: ${subject}`}
        sandbox={fitContent ? "allow-same-origin" : ""}
        srcDoc={doc}
        onLoad={measure}
        scrolling={fitContent ? "no" : undefined}
        className="block w-full border-0 bg-canvas"
        style={{ height: fitContent && fitted ? fitted : height }}
      />
    </div>
  );
}

/** Pulls the fields of a stored email out of its logged payload. Returns null if the payload is not an email. */
export function parseEmailPayload(payloadJson: string): {
  from: string;
  to: string;
  cc: string[];
  subject: string;
  html: string;
  attachmentName?: string;
} | null {
  try {
    const parsed = JSON.parse(payloadJson) as Record<string, unknown>;
    if (typeof parsed.html !== "string" || typeof parsed.subject !== "string") return null;
    const toValue = Array.isArray(parsed.to)
      ? parsed.to.filter((x): x is string => typeof x === "string").join(", ")
      : typeof parsed.to === "string"
      ? parsed.to
      : "";
    return {
      from: typeof parsed.from === "string" ? parsed.from : "",
      to: toValue,
      cc: Array.isArray(parsed.cc) ? parsed.cc.filter((x): x is string => typeof x === "string") : [],
      subject: parsed.subject,
      html: parsed.html,
      attachmentName: typeof parsed.attachmentName === "string" ? parsed.attachmentName : undefined,
    };
  } catch {
    return null;
  }
}
