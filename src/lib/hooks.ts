"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** Temporarily highlights a freshly updated row id, cleaning up its timer on unmount. */
export function useFlashId(durationMs = 1500): [string | null, (id: string) => void] {
  const [flashId, setFlashId] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const trigger = useCallback(
    (id: string) => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      setFlashId(id);
      timerRef.current = window.setTimeout(() => {
        setFlashId((current) => (current === id ? null : current));
        timerRef.current = null;
      }, durationMs);
    },
    [durationMs]
  );

  return [flashId, trigger];
}

/** Updates or removes a single query parameter in the browser URL without a navigation. */
export function replaceQueryParam(key: string, value: string | null) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (value === null || value === "") url.searchParams.delete(key);
  else url.searchParams.set(key, value);
  window.history.replaceState(null, "", url.toString());
}
