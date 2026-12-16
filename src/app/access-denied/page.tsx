import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { recordAccessDenied } from "@/lib/audit";
import { firstParam } from "@/lib/http";
import { canAccessPath, ROLE_DESCRIPTIONS, ROLE_HOME_ROUTE, ROLE_LABELS } from "@/lib/rbac";
import { LogoMark } from "@/components/ui/Brand";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "No access" };

export default async function AccessDeniedPage({
  searchParams,
}: {
  searchParams: { attempted?: string | string[] };
}) {
  const user = await getCurrentUser();
  const raw = firstParam(searchParams.attempted);
  const attempted = raw && raw.startsWith("/") ? raw.slice(0, 120) : null;

  // Only log when this account genuinely cannot open the page that was asked for.
  if (user && attempted && !canAccessPath(user.role, attempted)) {
    await recordAccessDenied(user, attempted);
  }

  const homeHref = user ? ROLE_HOME_ROUTE[user.role] : "/login";

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <div className="stagger w-full max-w-md text-center">
        <div className="flex justify-center">
          <LogoMark size={40} />
        </div>

        <div className="card mt-8 p-8">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-ink-50 text-ink-700">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="mt-5 font-display text-[34px] leading-tight text-ink-900">This area is off limits</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-ink-500">
            {user ? (
              <>
                You are signed in as <span className="font-medium text-ink-900">{ROLE_LABELS[user.role]}</span>.{" "}
                {ROLE_DESCRIPTIONS[user.role]}
              </>
            ) : (
              "Please sign in to continue."
            )}
          </p>

          {attempted && (
            <div className="well mt-5 px-4 py-3 text-left text-[13px] text-ink-600">
              <span className="text-ink-400">You tried to open </span>
              <span className="ref text-ink-900">{attempted}</span>
              <span className="text-ink-400">. The owner can see this attempt in the activity log.</span>
            </div>
          )}

          <Link href={homeHref} className="btn btn-primary mt-6 w-full">
            <ArrowLeft className="h-4 w-4" />
            {user ? "Back to my workspace" : "Go to sign in"}
          </Link>
        </div>
      </div>
    </div>
  );
}
