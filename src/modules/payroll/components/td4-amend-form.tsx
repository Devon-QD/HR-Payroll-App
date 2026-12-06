"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { amendTd4Certificate } from "@/src/modules/payroll/actions/manage-td4-certificates";
import type { Td4ActionState } from "@/src/modules/payroll/actions/save-td4-settings";
import type { Td4FieldDifference } from "@/src/modules/payroll/lib/td4-certificates";

const idle: Td4ActionState = { status: "idle", message: "" };

/** Draft a corrected version of an approved or issued certificate, with the reason and what changes. */
export function Td4AmendForm({ employeeId, year, differences }: { employeeId: string; year: number; differences: Td4FieldDifference[] }) {
  const router = useRouter();
  const [state, onSubmit, pending] = useKeepValuesFormAction(amendTd4Certificate, idle);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    } else if (state.status === "error") toast.error(state.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new result arrives
  }, [state]);
  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-lg border border-warning/40 bg-warning-bg/40 p-4" data-testid="td4-amend-form">
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="year" value={year} />
      <div>
        <p className="text-sm font-medium text-heading">Amend this certificate</p>
        <p className="text-xs text-muted-foreground">
          The TD4 now differs from the certificate. An amendment is a new version: the original is kept and marked superseded once the new one is issued.
        </p>
      </div>
      {differences.length > 0 ? (
        <table className="w-full max-w-xl text-xs" data-testid="td4-amend-differences">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1 pr-3 font-medium">Field</th>
              <th className="py-1 pr-3 text-right font-medium">On the certificate</th>
              <th className="py-1 text-right font-medium">Now</th>
            </tr>
          </thead>
          <tbody>
            {differences.map((row) => (
              <tr key={row.label}>
                <td className="py-1 pr-3">{row.label}</td>
                <td className="py-1 pr-3 text-right tabular-nums">{row.before}</td>
                <td className="py-1 text-right font-medium tabular-nums">{row.after}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">Reason for the correction</span>
        <Textarea name="reason" required minLength={10} maxLength={500} rows={2} placeholder="e.g. November payslip corrected for overtime" data-testid="td4-amend-reason" />
      </label>
      <Button type="submit" size="sm" disabled={pending} data-testid="td4-amend-submit">
        {pending ? "Drafting…" : "Draft amendment"}
      </Button>
    </form>
  );
}
