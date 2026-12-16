"use client";

import { useEffect } from "react";
import Link from "next/link";
import { CircleAlert, RefreshCw } from "lucide-react";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Unhandled application error:", error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      <div className="card w-full max-w-md p-8 text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-red-50 text-red-600">
          <CircleAlert className="h-5 w-5" />
        </div>
        <h1 className="mt-4 font-display text-3xl text-ink-900">Something went wrong</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-500">
          We hit an unexpected error loading this screen. Try again, or return to the home screen.
        </p>
        <div className="mt-6 flex items-center justify-center gap-2.5">
          <button type="button" onClick={reset} className="btn btn-brand">
            <RefreshCw className="h-4 w-4" />
            Try again
          </button>
          <Link href="/" className="btn btn-secondary">
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}
