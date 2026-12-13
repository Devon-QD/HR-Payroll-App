"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { toast } from "sonner";

type Outcome = { ok: boolean; message: string };

/** Run a governance action, show its own message, then reload the page data. */
export function useChange() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(<T extends Outcome>(work: () => Promise<T>, done?: (result: T) => void) => {
    setError(null);
    start(async () => {
      try {
        const result = await work();
        if (!result.ok) { setError(result.message); return; }
        toast.success(result.message);
        done?.(result);
        router.refresh();
      } catch {
        setError("It could not be saved. Check your connection and try again.");
      }
    });
  }, [router]);
  return { run, pending, error, clear: useCallback(() => setError(null), []) };
}
