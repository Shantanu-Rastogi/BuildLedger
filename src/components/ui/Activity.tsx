import {
  BellRing,
  Boxes,
  Building2,
  ClipboardCheck,
  FileCheck2,
  FileText,
  IndianRupee,
  LogIn,
  Send,
  Settings2,
  ShieldAlert,
  Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { formatTimeIN, relativeDay } from "@/lib/format";
import type { ActivityDTO } from "@/lib/types";

const ACTION_META: Record<string, { icon: LucideIcon; label: string; alert?: boolean }> = {
  CONTRACT_CREATED: { icon: FileText, label: "Contract added" },
  MILESTONE_DEMAND_DISPATCH: { icon: Send, label: "Stage certified" },
  PAYMENT_RECORDED: { icon: IndianRupee, label: "Payment recorded" },
  AUTO_PAYMENT_RECONCILED: { icon: FileCheck2, label: "Auto-reconciled from email" },
  TDS_VERIFIED: { icon: FileCheck2, label: "Form 16B verified" },
  DEMAND_REMINDER_SENT: { icon: BellRing, label: "Reminder sent" },
  BULK_REMINDER_SENT: { icon: BellRing, label: "Overdue reminders sent" },
  INVENTORY_FLAG: { icon: Boxes, label: "Stock flagged" },
  INVENTORY_ADJUSTED: { icon: Boxes, label: "Stock updated" },
  INVENTORY_ADDED: { icon: Boxes, label: "Material added" },
  INVENTORY_REQUEST_CREATED: { icon: ClipboardCheck, label: "Restock requested" },
  INVENTORY_REQUEST_REVIEWED: { icon: ClipboardCheck, label: "Restock reviewed" },
  INVENTORY_REQUEST_DELIVERED: { icon: Boxes, label: "Restock delivered" },
  PROJECT_CREATED: { icon: Building2, label: "Tower added" },
  ACCESS_DENIED: { icon: ShieldAlert, label: "Access blocked", alert: true },
  USER_CREATED: { icon: Users, label: "Person added" },
  USER_ACCESS_UPDATED: { icon: Users, label: "Access changed" },
  USER_LOGIN: { icon: LogIn, label: "Signed in" },
  USER_LOGOUT: { icon: LogIn, label: "Signed out" },
  SETTINGS_UPDATED: { icon: Settings2, label: "Settings changed" },
  WORKSPACE_CONFIGURED: { icon: Settings2, label: "Workspace set up" },
};

function activityMeta(action: string): { icon: LucideIcon; label: string; alert?: boolean } {
  return ACTION_META[action] ?? { icon: Settings2, label: action.replace(/_/g, " ").toLowerCase() };
}

/** A quiet timeline of who did what. Blocked-access attempts stand out in red. */
export function ActivityList({ items, className }: { items: ActivityDTO[]; className?: string }) {
  if (items.length === 0) {
    return <div className="px-6 py-10 text-center text-sm text-ink-500">Nothing has happened yet.</div>;
  }

  return (
    <ol className={cn("stagger-rows", className)}>
      {items.map((item) => {
        const meta = activityMeta(item.action);
        const Icon = meta.icon;
        return (
          <li
            key={item.id}
            className="flex items-start gap-3.5 border-t border-ink-200/60 px-5 py-3.5 first:border-t-0 sm:px-6"
          >
            <span
              className={cn(
                "mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl",
                meta.alert ? "bg-red-50 text-red-600" : "bg-ink-50 text-ink-600"
              )}
            >
              <Icon className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className={cn("text-[13.5px] leading-snug", meta.alert ? "text-red-700" : "text-ink-900")}>
                {item.summary}
              </p>
              <p className="mt-0.5 text-xs text-ink-400">
                {item.userName} · {relativeDay(item.createdAt)}, {formatTimeIN(item.createdAt)}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
