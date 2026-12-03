"use client";

import { useTransition } from "react";
import { toast } from "sonner";

type Result = { status: string; message: string };

/**
 * A form action that reports its result as a toast from the action itself,
 * so the message still shows when the form disappears on success (the row
 * it sat in was approved, withdrawn or discarded).
 */
export function useToastAction<S extends Result>(
  action: (previous: S, formData: FormData) => Promise<S>,
  idle: S,
  onSuccess?: (result: S) => void,
): [(formData: FormData) => void, boolean] {
  const [pending, startTransition] = useTransition();
  const run = (formData: FormData) => {
    startTransition(async () => {
      const result = await action(idle, formData);
      if (result.status === "success") {
        toast.success(result.message);
        onSuccess?.(result);
      } else if (result.status === "error") {
        toast.error(result.message);
      }
    });
  };
  return [run, pending];
}
