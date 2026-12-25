"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CreateModal } from "@/src/components/create-modal";
import { UI_TYPOGRAPHY } from "@/src/config/ui-typography";
import {
  createAllowanceCategory,
  type AllowanceCategoryFormState,
} from "@/src/modules/admin/actions/manage-allowance-category";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: AllowanceCategoryFormState = {
  status: "idle",
  message: "",
};

/**
 * Short create for allowance categories — full edit stays on the form page.
 */
export function CreateAllowanceCategoryButton() {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useKeepValuesFormAction(
    createAllowanceCategory,
    initialState, { resetOnSuccess: true },
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
    if (state.status === "conflict") {
      toast.warning(state.message);
    }
  }, [state]);

  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        <Plus />
        New category
      </Button>
      <CreateModal
        open={open}
        onOpenChange={setOpen}
        title="New allowance category"
        description="Defaults used during employment contract entry."
        hideFooter
        className="sm:max-w-lg"
      >
        <form onSubmit={formAction} className="grid gap-3">
          <div className="space-y-1.5">
            <label htmlFor="create-allowance-name" className={UI_TYPOGRAPHY.fieldLabel}>
              Category name
            </label>
            <Input id="create-allowance-name" name="name" required />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="create-allowance-code" className={UI_TYPOGRAPHY.fieldLabel}>
              Code
            </label>
            <Input
              id="create-allowance-code"
              name="code"
              maxLength={20}
              className="font-mono uppercase"
            />
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="create-allowance-description"
              className={UI_TYPOGRAPHY.fieldLabel}
            >
              Description
            </label>
            <Textarea id="create-allowance-description" name="description" rows={3} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="isTaxableDefault" className="size-4" />
            Taxable by default
          </label>
          <input type="hidden" name="includedInGratuityDefault" value="off" />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="isActive"
              defaultChecked
              className="size-4"
            />
            Category is active
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Creating…" : "Create"}
            </Button>
          </div>
        </form>
      </CreateModal>
    </>
  );
}
