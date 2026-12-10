"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { updateLeaveCover } from "@/src/modules/hr/actions/update-leave-cover";
import type { LeaveCoverOption } from "@/src/modules/hr/data/leave-cover";

/**
 * "Covering" on a leave request: the name, plus Change for people allowed to
 * set it. The editor closes on save, so the toast comes from the action's
 * result rather than an effect.
 */
export function LeaveCoverField({
  leaveRequestId,
  coverEmployeeId,
  coverName,
  options,
}: {
  leaveRequestId: string;
  coverEmployeeId: string | null;
  coverName: string | null;
  /** Omitted when the viewer may not change it. */
  options?: LeaveCoverOption[] | null;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(coverEmployeeId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const canEdit = Boolean(options);
  const same = options?.filter((o) => o.sameDepartment) ?? [];
  const other = options?.filter((o) => !o.sameDepartment) ?? [];

  if (!editing) {
    return (
      <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="leave-cover">
        <span>{coverName ?? "No one named"}</span>
        {canEdit ? (
          <button
            type="button"
            onClick={() => {
              setValue(coverEmployeeId ?? "");
              setError(null);
              setEditing(true);
            }}
            className="text-sm font-medium text-primary underline-offset-2 hover:underline"
          >
            {coverName ? "Change" : "Name someone"}
          </button>
        ) : null}
      </span>
    );
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      action={(formData) =>
        startTransition(async () => {
          const result = await updateLeaveCover({ status: "idle", message: "" }, formData);
          if (result.status === "error") {
            setError(result.message);
            toast.error(result.message);
            return;
          }
          toast.success(result.message);
          setEditing(false);
          router.refresh();
        })
      }
    >
      <input type="hidden" name="leaveRequestId" value={leaveRequestId} />
      <label htmlFor="leaveCoverSelect" className="sr-only">
        Who covers
      </label>
      <select
        id="leaveCoverSelect"
        name="coverEmployeeId"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        className="h-9 min-w-0 flex-1 rounded-[var(--radius-control)] border border-input bg-card px-3 text-sm sm:max-w-xs"
      >
        <option value="">No one named</option>
        {same.length > 0 ? (
          <optgroup label="Same department">
            {same.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </optgroup>
        ) : null}
        {other.length > 0 ? (
          <optgroup label="Other departments">
            {other.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
                {o.departmentName ? ` · ${o.departmentName}` : ""}
              </option>
            ))}
          </optgroup>
        ) : null}
      </select>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
      <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setEditing(false)}>
        Cancel
      </Button>
      {error ? <p className="basis-full text-sm text-destructive">{error}</p> : null}
    </form>
  );
}
