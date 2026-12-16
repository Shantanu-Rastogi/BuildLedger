import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { ROLE_HOME_ROUTE } from "@/lib/rbac";
import { LoginScreen } from "@/components/LoginScreen";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect(ROLE_HOME_ROUTE[user.role]);

  return <LoginScreen />;
}
