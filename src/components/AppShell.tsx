"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Boxes,
  FileText,
  Home,
  Layers,
  LogOut,
  Menu,
  Send,
  Settings2,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { canAccessModule, ROLE_LABELS, type AppModule, type UserRole } from "@/lib/rbac";
import { initials, shortCompanyName } from "@/lib/format";
import { cn } from "@/lib/cn";
import { useIsoLayoutEffect } from "@/lib/hooks";
import { LogoMark } from "@/components/ui/Brand";
import { ToastProvider } from "@/components/ui/Toast";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  module: AppModule;
  /** Position in the collections workflow, shown as a small number. */
  step?: number;
}

interface NavGroup {
  id: string;
  label: string | null;
  items: NavItem[];
}

const NAV: NavGroup[] = [
  {
    id: "home",
    label: null,
    items: [{ href: "/overview", label: "Home", icon: Home, module: "overview" }],
  },
  {
    id: "collections",
    label: "Collections",
    items: [
      { href: "/finance", label: "Summary", icon: Wallet, module: "finance" },
      { href: "/contracts", label: "Contracts", icon: FileText, module: "finance", step: 1 },
      { href: "/milestones", label: "Milestones", icon: Layers, module: "finance", step: 2 },
      { href: "/demands", label: "Demands", icon: Send, module: "finance", step: 3 },
    ],
  },
  {
    id: "site",
    label: "Site",
    items: [{ href: "/inventory", label: "Inventory", icon: Boxes, module: "inventory" }],
  },
  {
    id: "admin",
    label: "Admin",
    items: [{ href: "/admin", label: "Team & settings", icon: Settings2, module: "admin" }],
  },
];

export interface ShellUser {
  name: string;
  email: string;
  role: UserRole;
}

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function visibleGroups(role: UserRole): NavGroup[] {
  return NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => canAccessModule(role, item.module)),
  })).filter((group) => group.items.length > 0);
}

