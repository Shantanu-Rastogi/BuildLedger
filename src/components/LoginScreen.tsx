"use client";

import { useState, type CSSProperties, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, FileText, Loader2, Lock, Send } from "lucide-react";
import { ApiError, apiJson } from "@/lib/api-client";
import { LogoMark } from "@/components/ui/Brand";
import { FormError } from "@/components/ui/Form";
import { TowerElevation, type TowerStage } from "@/components/ui/TowerElevation";

const HERO_STAGES: TowerStage[] = [
  { id: "h1", code: "MS-01", name: "Booking & Allotment", percent: 10, status: "COMPLETED" },
  { id: "h2", code: "MS-02", name: "Excavation & Plinth", percent: 15, status: "COMPLETED" },
  { id: "h3", code: "MS-03", name: "2nd Floor Slab", percent: 10, status: "COMPLETED" },
  { id: "h4", code: "MS-04", name: "5th Floor Slab", percent: 15, status: "COMPLETED" },
  { id: "h5", code: "MS-05", name: "8th Floor Slab", percent: 15, status: "IN_PROGRESS" },
  { id: "h6", code: "MS-06", name: "Brickwork & Plaster", percent: 15, status: "PENDING" },
  { id: "h7", code: "MS-07", name: "Finishing", percent: 10, status: "PENDING" },
  { id: "h8", code: "MS-08", name: "Possession", percent: 10, status: "PENDING" },
];

const PROOF_POINTS = [
  { icon: FileText, title: "Reads the contract", body: "Buyer, bank and payment stages, straight from the PDF." },
  { icon: Send, title: "Bills on the slab", body: "One click sends every buyer a GST demand letter." },
  { icon: Lock, title: "Keeps teams apart", body: "Finance never sees stock. Site never sees money." },
];

export function LoginScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const data = await apiJson<{ redirectTo?: string }>("/api/auth/login", {
        method: "POST",
        body: { email, password },
        fallbackError: "Sign-in failed. Please try again.",
      });
      router.push(data.redirectTo ?? "/");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not reach the server. Please try again.");
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[1.12fr_1fr]">
      {/* ------------------------------------------------------------ Hero */}
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-[#0F0E0C] via-[#171512] to-[#231914] text-white lg:block">
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)",
            backgroundSize: "56px 56px",
            maskImage: "radial-gradient(ellipse at 70% 60%, black 10%, transparent 70%)",
            WebkitMaskImage: "radial-gradient(ellipse at 70% 60%, black 10%, transparent 70%)",
          }}
        />
        <div className="animate-aurora absolute -right-40 bottom-[-12%] h-[640px] w-[640px] rounded-full bg-brand-500/30 blur-[130px]" />
        <div className="absolute -left-40 -top-40 h-[480px] w-[480px] rounded-full bg-amber-300/[0.07] blur-[110px]" />

        <div className="relative flex h-full min-h-screen flex-col justify-between p-12 xl:p-16">
          <div className="animate-fade flex items-center gap-3">
            <LogoMark size={38} inverted />
            <span className="text-lg font-semibold tracking-tight">BuildLedger</span>
          </div>

          <div className="grid items-center gap-8 xl:grid-cols-[1fr_300px]">
            <div className="max-w-xl">
              <div className="eyebrow animate-rise text-white/45" style={{ "--d": "40ms" } as CSSProperties}>
                Collections and site stock for builders
              </div>
              <h1
                className="animate-rise mt-5 font-display text-[64px] leading-[0.98] tracking-[-0.015em] xl:text-[76px]"
                style={{ "--d": "80ms" } as CSSProperties}
              >
                Every slab,
                <br />
                <span className="italic text-brand-300">billed on time.</span>
              </h1>
              <p
                className="animate-rise mt-6 max-w-md text-[17px] leading-relaxed text-white/60"
                style={{ "--d": "130ms" } as CSSProperties}
              >
                Upload a sale agreement, certify a finished stage, and every buyer gets a GST demand letter by
                email and WhatsApp. No spreadsheets, no chasing.
              </p>
            </div>

            <div className="animate-fade hidden xl:block" style={{ "--d": "150ms" } as CSSProperties}>
              <div className="animate-float">
                <TowerElevation stages={HERO_STAGES} tone="dark" />
              </div>
            </div>
          </div>

          <div className="grid max-w-3xl gap-5 sm:grid-cols-3">
            {PROOF_POINTS.map((point, index) => {
              const Icon = point.icon;
              return (
                <div
                  key={point.title}
                  className="animate-rise border-t border-white/10 pt-4"
                  style={{ "--d": `${180 + index * 50}ms` } as CSSProperties}
                >
                  <Icon className="h-4 w-4 text-brand-300" />
                  <div className="mt-3 text-sm font-medium">{point.title}</div>
                  <p className="mt-1 text-[13px] leading-relaxed text-white/50">{point.body}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- Sign in */}
      <section className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="stagger w-full max-w-[408px]">
          <div className="mb-9 flex items-center gap-3 lg:hidden">
            <LogoMark size={36} />
            <span className="text-lg font-semibold tracking-tight">BuildLedger</span>
          </div>

          <div className="card p-7 sm:p-8">
            <div className="eyebrow text-brand-600">BuildLedger</div>
            <h2 className="mt-2 font-display text-[40px] leading-none tracking-[-0.01em] text-ink-900">
              Sign in
            </h2>
            <p className="mt-2.5 text-[14px] text-ink-500">
              Enter your work email and password to open your workspace.
            </p>

            <form onSubmit={handleSubmit} className="mt-7 space-y-4" noValidate>
              <FormError message={error} />
              <div>
                <label htmlFor="email" className="field-label">
                  Work email
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.in"
                  className="input h-11"
                />
              </div>
              <div>
                <label htmlFor="password" className="field-label">
                  Password
                </label>
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Your password"
                  className="input h-11"
                />
              </div>
              <button
                type="submit"
                disabled={busy || !email || !password}
                className="btn btn-brand mt-1 h-11 w-full"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    Sign in
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          </div>

          <p className="mt-5 text-center text-xs leading-relaxed text-ink-500">
            Need access? Ask your workspace owner to create an account under Team &amp; settings.
          </p>
        </div>
      </section>
    </div>
  );
}
