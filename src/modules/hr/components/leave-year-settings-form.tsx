"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { useToastAction } from "@/src/lib/use-toast-action";
import {
  saveLeaveYearSettings,
  type LeaveYearSettingsState,
} from "@/src/modules/hr/actions/save-leave-year-settings";
import {
  LEAVE_YEAR_BASES,
  LEAVE_YEAR_BASIS_HINTS,
  LEAVE_YEAR_BASIS_LABELS,
  type LeaveYearBasis,
} from "@/src/modules/hr/lib/leave-year";

const idle: LeaveYearSettingsState = { status: "idle", message: "" };

export function LeaveYearSettingsForm({ basis }: { basis: LeaveYearBasis }) {
  const router = useRouter();
  const [selected, setSelected] = useState<LeaveYearBasis>(basis);
  const [run, pending] = useToastAction(saveLeaveYearSettings, idle, () =>
    router.refresh(),
  );

  return (
    <form onSubmit={submitKeepingValues(run)} className="space-y-4" data-testid="leave-year-form">
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-heading">
          The leave year runs by
        </legend>
        {LEAVE_YEAR_BASES.map((option) => (
          <label key={option} className="flex items-start gap-3">
            <input
              type="radio"
              name="basis"
              value={option}
              checked={selected === option}
              onChange={() => setSelected(option)}
              disabled={pending}
              className="mt-0.5 size-4"
              data-testid={`leave-year-${option}`}
            />
            <span>
              <span className="block text-sm font-medium text-heading">
                {LEAVE_YEAR_BASIS_LABELS[option]}
                {option === "CONTRACT_PERIOD" ? " (default)" : ""}
              </span>
              <span className="block text-sm text-muted-foreground">
                {LEAVE_YEAR_BASIS_HINTS[option]}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <Button type="submit" disabled={pending || selected === basis}>
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
