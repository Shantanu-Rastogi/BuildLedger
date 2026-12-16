"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Building2, Check, Copy, Loader2, Minus, Plus, UserPlus } from "lucide-react";
import { ApiError, apiJson } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { initials } from "@/lib/format";
import { replaceQueryParam } from "@/lib/hooks";
import type { IntegrationStatus } from "@/lib/notifications";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, canAccessModule, isValidRole, type AppModule, type UserRole } from "@/lib/rbac";
import type { ActivityDTO, AdminProjectDTO } from "@/lib/types";
import { ActivityList } from "@/components/ui/Activity";
import { Field, FormError } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Overlay";
import { Pill } from "@/components/ui/Pills";
import { Segmented } from "@/components/ui/Segmented";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toast";

export type AdminTab = "team" | "towers" | "integrations" | "company" | "activity";

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
}

interface CompanySettings {
  companyName: string;
  gstin: string;
  registeredAddress: string;
  supportEmail: string;
  supportPhone: string;
  defaultPaymentDays: number;
  lateInterestRatePct: number;
  ccLoanBankByDefault: boolean;
}

const ROLES: UserRole[] = ["ADMIN", "FINANCE", "INVENTORY"];

const ACCESS_ROWS: Array<{ label: string; detail: string; module: AppModule }> = [
  { label: "Home", detail: "Company-wide collections and stock alerts", module: "overview" },
  { label: "Contracts", detail: "Buyer agreements and payment plans", module: "finance" },
  { label: "Milestones", detail: "Certify stages and bill buyers", module: "finance" },
  { label: "Demands", detail: "Letters, reminders and payments", module: "finance" },
  { label: "Inventory", detail: "Site materials and stock flags", module: "inventory" },
  { label: "Team & settings", detail: "People, connections and activity", module: "admin" },
];

type ActivityFilter = "ALL" | "SECURITY" | "MONEY" | "STOCK";

const MONEY_ACTIONS = new Set([
  "PAYMENT_RECORDED",
  "AUTO_PAYMENT_RECONCILED",
  "MILESTONE_DEMAND_DISPATCH",
  "CONTRACT_CREATED",
  "DEMAND_REMINDER_SENT",
  "BULK_REMINDER_SENT",
  "TDS_VERIFIED",
  "PROJECT_CREATED",
]);

function matchesActivity(item: ActivityDTO, filter: ActivityFilter): boolean {
  if (filter === "ALL") return true;
  if (filter === "SECURITY") return item.action === "ACCESS_DENIED" || item.action.startsWith("USER_");
  if (filter === "MONEY") return MONEY_ACTIONS.has(item.action);
  return item.action.startsWith("INVENTORY_");
}

const GO_LIVE_STEPS = [
  {
    title: "Email",
    body: "Create a Resend account, verify your company domain, then add RESEND_API_KEY and EMAIL_FROM.",
  },
  {
    title: "WhatsApp",
    body: "Verify the business with Meta, add a dedicated number, get the template below approved, then add the access token and phone number ID.",
  },
  {
    title: "Contract reading",
    body: "Add GEMINI_API_KEY so scanned PDFs and custom agreement layouts can also be read automatically.",
  },
  {
    title: "Auto-reconcile payment emails",
    body: "Set INBOUND_EMAIL_WEBHOOK_SECRET and forward bank NEFT/RTGS alerts to /api/integrations/email-webhook so demands mark themselves paid.",
  },
  {
    title: "Restart",
    body: "Restart BuildLedger. Each connection switches from Setup needed to Live automatically.",
  },
];

const EMPTY_TOWER = {
  name: "",
  tower: "",
  location: "",
  reraNumber: "",
  totalFloors: "12",
  totalUnits: "48",
  gstRate: "5",
  escrowAccountName: "",
  escrowAccountNo: "",
  escrowIfsc: "",
};

