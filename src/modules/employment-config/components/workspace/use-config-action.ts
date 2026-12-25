"use client";

import { toast } from "sonner";

import type { ConfigActionState } from "@/src/modules/employment-config/actions/employment-config";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: ConfigActionState = { status: "idle", message: "" };

/**
 * Wraps a configuration action and raises the toast from its result (forms
 * here may leave the page on success, so a useEffect toast would be lost).
 */
export function useConfigAction(
  action: (state: ConfigActionState, formData: FormData) => Promise<ConfigActionState>,
  onResult?: (result: ConfigActionState) => void,
  /** Clear the form after a save. Pass false when it edits something saved already. */
  resetOnSuccess = true,
) {
  return useKeepValuesFormAction(async (previous: ConfigActionState, formData: FormData) => {
    const result = await action(previous, formData);
    if (result.status === "error") toast.error(result.message);
    if (result.status === "success") toast.success(result.message);
    onResult?.(result);
    return result;
  }, initialState, { resetOnSuccess });
}

export const SELECT_CLASS = "flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm";
export const SMALL_SELECT_CLASS = "h-8 rounded-md border border-input bg-card px-2 text-xs";
