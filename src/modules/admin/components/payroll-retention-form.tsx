"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToastAction } from "@/src/lib/use-toast-action";
import { setPayrollRetention, type PayrollRetentionState } from "@/src/modules/admin/actions/payroll-retention";
import { MAX_RETENTION_YEARS, SUGGESTED_RETENTION_YEARS } from "@/src/modules/payroll/lib/payroll-retention";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

const idle: PayrollRetentionState = { status: "idle", message: "" };

export function PayrollRetentionForm({ years, canChange }: { years: number | null; canChange: boolean }) {
  const router = useRouter();
  const saved = years == null ? "" : String(years);
  const [value, setValue] = useState(saved);
  const [run, pending] = useToastAction(setPayrollRetention, idle, () => router.refresh());
  return (
    <form onSubmit={submitKeepingValues(run)} className="space-y-3" data-testid="payroll-retention-form">
      <label className="block space-y-1.5" htmlFor="retention-years">
        <span className="block text-sm font-semibold text-heading">Keep posted payroll for (years)</span>
        <Input
          id="retention-years"
          name="years"
          type="number"
          min={1}
          max={MAX_RETENTION_YEARS}
          step={1}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="No limit"
          disabled={!canChange || pending}
          className="w-40"
          data-testid="payroll-retention-years"
        />
        <span className="block text-sm text-muted-foreground">
          Counted from the end of the month a pay run pays. Blank: no limit, so posted pay runs follow the switch above
          (as before). Payroll records are generally kept {SUGGESTED_RETENTION_YEARS} years; check with your accountant.
        </span>
      </label>
      {canChange ? (
        <Button type="submit" disabled={pending || value.trim() === saved}>
          {pending ? "Saving…" : "Save"}
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">Only administrators can change this.</p>
      )}
    </form>
  );
}