export function AdminWorkspace({
  currentUserId,
  initialUsers,
  initialProjects,
  initialSettings,
  integrations,
  whatsappTemplate,
  whatsappTemplateName,
  initialActivity,
  initialTab,
}: {
  currentUserId: string;
  initialUsers: UserRow[];
  initialProjects: AdminProjectDTO[];
  initialSettings: CompanySettings;
  integrations: IntegrationStatus[];
  whatsappTemplate: string;
  whatsappTemplateName: string;
  initialActivity: ActivityDTO[];
  initialTab: AdminTab;
}) {
  const toast = useToast();
  const router = useRouter();

  const [tab, setTab] = useState<AdminTab>(initialTab);
  const [users, setUsers] = useState<UserRow[]>(initialUsers);
  const [projects, setProjects] = useState<AdminProjectDTO[]>(initialProjects);
  const [settings, setSettings] = useState<CompanySettings>(initialSettings);
  const [activity, setActivity] = useState<ActivityDTO[]>(initialActivity);
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("ALL");
  const [busy, setBusy] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [newUser, setNewUser] = useState({ name: "", email: "", password: "", role: "FINANCE" as UserRole });
  const [addError, setAddError] = useState<string | null>(null);

  const [towerOpen, setTowerOpen] = useState(false);
  const [newTower, setNewTower] = useState(EMPTY_TOWER);
  const [towerError, setTowerError] = useState<string | null>(null);

  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const liveCount = integrations.filter((i) => i.mode === "LIVE").length;
  const blockedCount = useMemo(() => activity.filter((a) => a.action === "ACCESS_DENIED").length, [activity]);
  const shownActivity = useMemo(() => activity.filter((a) => matchesActivity(a, activityFilter)), [activity, activityFilter]);

  function changeTab(next: AdminTab) {
    setTab(next);
    replaceQueryParam("tab", next);
  }

  async function refresh() {
    try {
      const [usersData, settingsData] = await Promise.all([
        apiJson<{ users?: UserRow[] }>("/api/admin/users"),
        apiJson<{ activity?: ActivityDTO[]; projects?: AdminProjectDTO[] }>("/api/admin/settings"),
      ]);
      if (usersData.users) setUsers(usersData.users);
      if (settingsData.activity) setActivity(settingsData.activity);
      if (settingsData.projects) setProjects(settingsData.projects);
    } catch {
      // The next action will refresh again; stale lists are not worth an error here.
    }
  }

  async function updateUser(user: UserRow, patch: { role?: UserRole; active?: boolean }) {
    setBusy(`user:${user.id}`);
    try {
      const data = await apiJson<{ user?: UserRow }>(`/api/admin/users/${encodeURIComponent(user.id)}`, {
        method: "PATCH",
        fallbackError: "Please try again.",
        body: patch,
      });
      if (!data.user) {
        toast({ title: "Not changed", description: "Please try again.", tone: "error" });
        return;
      }
      await refresh();
      const role = isValidRole(data.user.role) ? ROLE_LABELS[data.user.role] : data.user.role;
      toast({
        title:
          patch.active === false
            ? `${user.name} can no longer sign in`
            : patch.active === true
            ? `${user.name} can sign in again`
            : `${user.name} is now ${role}`,
      });
    } catch (err) {
      toast({
        title: "Not changed",
        description: err instanceof ApiError ? err.message : "Could not reach the server.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  async function submitNewUser(event: FormEvent) {
    event.preventDefault();
    setAddError(null);
    if (newUser.password.length < 8) {
      setAddError("The password needs at least 8 characters.");
      return;
    }
    setBusy("add");
    try {
      const data = await apiJson<{ user?: UserRow }>("/api/admin/users", {
        method: "POST",
        fallbackError: "The account could not be created.",
        body: newUser,
      });
      if (!data.user) {
        setAddError("The account could not be created.");
        return;
      }
      await refresh();
      setAddOpen(false);
      setNewUser({ name: "", email: "", password: "", role: "FINANCE" });
      toast({ title: `${data.user.name} added`, description: `They can sign in as ${ROLE_LABELS[newUser.role]}.` });
    } catch (err) {
      setAddError(err instanceof ApiError ? err.message : "Could not reach the server. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function submitNewTower(event: FormEvent) {
    event.preventDefault();
    setTowerError(null);
    setBusy("tower");
    try {
      const gstValue = newTower.gstRate.trim() === "" ? 5 : Number(newTower.gstRate);
      const data = await apiJson<{ project?: AdminProjectDTO }>("/api/admin/projects", {
        method: "POST",
        fallbackError: "The tower could not be added.",
        body: {
          name: newTower.name,
          tower: newTower.tower,
          location: newTower.location,
          reraNumber: newTower.reraNumber,
          totalFloors: Number(newTower.totalFloors) || 12,
          totalUnits: Number(newTower.totalUnits) || 48,
          gstRate: Number.isFinite(gstValue) ? gstValue : 5,
          escrowAccountName: newTower.escrowAccountName,
          escrowAccountNo: newTower.escrowAccountNo,
          escrowIfsc: newTower.escrowIfsc,
        },
      });
      if (!data.project) {
        setTowerError("The tower could not be added.");
        return;
      }
      await refresh();
      router.refresh();
      setTowerOpen(false);
      setNewTower(EMPTY_TOWER);
      toast({
        title: `${data.project.name}, ${data.project.tower} added`,
        description: "8 standard construction stages were created automatically.",
      });
    } catch (err) {
      setTowerError(err instanceof ApiError ? err.message : "Could not reach the server. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function saveSettings(event: FormEvent) {
    event.preventDefault();
    setSettingsError(null);
    setBusy("settings");
    try {
      await apiJson("/api/admin/settings", {
        method: "PATCH",
        fallbackError: "The details could not be saved.",
        body: settings,
      });
      await refresh();
      router.refresh();
      toast({ title: "Company details saved", description: "New demand letters will use them." });
    } catch (err) {
      setSettingsError(err instanceof ApiError ? err.message : "Could not reach the server. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function copyTemplate() {
    try {
      await navigator.clipboard.writeText(whatsappTemplate);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast({ title: "Could not copy", description: "Select the text and copy it by hand.", tone: "error" });
    }
  }

  return (
    <div className="stagger space-y-6">
      <Segmented<AdminTab>
        ariaLabel="Settings section"
        value={tab}
        onChange={changeTab}
        options={[
          { value: "team", label: "Team", count: users.length },
          { value: "towers", label: "Towers", count: projects.length },
          {
            value: "integrations",
            label: "Connections",
            dotClassName: liveCount === integrations.length ? "bg-emerald-500" : "bg-amber-500",
          },
          { value: "company", label: "Company" },
          { value: "activity", label: "Activity" },
        ]}
      />

      {/* ============================== Team ============================== */}
      {tab === "team" && (
        <div key="team" className="stagger grid gap-6 lg:grid-cols-12 lg:items-start">
          <section className="card overflow-hidden lg:col-span-7">
            <div className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6">
              <div>
                <h2 className="text-[15px] font-semibold tracking-tight text-ink-900">People</h2>
                <p className="mt-0.5 text-[13px] text-ink-500">Each person sees only what their role allows.</p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setAddError(null);
                  setAddOpen(true);
                }}
              >
                <UserPlus className="h-3.5 w-3.5" />
                Add a person
              </button>
            </div>
            <ul className="stagger-rows border-t border-ink-200/70">
              {users.map((user) => {
                const self = user.id === currentUserId;
                const rowBusy = busy === `user:${user.id}`;
                return (
                  <li
                    key={user.id}
                    className={cn(
                      "flex flex-wrap items-center gap-3 border-t border-ink-200/60 px-5 py-3.5 first:border-t-0 sm:px-6",
                      !user.active && "bg-ink-25"
                    )}
                  >
                    <span
                      className={cn(
                        "grid h-10 w-10 shrink-0 place-items-center rounded-xl text-xs font-semibold",
                        user.active ? "bg-ink-900 text-white" : "bg-ink-200 text-ink-500"
                      )}
                    >
                      {initials(user.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className={cn("truncate text-sm font-medium", user.active ? "text-ink-900" : "text-ink-500")}>
                          {user.name}
                        </span>
                        {self && (
                          <Pill tone="brand" dot={false}>
                            You
                          </Pill>
                        )}
                        {!user.active && <Pill tone="neutral">Access off</Pill>}
                      </div>
                      <div className="truncate text-xs text-ink-500">{user.email}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {rowBusy && <Loader2 className="h-4 w-4 animate-spin text-ink-400" />}
                      <Select<UserRole>
                        ariaLabel={`Role for ${user.name}`}
                        size="sm"
                        align="end"
                        className="w-[132px]"
                        value={isValidRole(user.role) ? user.role : ""}
                        disabled={self || rowBusy}
                        onChange={(role) => void updateUser(user, { role })}
                        options={ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))}
                      />
                      {!self && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={rowBusy}
                          onClick={() => void updateUser(user, { active: !user.active })}
                        >
                          {user.active ? "Switch off" : "Switch on"}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="border-t border-ink-200/70 px-5 py-3 text-xs leading-relaxed text-ink-500 sm:px-6">
              Removing access takes effect immediately. Newly granted areas appear the next time the person signs in.
            </p>
          </section>

          <section className="card overflow-hidden lg:col-span-5">
            <div className="px-5 py-4 sm:px-6">
              <h2 className="text-[15px] font-semibold tracking-tight text-ink-900">Who sees what</h2>
              <p className="mt-0.5 text-[13px] text-ink-500">
                Enforced on every page and every request, not just hidden from the menu.
              </p>
            </div>
            <table className="w-full text-[13px]">
              <thead className="table-head">
                <tr>
                  <th className="sm:!pl-6">Area</th>
                  {ROLES.map((role) => (
                    <th key={role} className="!px-2 !text-center">
                      {ROLE_LABELS[role]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ACCESS_ROWS.map((row) => (
                  <tr key={row.label} className="border-t border-ink-200/60 first:border-t-0">
                    <td className="px-5 py-3 sm:pl-6">
                      <div className="font-medium text-ink-900">{row.label}</div>
                      <div className="text-xs text-ink-500">{row.detail}</div>
                    </td>
                    {ROLES.map((role) => {
                      const allowed = canAccessModule(role, row.module);
                      return (
                        <td key={role} className="px-2 py-3 text-center">
                          {allowed ? (
                            <span className="mx-auto grid h-5 w-5 place-items-center rounded-full bg-emerald-600 text-white">
                              <Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" />
                              <span className="sr-only">Allowed</span>
                            </span>
                          ) : (
                            <span>
                              <Minus className="mx-auto h-4 w-4 text-ink-200" aria-hidden="true" />
                              <span className="sr-only">No access</span>
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-ink-200/70 px-5 py-3 text-xs leading-relaxed text-ink-500 sm:px-6">
              {blockedCount > 0
                ? `${blockedCount} blocked attempt${blockedCount === 1 ? "" : "s"} recorded. See Activity.`
                : "Any attempt to open a restricted area is blocked and recorded under Activity."}
            </p>
          </section>
        </div>
      )}

      {/* =========================== Connections =========================== */}
      {tab === "integrations" && (
        <div key="integrations" className="stagger grid gap-6 lg:grid-cols-12">
          <div className="stagger space-y-4 lg:col-span-7">
            {integrations.map((integration) => {
              const live = integration.mode === "LIVE";
              return (
                <section key={integration.id} className="card p-5 sm:p-6">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h2 className="text-[15px] font-semibold tracking-tight text-ink-900">{integration.name}</h2>
                      <div className="mt-0.5 text-[13px] text-ink-500">{integration.provider}</div>
                    </div>
                    <Pill tone={live ? "green" : "amber"} className="shrink-0">
                      {live ? "Live" : "Setup needed"}
                    </Pill>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-ink-600">{integration.description}</p>
                  <div className="mt-4 flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-xs text-ink-400">{live ? "Using" : "Needs"}</span>
                    {integration.envVars.map((name) => (
                      <code key={name} className="ref rounded-md bg-ink-100 px-2 py-1 text-[11px] text-ink-700">
                        {name}
                      </code>
                    ))}
                  </div>
                </section>
              );
            })}

            <section className="card p-5 sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-[15px] font-semibold tracking-tight text-ink-900">WhatsApp message template</h2>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-ink-500">
                    Register this as a Utility template named <code className="ref text-ink-700">{whatsappTemplateName}</code>{" "}
                    in Meta Business Manager. BuildLedger fills in the six numbered fields for each buyer.
                  </p>
                </div>
                <button type="button" className="btn btn-secondary btn-sm shrink-0" onClick={() => void copyTemplate()}>
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="scroll-area mt-4 overflow-x-auto whitespace-pre-wrap rounded-xl bg-ink-50 p-4 font-mono text-[12px] leading-relaxed text-ink-800">
                {whatsappTemplate}
              </pre>
            </section>
          </div>

          <section className="card self-start p-5 sm:p-6 lg:col-span-5">
            <h2 className="text-[15px] font-semibold tracking-tight text-ink-900">Going live</h2>
            <p className="mt-0.5 text-[13px] leading-relaxed text-ink-500">
              Until a key is added, nothing is delivered externally. Messages are saved in the Demands outbox so you can
              verify every letter before switching live.
            </p>
            <ol className="mt-5 space-y-5">
              {GO_LIVE_STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-3.5">
                  <span className="num grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ink-900 text-[11px] font-semibold text-white">
                    {index + 1}
                  </span>
                  <div>
                    <div className="text-sm font-medium text-ink-900">{step.title}</div>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-ink-500">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="mt-5 border-t border-ink-200/70 pt-4 text-xs leading-relaxed text-ink-500">
              Environment variables live on the server (<code className="ref text-ink-700">.env</code> or hosting secrets)
              and are never exposed to the browser.
            </p>
          </section>
        </div>
      )}

      {/* ============================= Towers ============================= */}
      {tab === "towers" && (
        <section key="towers" className="card animate-rise overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-[15px] font-semibold tracking-tight text-ink-900">Towers &amp; RERA escrow accounts</h2>
              <p className="mt-0.5 text-[13px] text-ink-500">
                Every new tower starts with 8 construction stages and its own RERA escrow details on demand letters.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setTowerError(null);
                setTowerOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Add a tower
            </button>
          </div>
          <div className="overflow-x-auto border-t border-ink-200/70">
            <table className="w-full min-w-[780px] text-sm">
              <thead className="table-head">
                <tr>
                  <th className="sm:!pl-6">Tower</th>
                  <th>RERA number</th>
                  <th>RERA escrow account</th>
                  <th className="!text-right">Buyers</th>
                  <th className="!text-right sm:!pr-6">Stages built</th>
                </tr>
              </thead>
              <tbody className="stagger-rows">
                {projects.map((p) => (
                  <tr key={p.id} className="border-t border-ink-200/60 first:border-t-0">
                    <td className="px-5 py-4 sm:pl-6">
                      <div className="flex items-center gap-2.5">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-ink-100 text-ink-700">
                          <Building2 className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="font-medium text-ink-900">
                            {p.name}, {p.tower}
                          </div>
                          <div className="text-xs text-ink-500">
                            {p.location} · {p.totalFloors} floors · {p.totalUnits} units · {p.gstRate}% GST
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="ref whitespace-nowrap px-5 py-4 text-xs text-ink-700">{p.reraNumber}</td>
                    <td className="px-5 py-4">
                      <div className="text-[13px] font-medium text-ink-900">{p.escrowAccountName}</div>
                      <div className="ref text-xs text-ink-500">
                        A/c {p.escrowAccountNo} · IFSC {p.escrowIfsc}
                      </div>
                    </td>
                    <td className="num whitespace-nowrap px-5 py-4 text-right text-ink-700">{p.contractCount}</td>
                    <td className="num whitespace-nowrap px-5 py-4 text-right text-ink-700 sm:pr-6">
                      {p.completedStages} / {p.totalStages}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ============================= Company ============================= */}
      {tab === "company" && (
        <div key="company" className="stagger max-w-3xl">
          <form onSubmit={saveSettings} className="card p-5 sm:p-6">
            <h2 className="text-[15px] font-semibold tracking-tight text-ink-900">Company details</h2>
            <p className="mt-0.5 text-[13px] text-ink-500">
              These appear on every demand letter PDF, receipt, statement of account, email, and WhatsApp notice.
            </p>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field label="Company name" className="sm:col-span-2">
                <input
                  className="input"
                  required
                  value={settings.companyName}
                  onChange={(e) => setSettings({ ...settings, companyName: e.target.value })}
                />
              </Field>
              <Field label="Registered address" className="sm:col-span-2">
                <input
                  className="input"
                  required
                  value={settings.registeredAddress}
                  onChange={(e) => setSettings({ ...settings, registeredAddress: e.target.value })}
                />
              </Field>
              <Field label="GSTIN">
                <input
                  className="input ref uppercase"
                  required
                  value={settings.gstin}
                  onChange={(e) => setSettings({ ...settings, gstin: e.target.value })}
                />
              </Field>
              <Field label="Payment due within">
                <div className="relative">
                  <input
                    className="input num pr-14"
                    type="number"
                    min={3}
                    max={60}
                    required
                    value={settings.defaultPaymentDays}
                    onChange={(e) => setSettings({ ...settings, defaultPaymentDays: Number(e.target.value) })}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-ink-400">days</span>
                </div>
              </Field>
              <Field
                label="Delayed payment interest (RERA)"
                hint="Shown on overdue letters and statements (standard RERA rate: SBI MCLR + 2%). Set to 0 to turn off."
                className="sm:col-span-2"
              >
                <div className="relative sm:max-w-[220px]">
                  <input
                    className="input num pr-16"
                    type="number"
                    min={0}
                    max={36}
                    step="0.1"
                    required
                    value={settings.lateInterestRatePct}
                    onChange={(e) => setSettings({ ...settings, lateInterestRatePct: Number(e.target.value) })}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-ink-400">% p.a.</span>
                </div>
              </Field>
              <Field label="Collections email">
                <input
                  className="input"
                  type="email"
                  required
                  value={settings.supportEmail}
                  onChange={(e) => setSettings({ ...settings, supportEmail: e.target.value })}
                />
              </Field>
              <Field label="Collections phone">
                <input
                  className="input num"
                  required
                  value={settings.supportPhone}
                  onChange={(e) => setSettings({ ...settings, supportPhone: e.target.value })}
                />
              </Field>
            </div>

            <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-xl border border-ink-200/80 p-3.5 transition hover:border-ink-300">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-brand-600"
                checked={settings.ccLoanBankByDefault}
                onChange={(e) => setSettings({ ...settings, ccLoanBankByDefault: e.target.checked })}
              />
              <span>
                <span className="block text-sm font-medium text-ink-900">Copy the buyer&apos;s loan bank on demand emails</span>
                <span className="mt-0.5 block text-[13px] text-ink-500">
                  The bank&apos;s loan desk gets the same letter, so the disbursement is released sooner.
                </span>
              </span>
            </label>

            <FormError message={settingsError} className="mt-4" />

            <div className="mt-5 flex justify-end">
              <button type="submit" className="btn btn-brand" disabled={busy === "settings"}>
                {busy === "settings" && <Loader2 className="h-4 w-4 animate-spin" />}
                Save details
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ============================= Activity ============================= */}
      {tab === "activity" && (
        <section key="activity" className="card animate-rise overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-[15px] font-semibold tracking-tight text-ink-900">Activity</h2>
              <p className="mt-0.5 text-[13px] text-ink-500">Who did what, newest first. Blocked attempts are shown in red.</p>
            </div>
            <Segmented<ActivityFilter>
              size="sm"
              ariaLabel="Filter activity"
              value={activityFilter}
              onChange={setActivityFilter}
              options={[
                { value: "ALL", label: "All" },
                { value: "MONEY", label: "Money" },
                { value: "STOCK", label: "Stock" },
                { value: "SECURITY", label: "Access" },
              ]}
            />
          </div>
          <div className="border-t border-ink-200/70" key={activityFilter}>
            <ActivityList items={shownActivity} />
          </div>
        </section>
      )}

      {/* --------------------------------------------------- Add a person */}
      <Modal
        open={addOpen}
        onClose={() => busy !== "add" && setAddOpen(false)}
        width="md"
        title="Add a person"
        subtitle="They sign in with this email and password, and see only what their role allows."
      >
        <form onSubmit={submitNewUser} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" className="sm:col-span-2">
              <input
                className="input"
                required
                minLength={2}
                value={newUser.name}
                onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                placeholder="Amit Kulkarni"
              />
            </Field>
            <Field label="Work email">
              <input
                className="input"
                type="email"
                required
                autoComplete="off"
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                placeholder="amit@company.in"
              />
            </Field>
            <Field label="Password">
              <input
                className="input"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                placeholder="At least 8 characters"
              />
            </Field>
          </div>

          <div>
            <span className="field-label">Role</span>
            <div className="grid gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label="Role">
              {ROLES.map((role) => {
                const active = newUser.role === role;
                return (
                  <button
                    key={role}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setNewUser({ ...newUser, role })}
                    className={cn(
                      "cursor-pointer rounded-xl border p-3.5 text-left transition-all duration-200",
                      active ? "border-brand-500 bg-white shadow-card ring-1 ring-brand-500" : "border-ink-200 hover:border-ink-400"
                    )}
                  >
                    <span className="block text-[13px] font-semibold text-ink-900">{ROLE_LABELS[role]}</span>
                    <span className="mt-1 block text-xs leading-relaxed text-ink-500">{ROLE_DESCRIPTIONS[role]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <FormError message={addError} />

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn btn-ghost" disabled={busy === "add"} onClick={() => setAddOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-brand" disabled={busy === "add"}>
              {busy === "add" && <Loader2 className="h-4 w-4 animate-spin" />}
              Add person
            </button>
          </div>
        </form>
      </Modal>

      {/* --------------------------------------------------- Add a tower */}
      <Modal
        open={towerOpen}
        onClose={() => busy !== "tower" && setTowerOpen(false)}
        width="md"
        title="Add a tower"
        subtitle="BuildLedger sets up 8 standard construction-linked payment stages and links its RERA escrow account to every demand letter."
      >
        <form onSubmit={submitNewTower} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-6">
            <Field label="Project name" className="sm:col-span-3">
              <input
                className="input"
                required
                minLength={2}
                value={newTower.name}
                onChange={(e) => setNewTower({ ...newTower, name: e.target.value })}
                placeholder="Meridian Heights"
              />
            </Field>
            <Field label="Tower / Wing" className="sm:col-span-3">
              <input
                className="input"
                required
                value={newTower.tower}
                onChange={(e) => setNewTower({ ...newTower, tower: e.target.value })}
                placeholder="Tower B"
              />
            </Field>
            <Field label="Location" className="sm:col-span-3">
              <input
                className="input"
                required
                minLength={2}
                value={newTower.location}
                onChange={(e) => setNewTower({ ...newTower, location: e.target.value })}
                placeholder="Baner, Pune"
              />
            </Field>
            <Field label="RERA registration no." className="sm:col-span-3">
              <input
                className="input ref uppercase"
                required
                minLength={4}
                value={newTower.reraNumber}
                onChange={(e) => setNewTower({ ...newTower, reraNumber: e.target.value })}
                placeholder="P52100062901"
              />
            </Field>
            <Field label="Floors" className="sm:col-span-2">
              <input
                className="input num"
                type="number"
                min={1}
                max={120}
                required
                value={newTower.totalFloors}
                onChange={(e) => setNewTower({ ...newTower, totalFloors: e.target.value })}
              />
            </Field>
            <Field label="Total units" className="sm:col-span-2">
              <input
                className="input num"
                type="number"
                min={1}
                max={2000}
                required
                value={newTower.totalUnits}
                onChange={(e) => setNewTower({ ...newTower, totalUnits: e.target.value })}
              />
            </Field>
            <Field label="GST %" className="sm:col-span-2">
              <input
                className="input num"
                type="number"
                min={0}
                max={28}
                step="0.5"
                required
                value={newTower.gstRate}
                onChange={(e) => setNewTower({ ...newTower, gstRate: e.target.value })}
              />
            </Field>
            <Field label="RERA escrow beneficiary name" className="sm:col-span-6">
              <input
                className="input"
                required
                minLength={3}
                value={newTower.escrowAccountName}
                onChange={(e) => setNewTower({ ...newTower, escrowAccountName: e.target.value })}
                placeholder="Meridian Buildcon - Heights Tower B RERA Escrow"
              />
            </Field>
            <Field label="Escrow account number" className="sm:col-span-3">
              <input
                className="input ref"
                required
                minLength={6}
                value={newTower.escrowAccountNo}
                onChange={(e) => setNewTower({ ...newTower, escrowAccountNo: e.target.value })}
                placeholder="50200099418273"
              />
            </Field>
            <Field label="IFSC code" className="sm:col-span-3">
              <input
                className="input ref uppercase"
                required
                minLength={6}
                value={newTower.escrowIfsc}
                onChange={(e) => setNewTower({ ...newTower, escrowIfsc: e.target.value })}
                placeholder="HDFC0000148"
              />
            </Field>
          </div>

          <FormError message={towerError} />

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn btn-ghost" disabled={busy === "tower"} onClick={() => setTowerOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-brand" disabled={busy === "tower"}>
              {busy === "tower" && <Loader2 className="h-4 w-4 animate-spin" />}
              Add tower
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
