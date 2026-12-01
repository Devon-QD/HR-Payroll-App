"use client";

import { todayIsoDate } from "@/src/lib/today";
import { useEffect, useId, useState } from "react";

import { Input } from "@/components/ui/input";
import { formatDisplayDate } from "@/src/lib/format";

type StartDatePreset = "contract" | "today" | "custom";

function todayIso(): string {
  return todayIsoDate();
}

function resolveDefault(contractStartDate: string | null | undefined): {
  preset: StartDatePreset;
  startDate: string;
} {
  if (contractStartDate) {
    return { preset: "contract", startDate: contractStartDate };
  }

  return { preset: "today", startDate: todayIso() };
}

type AssignmentStartDateFieldProps = {
  id?: string;
  name?: string;
  minDate?: string | null;
  contractStartDate?: string | null;
  contractEndDate?: string | null;
  /** Remount/reset key when the selected employee changes. */
  employeeKey?: string;
  selectClassName?: string;
  inputClassName?: string;
};

export function AssignmentStartDateField({
  id,
  name = "startDate",
  minDate,
  contractStartDate = null,
  contractEndDate = null,
  employeeKey,
  selectClassName = "mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm",
  inputClassName = "mt-2",
}: AssignmentStartDateFieldProps) {
  const autoId = useId();
  const fieldId = id ?? `${autoId}-start`;
  const presetId = `${fieldId}-preset`;
  const hasContract = Boolean(contractStartDate);

  const initial = resolveDefault(contractStartDate);
  const [preset, setPreset] = useState<StartDatePreset>(initial.preset);
  const [startDate, setStartDate] = useState(initial.startDate);

  useEffect(() => {
    const next = resolveDefault(contractStartDate);
    setPreset(next.preset);
    setStartDate(next.startDate);
  }, [employeeKey, contractStartDate]);

  function handlePresetChange(value: string) {
    const next = value as StartDatePreset;
    setPreset(next);

    if (next === "contract" && contractStartDate) {
      setStartDate(contractStartDate);
      return;
    }

    if (next === "today") {
      setStartDate(todayIso());
    }
  }

  function handleDateChange(value: string) {
    setStartDate(value);

    if (contractStartDate && value === contractStartDate) {
      setPreset("contract");
      return;
    }

    if (value === todayIso()) {
      setPreset("today");
      return;
    }

    setPreset("custom");
  }

  const contractLabel = contractStartDate
    ? contractEndDate
      ? `Current contract period (${formatDisplayDate(contractStartDate)} – ${formatDisplayDate(contractEndDate)})`
      : `Current contract start (${formatDisplayDate(contractStartDate)})`
    : null;

  const hint = hasContract
    ? preset === "contract"
      ? "Defaults to the live employment contract start date."
      : contractEndDate
        ? `Live contract runs ${formatDisplayDate(contractStartDate!)} – ${formatDisplayDate(contractEndDate)}.`
        : `Live contract started ${formatDisplayDate(contractStartDate!)}.`
    : "No live employment contract — defaulted to today.";

  return (
    <div>
      <label htmlFor={presetId} className="sr-only">
        Effective date source
      </label>
      <select
        id={presetId}
        value={preset === "contract" && !hasContract ? "today" : preset}
        onChange={(event) => handlePresetChange(event.target.value)}
        className={selectClassName}
      >
        {hasContract && contractLabel ? (
          <option value="contract">{contractLabel}</option>
        ) : null}
        <option value="today">Today</option>
        <option value="custom">Custom date</option>
      </select>

      <Input
        id={fieldId}
        name={name}
        type="date"
        value={startDate}
        min={minDate ?? undefined}
        onChange={(event) => handleDateChange(event.target.value)}
        className={inputClassName}
        required
      />

      <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}
