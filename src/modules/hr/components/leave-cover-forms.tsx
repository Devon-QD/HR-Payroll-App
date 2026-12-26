"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { saveDepartmentMinimums, saveLeaveAwayLimit, type LeaveCoverState } from "@/src/modules/hr/actions/save-leave-cover";

const idle: LeaveCoverState = { status: "idle", message: "" };

function useResult(state: LeaveCoverState) {
  const router = useRouter();
  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }
  }, [state, router]);
}

export function LeaveAwayLimitForm({ maxAway, enforce, canEdit }: { maxAway: number | null; enforce: boolean; canEdit: boolean }) {
  const [state, action, pending] = useKeepValuesFormAction(saveLeaveAwayLimit, idle);
  useResult(state);
  return (
    <form onSubmit={action} data-testid="leave-away-limit">
      <fieldset disabled={!canEdit || pending} className="space-y-4">
        <div>
          <label htmlFor="maxAway" className="block text-sm font-medium">
            Most people away at once in a department
          </label>
          <Input id="maxAway" name="maxAway" type="number" min={1} max={9999} defaultValue={maxAway ?? ""} className="mt-1.5 w-28" />
          <p className="mt-1 text-xs text-muted-foreground">Blank means no limit.</p>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="enforce" defaultChecked={enforce} className="mt-0.5 size-4" />
          <span>
            <span className="font-medium">Refuse approval when a limit is broken</span>
            <span className="block text-xs text-muted-foreground">When off, the officer is only warned. Covers both limits on this page.</span>
          </span>
        </label>
        {canEdit ? (
          <Button type="submit">
            <Save />
            {pending ? "Saving…" : "Save limits"}
          </Button>
        ) : null}
      </fieldset>
    </form>
  );
}

export type DepartmentCoverRow = { id: string; name: string; headcount: number; minimum: number | null };

export function DepartmentMinimumsForm({ departments, canEdit }: { departments: DepartmentCoverRow[]; canEdit: boolean }) {
  const [state, action, pending] = useKeepValuesFormAction(saveDepartmentMinimums, idle);
  useResult(state);
  return (
    <form onSubmit={action} className="space-y-4" data-testid="department-minimums">
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="phone-cards w-full text-sm">
          <caption className="sr-only">People needed at work in each department</caption>
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-2 font-medium">Department</th>
              <th scope="col" className="px-4 py-2 text-right font-medium">Staff</th>
              <th scope="col" className="px-4 py-2 font-medium">Needed at work</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {departments.map((d) => (
              <tr key={d.id}>
                <th scope="row" className="px-4 py-2.5 text-left font-medium text-heading">{d.name}</th>
                <td data-label="Staff" className="px-4 py-2.5 text-right tabular-nums">{d.headcount}</td>
                <td data-label="Needed at work" className="px-4 py-2.5">
                  {canEdit ? (
                    <>
                      <input type="hidden" name={`was:${d.id}`} value={d.minimum ?? ""} />
                      <Input
                        name={`minimum:${d.id}`}
                        type="number"
                        min={0}
                        max={9999}
                        defaultValue={d.minimum ?? ""}
                        placeholder="None"
                        aria-label={`People needed at work in ${d.name}`}
                        className="h-9 w-24"
                      />
                    </>
                  ) : (
                    (d.minimum ?? "Not set")
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit ? (
        <Button type="submit" disabled={pending}>
          <Save />
          {pending ? "Saving…" : "Save departments"}
        </Button>
      ) : null}
    </form>
  );
}