/** Navigation with a single highlight that slides to the current page. */
function SidebarNav({ role, onNavigate }: { role: UserRole; onNavigate?: () => void }) {
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<{ top: number; height: number } | null>(null);
  const groups = visibleGroups(role);

  const measure = useCallback(() => {
    const active = containerRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    if (active) setIndicator({ top: active.offsetTop, height: active.offsetHeight });
    else setIndicator(null);
  }, []);

  useIsoLayoutEffect(measure, [pathname, role, measure]);
  useEffect(() => {
    window.addEventListener("resize", measure);
    document.fonts?.ready.then(measure).catch(() => {});
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  return (
    <div ref={containerRef} className="relative">
      {indicator && (
        <span
          aria-hidden="true"
          className="absolute inset-x-0 top-0 rounded-xl bg-white shadow-card ring-1 ring-ink-900/[0.04] transition-[transform,height] duration-500 ease-out-expo"
          style={{ height: indicator.height, transform: `translateY(${indicator.top}px)` }}
        />
      )}

      {groups.map((group, groupIndex) => (
        <div key={group.id} className={cn(groupIndex > 0 && "mt-6")}>
          {group.label && <div className="eyebrow mb-1.5 px-3 text-ink-400">{group.label}</div>}
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                data-active={active}
                aria-current={active ? "page" : undefined}
                onClick={onNavigate}
                className={cn(
                  "group relative z-10 flex h-10 items-center gap-3 rounded-xl px-3 text-sm transition-colors duration-200",
                  active ? "font-medium text-ink-900" : "text-ink-600 hover:bg-ink-900/[0.04] hover:text-ink-900"
                )}
              >
                <Icon
                  className={cn(
                    "h-[17px] w-[17px] shrink-0 transition-colors duration-200",
                    active ? "text-brand-600" : "text-ink-400 group-hover:text-ink-700"
                  )}
                />
                <span className="truncate">{item.label}</span>
                {item.step && (
                  <span
                    className={cn(
                      "num ml-auto grid h-[18px] w-[18px] place-items-center rounded-full text-[10px] font-semibold",
                      active ? "bg-brand-50 text-brand-700" : "bg-ink-200/75 text-ink-500"
                    )}
                    title={`Step ${item.step} of the collections flow`}
                  >
                    {item.step}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function SidebarBody({
  user,
  companyName,
  onNavigate,
  onSignOut,
  signingOut,
}: {
  user: ShellUser;
  companyName: string;
  onNavigate?: () => void;
  onSignOut: () => void;
  signingOut: boolean;
}) {
  const shortCompany = shortCompanyName(companyName);

  return (
    <div className="flex h-full flex-col text-ink-900">
      <div className="flex items-center gap-3 px-2 pb-6 pt-2">
        <LogoMark size={36} />
        <div className="min-w-0">
          <div className="text-[17px] font-semibold leading-none tracking-tight text-ink-900">BuildLedger</div>
          <div className="mt-1.5 truncate text-xs text-ink-500">{shortCompany}</div>
        </div>
      </div>

      <nav className="scroll-area -mx-1 flex-1 overflow-y-auto px-1 pb-4" aria-label="Main">
        <SidebarNav role={user.role} onNavigate={onNavigate} />
      </nav>

      <div className="flex items-center gap-3 rounded-2xl bg-white p-2.5 shadow-card ring-1 ring-ink-900/[0.04]">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-ink-900 text-xs font-semibold text-white">
          {initials(user.name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium text-ink-900">{user.name}</div>
          <div className="truncate text-xs text-ink-500">{ROLE_LABELS[user.role]}</div>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          disabled={signingOut}
          title="Sign out"
          aria-label="Sign out"
          className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg text-ink-400 transition hover:bg-ink-100 hover:text-ink-900 disabled:opacity-50"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function currentCrumb(pathname: string): { group: string | null; page: string } {
  for (const group of NAV) {
    const item = group.items.find((i) => isActive(pathname, i.href));
    if (item) return { group: group.label, page: item.label };
  }
  return { group: null, page: "BuildLedger" };
}

export function AppShell({
  user,
  companyName,
  sandbox,
  children,
}: {
  user: ShellUser;
  companyName: string;
  /** True while email / WhatsApp credentials are not yet connected and dispatches stay in the outbox. */
  sandbox: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const sheetRef = useRef<HTMLElement>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  // Every page starts at the top, on both the desktop sheet and the mobile window.
  useEffect(() => {
    sheetRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
    setMobileOpen(false);
  }, [pathname]);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  const crumb = currentCrumb(pathname);
  const seesMessaging = user.role === "ADMIN" || user.role === "FINANCE";
  const outboxNote =
    "Email or WhatsApp keys are not yet connected. Notices are saved to the outbox until configured in Settings.";

  return (
    <ToastProvider>
      <div className="flex min-h-screen bg-canvas">
        {/* Desktop sidebar */}
        <aside className="sticky top-0 hidden h-screen w-[264px] shrink-0 bg-canvas p-4 lg:block">
          <SidebarBody
            user={user}
            companyName={companyName}
            onSignOut={handleSignOut}
            signingOut={signingOut}
          />
        </aside>

        {/* Mobile sidebar (visibility flips after the slide-out finishes, so it is never focusable while closed) */}
        <div
          className={cn(
            "fixed inset-0 z-[60] transition-[visibility] duration-[420ms] lg:hidden",
            mobileOpen ? "visible" : "invisible"
          )}
          aria-hidden={!mobileOpen}
        >
          <div
            className={cn(
              "absolute inset-0 bg-ink-950/35 backdrop-blur-[2px] transition-opacity duration-300",
              mobileOpen ? "opacity-100" : "opacity-0"
            )}
            onClick={() => setMobileOpen(false)}
          />
          <div
            className={cn(
              "absolute inset-y-0 left-0 w-[284px] max-w-[86vw] bg-canvas p-4 shadow-pop transition-transform duration-[420ms] ease-out-expo",
              mobileOpen ? "translate-x-0" : "-translate-x-full"
            )}
          >
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close menu"
              className="absolute right-3 top-4 grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-ink-500 transition hover:bg-ink-200/70 hover:text-ink-900"
            >
              <X className="h-4 w-4" />
            </button>
            <SidebarBody
              user={user}
              companyName={companyName}
              onNavigate={() => setMobileOpen(false)}
              onSignOut={handleSignOut}
              signingOut={signingOut}
            />
          </div>
        </div>

        {/* The sheet: warm off-white canvas with a bright white workspace */}
        <main
          ref={sheetRef}
          className="sheet-scroll scroll-area relative min-w-0 flex-1 bg-white lg:my-3 lg:mr-3 lg:h-[calc(100dvh-1.5rem)] lg:overflow-y-auto lg:rounded-[24px] lg:border lg:border-ink-200/70 lg:shadow-sheet"
        >
          <div className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-ink-200/70 bg-white/88 px-4 backdrop-blur-xl sm:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open menu"
                className="btn btn-secondary btn-sm btn-icon lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="flex min-w-0 items-center gap-2 text-[13px]">
                {crumb.group && (
                  <>
                    <span className="hidden text-ink-400 sm:inline">{crumb.group}</span>
                    <span className="hidden text-ink-300 sm:inline">/</span>
                  </>
                )}
                <span className="truncate font-medium text-ink-900">{crumb.page}</span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              {sandbox &&
                seesMessaging &&
                (user.role === "ADMIN" ? (
                  <Link href="/admin?tab=integrations" title={outboxNote} className="pill pill-amber transition hover:bg-amber-100">
                    <span className="dot live-dot bg-amber-500 text-amber-500" />
                    <span>
                      Outbox mode<span className="hidden md:inline">: connect email &amp; WhatsApp in Settings</span>
                    </span>
                  </Link>
                ) : (
                  <span title={outboxNote} className="pill pill-amber">
                    <span className="dot live-dot bg-amber-500 text-amber-500" />
                    <span>
                      Outbox mode<span className="hidden md:inline">: notices saved in outbox</span>
                    </span>
                  </span>
                ))}
            </div>
          </div>

          <div className="mx-auto w-full max-w-[1180px] px-4 pb-16 pt-8 sm:px-8 lg:px-10 lg:pt-10">{children}</div>
        </main>
      </div>
    </ToastProvider>
  );
}
