import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getState } from "@/lib/prisma";
import { companyProfile } from "@/lib/demand-engine";
import { isSandboxMessaging } from "@/lib/notifications";
import { AppShell } from "@/components/AppShell";

export const dynamic = "force-dynamic";

/**
 * Shared frame for every signed-in screen. Because it is a layout, the sidebar stays
 * mounted while you move between pages and only the content changes.
 * Each page still checks its own role; this only makes sure someone is signed in.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const company = companyProfile(getState());

  return (
    <AppShell
      user={{ name: user.name, email: user.email, role: user.role }}
      companyName={company.companyName}
      sandbox={isSandboxMessaging()}
    >
      {children}
    </AppShell>
  );
}
