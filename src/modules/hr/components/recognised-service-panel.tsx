"use client";

import { useState } from "react";
import { Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FieldHint, FieldLabel } from "@/src/components/ui/field";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatDisplayDate } from "@/src/lib/format";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { saveRecognisedService, type RecognisedServiceState } from "@/src/modules/hr/actions/manage-recognised-service";
import type { RecognisedServicePanelData } from "@/src/modules/hr/data/get-recognised-service";
import { LEAVE_SERVICE_FROM_LABELS } from "@/src/modules/hr/lib/leave-year";

const idle: RecognisedServiceState = { status: "idle", message: "" };

/** Leave balances → Service: where this person's service starts, and earlier service HR counts. */
export function RecognisedServicePanel({ employeeId, data }: { employeeId: string; data: RecognisedServicePanelData }) {
  const [open, setOpen] = useState(false);
  const [state, onSubmit, pending] = useKeepValuesFormAction(async (previous: RecognisedServiceState, formData: FormData) => {
    const result = await saveRecognisedService(previous, formData);
    if (result.status === "error") toast.error(result.message);
    if (result.status === "success") {
      toast.success(result.message);
      setOpen(false);
    }
    return result;
  }, idle);
  const current = data.rows.find((row) => !row.endedAt);

  return (
    <section className="space-y-4 border-t border-border pt-6" data-testid="recognised-service">
      <div>
        <SectionHeading>Service</SectionHeading>
        <p className="mt-1 text-sm" data-testid="service-counts-from">
          {data.countsFrom
            ? `Service for leave counts from ${formatDisplayDate(data.countsFrom)}${data.months != null ? `: ${data.months} ${data.months === 1 ? "month" : "months"} today` : ""}.`
            : "Service can't be worked out: their record has no hire date."}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {current?.inForce ? "Set by HR for this person." : `Leave year setting: ${LEAVE_SERVICE_FROM_LABELS[data.rule].toLowerCase()}.`} Used by leave rules that look at service. Balances already given stay as they are.
        </p>
      </div>

      {data.rows.length > 0 ? (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card text-sm">
          {data.rows.map((row) => (
            <li key={row.id} className="space-y-1 p-4">
              <p className="font-medium text-heading">
                From {formatDisplayDate(row.serviceFrom)}
                {row.endedAt ? ` (stopped ${formatDisplayDate(row.endedAt)})` : row.inForce ? "" : " (not counted: their hire date has changed since)"}
              </p>
              <p><span className="text-muted-foreground">Reason:</span> {row.reason}</p>
              <p><span className="text-muted-foreground">Authority:</span> {row.authority}</p>
              <p className="text-xs text-muted-foreground">Recorded {formatDisplayDate(row.recordedAt)}{row.recordedBy ? ` by ${row.recordedBy}` : ""}</p>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen((on) => !on)}>
          {open ? "Close" : current ? "Change earlier service" : "Count earlier service"}
        </Button>
        {current ? (
          <form onSubmit={onSubmit}>
            <input type="hidden" name="employeeId" value={employeeId} />
            <input type="hidden" name="intent" value="stop" />
            <Button type="submit" size="sm" variant="outline" disabled={pending}>Stop counting it</Button>
          </form>
        ) : null}
      </div>
      {open ? (
        <form onSubmit={onSubmit} className="grid gap-4">
          <input type="hidden" name="employeeId" value={employeeId} />
          <div>
            <FieldLabel htmlFor="service-from">Service counts from</FieldLabel>
            <Input id="service-from" name="serviceFrom" type="date" max={data.hireDate ?? undefined} defaultValue={current?.serviceFrom ?? ""} className="mt-2 max-w-48" required />
            {state.fieldErrors?.serviceFrom ? <FieldError>{state.fieldErrors.serviceFrom}</FieldError> : <FieldHint>Before their hire date{data.hireDate ? `, ${formatDisplayDate(data.hireDate)}` : ""}. The hire date itself does not change.</FieldHint>}
          </div>
          <div>
            <FieldLabel htmlFor="service-reason">Reason</FieldLabel>
            <Textarea id="service-reason" name="reason" rows={2} className="mt-2 max-w-xl" required />
            {state.fieldErrors?.reason ? <FieldError>{state.fieldErrors.reason}</FieldError> : null}
          </div>
          <div>
            <FieldLabel htmlFor="service-authority">Authority</FieldLabel>
            <Input id="service-authority" name="authority" className="mt-2 max-w-xl" placeholder="For example: Board minute 12/2026, or a letter" required />
            {state.fieldErrors?.authority ? <FieldError>{state.fieldErrors.authority}</FieldError> : <FieldHint>Who or what allowed it.</FieldHint>}
          </div>
          <div>
            <Button type="submit" size="sm" disabled={pending}><Save />{pending ? "Saving…" : "Save"}</Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
