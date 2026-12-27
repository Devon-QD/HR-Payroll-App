"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { useToastAction } from "@/src/lib/use-toast-action";
import {
  saveLeaveCountingSettings,
  type LeaveYearSettingsState,
} from "@/src/modules/hr/actions/save-leave-year-settings";
import {
  LEAVE_PART_MONTHS,
  LEAVE_PART_MONTHS_HINTS,
  LEAVE_PART_MONTHS_LABELS,
  LEAVE_SERVICE_BREAK_LIMIT,
  LEAVE_SERVICE_FROM,
  LEAVE_SERVICE_FROM_HINTS,
  LEAVE_SERVICE_FROM_LABELS,
  LEAVE_SERVICE_MONTHS,
  LEAVE_SERVICE_MONTHS_HINTS,
  LEAVE_SERVICE_MONTHS_LABELS,
  type LeaveCounting,
} from "@/src/modules/hr/lib/leave-year";

const idle: LeaveYearSettingsState = { status: "idle", message: "" };

/** Settings → Leave → Leave year: how part months and months of service count. */
export function LeaveCountingSettingsForm({ counting }: { counting: LeaveCounting }) {
  const router = useRouter();
  const [partMonths, setPartMonths] = useState(counting.partMonths);
  const [serviceMonths, setServiceMonths] = useState(counting.serviceMonths);
  const [serviceFrom, setServiceFrom] = useState(counting.serviceFrom);
  const [breakDays, setBreakDays] = useState(String(counting.serviceBreakDays));
  const [run, pending] = useToastAction(saveLeaveCountingSettings, idle, () => router.refresh());
  const unchanged = partMonths === counting.partMonths && serviceMonths === counting.serviceMonths && serviceFrom === counting.serviceFrom && breakDays.trim() === String(counting.serviceBreakDays);

  return (
    <form onSubmit={submitKeepingValues(run)} className="space-y-5" data-testid="leave-counting-form">
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-heading">A part leave year, when it is pro-rated</legend>
        {LEAVE_PART_MONTHS.map((option) => (
          <label key={option} className="flex items-start gap-3">
            <input
              type="radio"
              name="partMonths"
              value={option}
              checked={partMonths === option}
              onChange={() => setPartMonths(option)}
              disabled={pending}
              className="mt-0.5 size-4"
              data-testid={`leave-part-months-${option}`}
            />
            <span>
              <span className="block text-sm font-medium text-heading">
                {LEAVE_PART_MONTHS_LABELS[option]}
                {option === "WHOLE_MONTH" ? " (default)" : ""}
              </span>
              <span className="block text-sm text-muted-foreground">{LEAVE_PART_MONTHS_HINTS[option]}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-heading">
          Months of service, for entitlement rules that step up with service
        </legend>
        {LEAVE_SERVICE_MONTHS.map((option) => (
          <label key={option} className="flex items-start gap-3">
            <input
              type="radio"
              name="serviceMonths"
              value={option}
              checked={serviceMonths === option}
              onChange={() => setServiceMonths(option)}
              disabled={pending}
              className="mt-0.5 size-4"
              data-testid={`leave-service-months-${option}`}
            />
            <span>
              <span className="block text-sm font-medium text-heading">
                {LEAVE_SERVICE_MONTHS_LABELS[option]}
                {option === "COMPLETED" ? " (default)" : ""}
              </span>
              <span className="block text-sm text-muted-foreground">{LEAVE_SERVICE_MONTHS_HINTS[option]}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset className="space-y-3" data-testid="leave-service-from">
        <legend className="text-sm font-semibold text-heading">Where service starts</legend>
        {LEAVE_SERVICE_FROM.map((option) => (
          <label key={option} className="flex items-start gap-3">
            <input
              type="radio"
              name="serviceFrom"
              value={option}
              checked={serviceFrom === option}
              onChange={() => setServiceFrom(option)}
              disabled={pending}
              className="mt-0.5 size-4"
            />
            <span>
              <span className="block text-sm font-medium text-heading">
                {LEAVE_SERVICE_FROM_LABELS[option]}
                {option === "HIRE_DATE" ? " (default)" : ""}
              </span>
              <span className="block text-sm text-muted-foreground">{LEAVE_SERVICE_FROM_HINTS[option]}</span>
            </span>
          </label>
        ))}
        <p className="text-sm text-muted-foreground">
          HR can count earlier service for one person on Leave balances. Severance pay keeps its own rule in Pay rules.
        </p>
      </fieldset>
      <div className="space-y-1.5">
        <label htmlFor="serviceBreakDays" className="text-sm font-semibold text-heading">
          Longest break between contracts that is still a renewal (days)
        </label>
        <Input
          id="serviceBreakDays"
          name="serviceBreakDays"
          type="number"
          min={0}
          max={LEAVE_SERVICE_BREAK_LIMIT}
          value={breakDays}
          onChange={(event) => setBreakDays(event.target.value)}
          disabled={pending}
          className="max-w-32"
        />
        <p className="text-sm text-muted-foreground">
          0: the next contract starts the day after. After a longer break it is a new period of employment: service across contracts starts again, and unused leave does not carry into it.
        </p>
      </div>
      <Button type="submit" disabled={pending || unchanged}>
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
