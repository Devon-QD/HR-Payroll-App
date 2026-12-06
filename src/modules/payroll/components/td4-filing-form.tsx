"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { saveTd4Filing } from "@/src/modules/payroll/actions/manage-td4-certificates";
import type { Td4ActionState } from "@/src/modules/payroll/actions/save-td4-settings";
import type { Td4CertificateOverview } from "@/src/modules/payroll/data/get-td4-certificates";
import { TD4_FILING_STATUSES, TD4_FILING_STATUS_LABEL } from "@/src/modules/payroll/lib/td4-certificates";

const idle: Td4ActionState = { status: "idle", message: "" };

/** The employer's TD4 return: when it went to e-Tax and what the IRD said. Recorded by hand. */
export function Td4FilingForm({ year, filing, canChange }: { year: number; filing: Td4CertificateOverview["filing"]; canChange: boolean }) {
  const router = useRouter();
  const [state, onSubmit, pending] = useKeepValuesFormAction(saveTd4Filing, idle);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    } else if (state.status === "error") toast.error(state.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new result arrives
  }, [state]);
  const disabled = !canChange || pending;
  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="td4-filing-form">
      <input type="hidden" name="year" value={year} />
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">Status</span>
        <select name="status" defaultValue={filing.status} disabled={disabled} className="h-9 rounded-lg border border-border bg-card px-2 text-sm" data-testid="td4-filing-status">
          {TD4_FILING_STATUSES.map((status) => (
            <option key={status} value={status}>
              {TD4_FILING_STATUS_LABEL[status]}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">Uploaded to e-Tax on</span>
        <Input type="date" name="submittedOn" defaultValue={filing.submittedOn ?? ""} disabled={disabled} data-testid="td4-filing-date" />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">IRD acknowledgement reference</span>
        <Input name="acknowledgementReference" defaultValue={filing.acknowledgementReference ?? ""} disabled={disabled} autoComplete="off" data-testid="td4-filing-reference" />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">Notes</span>
        <Input name="notes" defaultValue={filing.notes ?? ""} disabled={disabled} autoComplete="off" />
      </label>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="amendedReturnNeeded" defaultChecked={filing.amendedReturnNeeded} disabled={disabled} className="size-4" />
        An amended return still needs to be filed (ticked automatically when an amended certificate is issued after filing)
      </label>
      {canChange ? (
        <div className="sm:col-span-2 lg:col-span-4">
          <Button type="submit" size="sm" variant="outline" disabled={disabled} data-testid="td4-filing-save">
            {pending ? "Saving…" : "Save return record"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
