import Link from "next/link";
import { Fragment } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";

const FLOW_STEPS = [
  { key: "contracts", href: "/contracts", label: "Contracts", hint: "Read the PDF" },
  { key: "milestones", href: "/milestones", label: "Milestones", hint: "Certify a stage" },
  { key: "demands", href: "/demands", label: "Demands", hint: "Get paid" },
] as const;

export type FlowStepKey = (typeof FLOW_STEPS)[number]["key"];

/** A small "you are here" strip shown on the three screens that make up the collections flow. */
export function WorkflowSteps({ current }: { current: FlowStepKey }) {
  return (
    <nav
      aria-label="Collections workflow"
      className="mb-6 inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl border border-ink-200/80 bg-white p-1.5 shadow-card"
    >
      {FLOW_STEPS.map((step, index) => {
        const active = step.key === current;
        return (
          <Fragment key={step.key}>
            <Link
              href={step.href}
              aria-current={active ? "step" : undefined}
              className={cn(
                "flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 transition-colors duration-200",
                active ? "bg-ink-900 text-white" : "text-ink-600 hover:bg-ink-50 hover:text-ink-900"
              )}
            >
              <span
                className={cn(
                  "num grid h-5 w-5 place-items-center rounded-full text-[11px] font-semibold",
                  active ? "bg-white/15 text-white" : "bg-ink-100 text-ink-600"
                )}
              >
                {index + 1}
              </span>
              <span className="text-[13px] font-medium">{step.label}</span>
              <span className={cn("hidden text-xs md:inline", active ? "text-white/55" : "text-ink-400")}>
                {step.hint}
              </span>
            </Link>
            {index < FLOW_STEPS.length - 1 && (
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-300" aria-hidden="true" />
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}
