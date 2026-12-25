"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { IDLE, type InventoryFormState } from "@/src/modules/inventory/lib/form-types";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

/**
 * An `onSubmit` handler that keeps what was typed when a save is refused.
 * Runs an Inventory action and toasts its own result (the form may vanish
 * on success), then follows `redirectTo` when the action names one.
 */
export function useInventoryAction(
  action: (state: InventoryFormState, formData: FormData) => Promise<InventoryFormState>,
  onSuccess?: () => void,
  /** Clear the form after a save. Pass false when it edits something saved already. */
  resetOnSuccess = true,
) {
  const router = useRouter();
  return useKeepValuesFormAction(async (previous: InventoryFormState, formData: FormData) => {
    const result = await action(previous, formData);
    if (result.status === "error") toast.error(result.message);
    if (result.status === "success") {
      if (result.message) toast.success(result.message);
      onSuccess?.();
      if (result.redirectTo) router.push(result.redirectTo);
    }
    return result;
  }, IDLE, { resetOnSuccess });
}

export function fieldError(state: InventoryFormState, name: string): string | undefined {
  return state.fieldErrors?.[name];
}
