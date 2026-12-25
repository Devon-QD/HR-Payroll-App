"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { RowDeleteMenu } from "@/src/components/app/collection/delete-menu-item";
import { CreateModal } from "@/src/components/create-modal";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { UI_TYPOGRAPHY } from "@/src/config/ui-typography";
import {
  createOrganizationHoliday,
  deactivateOrganizationHoliday,
  updateOrganizationHoliday,
  type OrganizationHolidayFormState,
} from "@/src/modules/hr/actions/manage-organization-holiday";
import type { OrganizationHolidayRecord } from "@/src/modules/hr/data/get-organization-holidays";
import { previewRecordRemoval, removeRecord } from "@/src/modules/admin/actions/remove-record";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const createInitial: OrganizationHolidayFormState = {
  status: "idle",
  message: "",
};

export function OrganizationHolidaysWorkspace({
  holidays,
}: {
  holidays: OrganizationHolidayRecord[];
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<OrganizationHolidayRecord | null>(null);
  const [createState, createAction, createPending] = useKeepValuesFormAction(
    createOrganizationHoliday,
    createInitial, { resetOnSuccess: true },
  );
  const [updateState, updateAction, updatePending] = useKeepValuesFormAction(
    updateOrganizationHoliday,
    createInitial, { resetOnSuccess: true },
  );

  useEffect(() => {
    if (updateState.status === "error") toast.error(updateState.message);
    if (updateState.status === "success") {
      toast.success(updateState.message);
      setEditing(null);
    }
  }, [updateState]);
  const [deactivateState, deactivateAction, deactivatePending] = useActionState(
    deactivateOrganizationHoliday,
    createInitial,
  );

  useEffect(() => {
    if (createState.status === "error") {
      toast.error(createState.message);
    }
    if (createState.status === "success") {
      toast.success(createState.message);
      setCreateOpen(false);
    }
  }, [createState]);

  useEffect(() => {
    if (deactivateState.status === "error") {
      toast.error(deactivateState.message);
    }
    if (deactivateState.status === "success") {
      toast.success(deactivateState.message);
    }
  }, [deactivateState]);

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button type="button" onClick={() => setCreateOpen(true)}>
          <Plus className="size-4" aria-hidden />
          Add holiday
        </Button>
      </div>

      <CreateModal
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        title="Edit holiday"
        description="Public holidays reduce working-day counts for leave."
        hideFooter
      >
        {editing ? (
          <form onSubmit={updateAction} className="grid gap-3" key={editing.id}>
            <input type="hidden" name="id" value={editing.id} />
            <div className="space-y-1.5">
              <label className={UI_TYPOGRAPHY.fieldLabel} htmlFor="edit-name">
                Holiday name
              </label>
              <Input id="edit-name" name="name" defaultValue={editing.name} required />
            </div>
            <div className="space-y-1.5">
              <label className={UI_TYPOGRAPHY.fieldLabel} htmlFor="edit-holidayDate">
                Date
              </label>
              <Input id="edit-holidayDate" name="holidayDate" type="date" defaultValue={editing.holidayDate} required />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="isRecurring" defaultChecked={editing.isRecurring} className="size-4 rounded border-border" />
              Recurring yearly
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={updatePending}>
                {updatePending ? "Saving…" : "Save holiday"}
              </Button>
            </div>
          </form>
        ) : null}
      </CreateModal>

      <CreateModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Add holiday"
        description="Public holidays reduce working-day counts for leave."
        hideFooter
      >
        <form onSubmit={createAction} className="grid gap-3">
          <div className="space-y-1.5">
            <label className={UI_TYPOGRAPHY.fieldLabel} htmlFor="name">
              Holiday name
            </label>
            <Input id="name" name="name" required />
          </div>
          <div className="space-y-1.5">
            <label className={UI_TYPOGRAPHY.fieldLabel} htmlFor="holidayDate">
              Date
            </label>
            <Input id="holidayDate" name="holidayDate" type="date" required />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="isRecurring"
              className="size-4 rounded border-border"
            />
            Recurring yearly
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={createPending}>
              {createPending ? "Adding…" : "Add holiday"}
            </Button>
          </div>
        </form>
      </CreateModal>

      <section>
        {holidays.length === 0 ? (
          <HubEmptyState message="No organization holidays configured. Weekends are still excluded from leave day counts." />
        ) : (
          <div className="divide-y divide-border/70">
            {holidays.map((holiday) => (
              <div
                key={holiday.id}
                className="flex flex-wrap items-center justify-between gap-3 py-4"
              >
                <div>
                  <p className="font-medium">{holiday.name}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {holiday.holidayDate}
                    {holiday.isRecurring ? " · recurring yearly" : ""}
                  </p>
                </div>
                {/* One ⋯ menu per row: Edit first, Delete last (v0.215.0). */}
                <RowDeleteMenu
                  label={`More for ${holiday.name}`}
                  testId="remove-organizationHoliday"
                  hasOtherItems
                  name={holiday.name}
                  loadPreview={() => previewRecordRemoval("organizationHoliday", holiday.id)}
                  onConfirm={() => removeRecord("organizationHoliday", holiday.id)}
                >
                  <DropdownMenuItem onClick={() => setEditing(holiday)}>Edit</DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={deactivatePending}
                    onClick={() => {
                      const form = new FormData();
                      form.set("id", holiday.id);
                      startTransition(() => deactivateAction(form));
                    }}
                  >
                    Deactivate
                  </DropdownMenuItem>
                </RowDeleteMenu>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
