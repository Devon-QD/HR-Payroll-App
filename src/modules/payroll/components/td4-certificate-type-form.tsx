"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { setTd4CertificateType } from "@/src/modules/payroll/actions/manage-td4-certificates";
import type { Td4ActionState } from "@/src/modules/payroll/actions/save-td4-settings";
import { TD4_TYPES, type Td4Type } from "@/src/modules/payroll/lib/td4";

const idle: Td4ActionState = { status: "idle", message: "" };

/** Income, Pension or Severance for one person's TD4 this year. */
export function Td4CertificateTypeForm({ employeeId, year, current, disabled }: { employeeId: string; year: number; current: Td4Type; disabled: boolean }) {
  const router = useRouter();
  const [state, onSubmit, pending] = useKeepValuesFormAction(setTd4CertificateType, idle);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    } else if (state.status === "error") toast.error(state.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new result arrives
  }, [state]);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2" data-testid="td4-type-form">
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="year" value={year} />
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">Certificate type</span>
        <select name="certificateType" defaultValue={current} disabled={disabled || pending} className="h-9 rounded-lg border border-border bg-card px-2 text-sm">
          {TD4_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" size="sm" variant="outline" disabled={disabled || pending}>
        {pending ? "Saving…" : "Save type"}
      </Button>
    </form>
  );
}
