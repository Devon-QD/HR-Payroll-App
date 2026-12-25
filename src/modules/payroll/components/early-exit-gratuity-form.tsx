"use client";

import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { formatMoney } from "@/src/lib/format";
import { recalculateGratuitySettlement } from "@/src/modules/payroll/actions/manage-gratuity-settlement";
import {
  EARLY_EXIT_GRATUITY,
  EARLY_EXIT_LABELS,
  type EarlyExitGratuity,
} from "@/src/modules/payroll/lib/gratuity-early-exit";
import { useToastAction } from "@/src/modules/registry/components/ui";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

/**
 * The choice when a contract ends early: gratuity for the time worked, or
 * none. Nothing is picked until someone picks it; saving works out the amount.
 */
export function EarlyExitGratuityForm({
  contractId,
  choice,
  timeWorked,
  compact = false,
}: {
  contractId: string;
  choice: EarlyExitGratuity | null;
  timeWorked?: { gross: string; net: string; reason: string | null } | null;
  compact?: boolean;
}) {
  const group = useId();
  const [picked, setPicked] = useState(choice);
  const [, dispatch, pending] = useToastAction(recalculateGratuitySettlement, { status: "idle", message: "" });

  const detail: Record<EarlyExitGratuity, string> = {
    TIME_WORKED: timeWorked
      ? (timeWorked.reason ?? `${formatMoney(timeWorked.gross)} before tax, ${formatMoney(timeWorked.net)} after`)
      : "Worked out to the last working day",
    NONE: "Nothing is paid",
  };

  return (
    <form onSubmit={submitKeepingValues(dispatch)} data-testid="early-exit-gratuity">
      <input type="hidden" name="contractId" value={contractId} />
      <fieldset disabled={pending} className={compact ? "space-y-1.5" : "space-y-3"}>
        <legend className={compact ? "sr-only" : "text-sm font-medium"}>What gratuity should this person get?</legend>
        <div className={compact ? "space-y-1" : "grid gap-3 sm:grid-cols-2"}>
          {EARLY_EXIT_GRATUITY.map((value) => (
            <label
              key={value}
              className={
                compact
                  ? "flex cursor-pointer items-center gap-2 whitespace-nowrap text-xs"
                  : "flex cursor-pointer items-start gap-3 rounded-lg border border-input bg-card p-4 has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
              }
            >
              <input
                type="radio"
                name="earlyExit"
                value={value}
                aria-describedby={compact ? undefined : `${group}-${value}`}
                checked={picked === value}
                onChange={() => setPicked(value)}
                className={compact ? undefined : "mt-1"}
                required
              />
              <span>
                <span className={compact ? undefined : "block text-sm font-medium"}>{EARLY_EXIT_LABELS[value]}</span>
                {compact ? null : (
                  <span id={`${group}-${value}`} className="mt-0.5 block text-sm text-muted-foreground">
                    {detail[value]}
                  </span>
                )}
              </span>
            </label>
          ))}
        </div>
        <Button type="submit" size="sm" variant={choice ? "outline" : "default"} disabled={!picked}>
          {pending ? "Saving…" : choice ? "Save again" : "Save choice"}
        </Button>
      </fieldset>
    </form>
  );
}
