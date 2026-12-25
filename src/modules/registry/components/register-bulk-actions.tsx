"use client";

import { useState } from "react";
import { ListChecks } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useSelectedIds } from "@/src/components/app/collection/selection";
import { bulkUpdateAction, type LifecycleState } from "@/src/modules/registry/actions/registry-lifecycle-actions";
import { AREA, CONTROL, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import {
  APPROVAL_STATUSES,
  APPROVAL_STATUS_LABELS,
  IMPLEMENTATION_STATUSES,
  IMPLEMENTATION_STATUS_LABELS,
} from "@/src/modules/registry/lib/registry-rules";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

const IDLE: LifecycleState = { status: "idle", message: "" };

type Kind = "approval" | "implementation" | "department" | "archive" | "unarchive" | "recycle";

/**
 * Bulk actions on the selected register rows. Each record is checked on the
 * server on its own (visibility, rights, legal hold); anything skipped is
 * listed with its reason.
 */
export function RegisterBulkActions({
  departments,
  canDelete,
  canArchive,
  archivedView,
}: {
  departments: { id: string; name: string }[];
  canDelete: boolean;
  canArchive: boolean;
  archivedView: boolean;
}) {
  const { ids, clear } = useSelectedIds();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("approval");
  const [state, action, pending] = useToastAction(bulkUpdateAction, IDLE, (result) => {
    if (result.status === "success" && !result.skipped?.length) {
      setOpen(false);
      clear();
    }
  });
  const needsReason = kind === "recycle" || kind === "department";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        <ListChecks aria-hidden />
        Update selected
      </Button>
      <DialogContent showCloseButton={!pending} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Update {ids.length} reference{ids.length === 1 ? "" : "s"}</DialogTitle>
          <DialogDescription>Reference numbers never change. Each change is recorded in every record&apos;s history.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submitKeepingValues(action)} className="space-y-4">
          {ids.map((id) => (
            <input key={id} type="hidden" name="recordIds" value={id} />
          ))}
          <label className={LABEL}>
            Change
            <select name="action" className={CONTROL} value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
              <option value="approval">Approval status</option>
              <option value="implementation">Implementation status</option>
              <option value="department">Department</option>
              {canArchive ? <option value={archivedView ? "unarchive" : "archive"}>{archivedView ? "Restore" : "Archive"}</option> : null}
              {canDelete ? <option value="recycle">Move to recycle bin</option> : null}
            </select>
          </label>
          {kind === "approval" ? (
            <label className={LABEL}>
              New approval status
              <select name="status" className={CONTROL} defaultValue="SUBMITTED">
                {APPROVAL_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {APPROVAL_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {kind === "implementation" ? (
            <label className={LABEL}>
              New implementation status
              <select name="status" className={CONTROL} defaultValue="IN_PROGRESS">
                {IMPLEMENTATION_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {IMPLEMENTATION_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {kind === "department" ? (
            <label className={LABEL}>
              Department
              <select name="departmentId" className={CONTROL} defaultValue="">
                <option value="">No department</option>
                {departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </select>
              <span className={HINT}>Numbers that already include a department code keep it.</span>
            </label>
          ) : null}
          {needsReason ? (
            <label className={LABEL}>
              Reason
              <Textarea name="reason" className={AREA} rows={2} minLength={5} maxLength={1000} required />
            </label>
          ) : null}
          {kind === "recycle" ? (
            <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">
              Deleted references disappear from the register and search. Their numbers stay retired and can be restored from the recycle bin. Records under legal hold are skipped.
            </p>
          ) : null}
          {state.skipped?.length ? (
            <div role="alert" className="max-h-40 overflow-auto rounded-lg border px-3 py-2 text-xs">
              <p className="mb-1 font-medium">Skipped</p>
              <ul className="space-y-0.5">
                {state.skipped.map((row) => (
                  <li key={row.reference}>
                    <span className="font-mono">{row.reference}</span>: {row.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Close</DialogClose>
            <Button type="submit" variant={kind === "recycle" ? "destructive" : "default"} disabled={pending || ids.length === 0}>
              {pending ? "Updating…" : "Apply"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
