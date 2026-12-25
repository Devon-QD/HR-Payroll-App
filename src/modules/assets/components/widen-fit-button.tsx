"use client";


import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { widenItemFit } from "@/src/modules/inventory/actions/manage-items";
import type { InventoryFormState } from "@/src/modules/inventory/lib/form-types";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: InventoryFormState = { status: "idle", message: "" };

/** Toast from the result itself: the prompt is gone once it succeeds. */
async function widenWithToast(prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const result = await widenItemFit(prev, formData);
  if (result.status === "success") toast.success(result.message);
  else if (result.status === "error") toast.error(result.message);
  return result;
}

export function WidenFitButton({ ruleId, label }: { ruleId: string; label: string }) {
  const [, action, pending] = useKeepValuesFormAction(widenWithToast, idle, { resetOnSuccess: true });
  return (
    <form onSubmit={action}>
      <input type="hidden" name="id" value={ruleId} />
      <Button type="submit" size="sm" variant="outline" disabled={pending} data-testid="widen-fit">
        {pending ? "Working…" : label}
      </Button>
    </form>
  );
}
