"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { saveTd4PayItems, type Td4ActionState } from "@/src/modules/payroll/actions/save-td4-settings";
import type { Td4PayItem } from "@/src/modules/payroll/data/get-td4-pay-items";
import { TD4_EARNING_FIELDS, TD4_EARNING_FIELD_INFO } from "@/src/modules/payroll/lib/td4-mapping";

const idle: Td4ActionState = { status: "idle", message: "" };

/** Payroll → Settings → TD4 pay items: the TD4 field for every pay item. */
export function Td4PayItemsForm({ items, canChange }: { items: Td4PayItem[]; canChange: boolean }) {
  const router = useRouter();
  const [state, onSubmit, pending] = useKeepValuesFormAction(saveTd4PayItems, idle);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    } else if (state.status === "error") toast.error(state.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new result arrives
  }, [state]);
  const disabled = !canChange || pending;
  const unconfirmed = items.filter((item) => !item.confirmed).length;

  return (
    <form onSubmit={onSubmit} className="space-y-5" data-testid="td4-pay-items-form">
      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-heading">Pay items</h2>
          <p className="text-xs text-muted-foreground">
            Choose where each pay item goes on the TD4. Gross earnings is the total of every field except &ldquo;Not on the TD4&rdquo;. Items marked
            &ldquo;Not confirmed&rdquo; use a default that matches how the TD4 has worked so far; saving confirms them all. Check the choices with your accountant.
          </p>
          {unconfirmed > 0 ? (
            <p className="text-xs font-medium text-warning-ink" data-testid="td4-pay-items-unconfirmed">
              {unconfirmed} not confirmed yet.
            </p>
          ) : null}
        </div>
        <div className="overflow-x-auto">
          <table className="phone-cards w-full min-w-[36rem] text-sm">
            <thead>
              <tr className="border-b border-border/70 text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Pay item</th>
                <th className="py-2 font-medium">TD4 field</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.name} className="border-b border-border/50 align-top" data-testid="td4-pay-item">
                  <td className="py-2 pr-3">
                    <p className="font-medium text-heading">{item.name}</p>
                    {item.locked ? (
                      <p className="text-xs text-muted-foreground">Always {TD4_EARNING_FIELD_INFO[item.field].label.toLowerCase()}.</p>
                    ) : !item.confirmed ? (
                      <Badge variant="warning" className="mt-1">Not confirmed</Badge>
                    ) : null}
                  </td>
                  <td data-label="TD4 field" className="py-2">
                    {item.locked ? (
                      <span className="text-sm text-muted-foreground">{TD4_EARNING_FIELD_INFO[item.field].label}</span>
                    ) : (
                      <select
                        name={`item:${item.name}`}
                        defaultValue={item.field}
                        disabled={disabled}
                        aria-label={`TD4 field for ${item.name}`}
                        className="h-9 w-full max-w-72 rounded-lg border border-border bg-card px-2 text-sm"
                      >
                        {TD4_EARNING_FIELDS.map((field) => (
                          <option key={field} value={field}>
                            {TD4_EARNING_FIELD_INFO[field].label}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
          {TD4_EARNING_FIELDS.map((field) => (
            <li key={field}>
              <strong>{TD4_EARNING_FIELD_INFO[field].label}:</strong> {TD4_EARNING_FIELD_INFO[field].hint}
            </li>
          ))}
        </ul>
      </section>
      {canChange ? (
        <Button type="submit" disabled={disabled} data-testid="td4-pay-items-save">
          {pending ? "Saving…" : "Save TD4 pay items"}
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">Only payroll setup can change these.</p>
      )}
    </form>
  );
}
