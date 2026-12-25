"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldLabel } from "@/src/components/ui/field";
import {
  closeConcurrentAppointment,
  type ConcurrentAppointmentFormState,
} from "@/src/modules/employment-config/actions/concurrent-appointment";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: ConcurrentAppointmentFormState = { status: "idle", message: "" };

/**
 * End or cancel an active acting appointment. The panel leaves the page on
 * success, so the toast comes from the action result.
 */
export function ConcurrentAppointmentClose({
  employeeId,
  recordId,
  defaultEndDate,
  minDate,
}: {
  employeeId: string;
  recordId: string;
  defaultEndDate: string;
  minDate: string | null;
}) {
  const [outcome, setOutcome] = useState<"ENDED" | "CANCELLED">("ENDED");
  const [state, formAction, pending] = useKeepValuesFormAction(
    async (previous: ConcurrentAppointmentFormState, formData: FormData) => {
      const result = await closeConcurrentAppointment(previous, formData);
      if (result.status === "error") toast.error(result.message);
      if (result.status === "success") toast.success(result.message);
      return result;
    },
    initialState, { resetOnSuccess: true },
  );
  return (
    <form onSubmit={formAction} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="recordId" value={recordId} />
      <div>
        <FieldLabel htmlFor="closeEndDate">Last day acting</FieldLabel>
        <Input
          id="closeEndDate"
          name="endDate"
          type="date"
          defaultValue={defaultEndDate}
          min={minDate ?? undefined}
          className="mt-2 w-44"
        />
      </div>
      <Button type="submit" name="outcome" value="ENDED" variant="outline" disabled={pending} onClick={() => setOutcome("ENDED")}>
        {pending && outcome === "ENDED" ? "Ending…" : "End appointment"}
      </Button>
      <Button type="submit" name="outcome" value="CANCELLED" variant="ghost" disabled={pending} onClick={() => setOutcome("CANCELLED")}>
        {pending && outcome === "CANCELLED" ? "Cancelling…" : "Cancel (recorded in error)"}
      </Button>
      {state.status === "error" ? <p className="w-full text-sm text-destructive" role="alert">{state.message}</p> : null}
    </form>
  );
}
