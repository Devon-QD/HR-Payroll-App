"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToastAction } from "@/src/lib/use-toast-action";
import { setProbationWarningDays, type ProbationWarningState } from "@/src/modules/hr/actions/probation-warning";
import {
  DEFAULT_PROBATION_WARNING_DAYS,
  MAX_PROBATION_WARNING_DAYS,
  MIN_PROBATION_WARNING_DAYS,
} from "@/src/modules/hr/lib/probation-warning";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

const idle: ProbationWarningState = { status: "idle", message: "" };

/** Settings → Employment setup: the one editor for the probation warning window. */
export function ProbationWarningForm({ days, canChange }: { days: number; canChange: boolean }) {
  const router = useRouter();
  const saved = String(days);
  const [value, setValue] = useState(saved);
  const [run, pending] = useToastAction(setProbationWarningDays, idle, () => router.refresh());
  return (
    <form onSubmit={submitKeepingValues(run)} className="space-y-3" data-testid="probation-warning-form">
      <label className="block space-y-1.5" htmlFor="probation-warning-days">
        <span className="block text-sm font-semibold text-heading">Warn before probation ends (days)</span>
        <Input
          id="probation-warning-days"
          name="days"
          type="number"
          min={MIN_PROBATION_WARNING_DAYS}
          max={MAX_PROBATION_WARNING_DAYS}
          step={1}
          required
          value={value}
          onChange={(event) => setValue(event.target.value)}
          disabled={!canChange || pending}
          className="w-40"
          data-testid="probation-warning-days"
        />
        <span className="block text-sm text-muted-foreground">
          A probation shows as ending soon this many days before its end date: on Home, in the inbox, on team space,
          on contracts and people&rsquo;s history, and in the daily reminder. Overdue probations always show.
          Default {DEFAULT_PROBATION_WARNING_DAYS}.
        </span>
      </label>
      {canChange ? (
        <Button type="submit" disabled={pending || value.trim() === saved}>
          {pending ? "Saving…" : "Save"}
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">Only people who may manage employment setup can change this.</p>
      )}
    </form>
  );
}
