import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { LogoMark } from "@/components/ui/Brand";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      <div className="card w-full max-w-md p-8 text-center">
        <div className="mx-auto flex justify-center">
          <LogoMark size={44} />
        </div>
        <div className="eyebrow mt-5">404</div>
        <h1 className="mt-2 font-display text-4xl text-ink-900">Page not found</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-500">
          The page you are looking for does not exist or may have moved.
        </p>
        <div className="mt-6">
          <Link href="/" className="btn btn-brand">
            <ArrowLeft className="h-4 w-4" />
            Back to BuildLedger
          </Link>
        </div>
      </div>
    </div>
  );
}
