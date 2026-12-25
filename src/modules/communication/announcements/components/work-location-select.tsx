"use client";

import { useEffect } from "react";
import { toast } from "sonner";

import {
  type AnnouncementFormState,
  setEmployeeWorkLocation,
} from "@/src/modules/communication/announcements/actions/manage-announcements";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: AnnouncementFormState = { status: "idle", message: "" };

/** Set or change an employee's work location (saves on change; audited). */
export function WorkLocationSelect({
  employeeId,
  employeeName,
  locationId,
  locations,
}: {
  employeeId: string;
  employeeName: string;
  locationId: string | null;
  locations: { id: string; name: string }[];
}) {
  const [state, action, pending] = useKeepValuesFormAction(setEmployeeWorkLocation, idle, { resetOnSuccess: true });
  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success") toast.success(state.message);
  }, [state]);

  return (
    <form onSubmit={action}>
      <input type="hidden" name="employeeId" value={employeeId} />
      <select
        name="locationId"
        defaultValue={locationId ?? ""}
        disabled={pending}
        aria-label={`Work location for ${employeeName}`}
        className="h-8 w-full max-w-56 rounded-md border border-input bg-card px-2 text-sm text-foreground"
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
      >
        {locationId ? null : <option value="">Not set</option>}
        {locations.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
    </form>
  );
}
