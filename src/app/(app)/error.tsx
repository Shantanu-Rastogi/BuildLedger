"use client";

import { useEffect } from "react";
import Link from "next/link";
import { CircleAlert, RefreshCw } from "lucide-react";

export default function WorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Workspace error:", error);
  }, [error]);

  return (
    <div className="card mx-auto my-12 max-w-md p-8 text-center">
      <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-red-50 text-red-600">
        <CircleAlert className="h-5 w-5" />
      </div>
      <h1 className="mt-4 font-display text-3xl text-ink-900">Could not load this view</h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-500">
        Something went wrong while fetching your workspace data. Try reloading or return to your dashboard.
      </p>
      <div className="mt-6 flex items-center justify-center gap-2.5">
        <button type="button" onClick={reset} className="btn btn-brand">
          <RefreshCw className="h-4 w-4" />
          Retry
        </button>
        <Link href="/" className="btn btn-secondary">
          Home
        </Link>
      </div>
    </div>
  );
}
