"use client";

import { useActionState } from "react";
import { toast } from "sonner";

/** Form classes shared by Registry and numbering screens. */
export const LABEL = "block text-sm font-medium";
export const HINT = "mt-1 block text-xs font-normal text-muted-foreground";
export const CONTROL = "mt-1.5 h-10 w-full rounded-lg border border-input bg-card px-3 text-sm";
export const AREA = "mt-1.5 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm leading-relaxed";
export const ERROR = "mt-1 block text-xs font-medium text-destructive";

type Result = { status: string; message: string };

/**
 * Wraps a server action and raises the toast from its result (forms here
 * may leave the page or collapse on success, so a useEffect toast could be
 * lost before it fires).
 */
export function useToastAction<S extends Result>(
  action: (state: S, formData: FormData) => Promise<S>,
  initial: S,
  onResult?: (result: S) => void,
) {
  return useActionState<S, FormData>(async (previous, formData) => {
    const result = await action(previous as S, formData);
    if (result.status === "error" || result.status === "invalid") toast.error(result.message);
    else if (result.status === "success" || result.status === "issued") toast.success(result.message);
    onResult?.(result);
    return result as Awaited<S>;
  }, initial as Awaited<S>);
}
