import {
  addCalendarDays,
  addCalendarMonths,
} from "@/src/lib/contract-dates";
import { DEFAULT_PROBATION_WARNING_DAYS } from "@/src/modules/hr/lib/probation-warning";

/** Preset probation lengths offered on the contract form. */
export type ProbationDurationPreset = "none" | "1M" | "3M" | "6M" | "custom";

export type ProbationPhase = "none" | "upcoming" | "active" | "ended" | "confirmed";

export type ProbationStatus = {
  phase: ProbationPhase;
  /** Calendar days until probationEndDate (negative when past). */
  daysUntilEnd: number | null;
  label: string | null;
};

function startOfUtcDay(value = new Date()): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

function parseIsoToUtcDate(isoDate: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

/** Probation end for a month-length preset (anniversary of start). */
export function calculateProbationEndFromMonths(
  startDate: string,
  months: number,
): string | null {
  if (!Number.isInteger(months) || months <= 0) {
    return null;
  }
  return addCalendarMonths(startDate, months);
}

/** Probation end for a custom day length (start + days). */
export function calculateProbationEndFromDays(
  startDate: string,
  days: number,
): string | null {
  if (!Number.isInteger(days) || days <= 0) {
    return null;
  }
  return addCalendarDays(startDate, days);
}

export function calculateProbationEndFromPreset(
  startDate: string,
  preset: Exclude<ProbationDurationPreset, "none" | "custom">,
): string | null {
  switch (preset) {
    case "1M":
      return calculateProbationEndFromMonths(startDate, 1);
    case "3M":
      return calculateProbationEndFromMonths(startDate, 3);
    case "6M":
      return calculateProbationEndFromMonths(startDate, 6);
  }
}

export function inferProbationPreset(
  startDate: string,
  probationEndDate: string | null | undefined,
): ProbationDurationPreset {
  if (!probationEndDate) {
    return "none";
  }
  for (const preset of ["1M", "3M", "6M"] as const) {
    if (calculateProbationEndFromPreset(startDate, preset) === probationEndDate) {
      return preset;
    }
  }
  return "custom";
}

/**
 * Validate optional probation end against contract dates.
 * Returns an error message, or null when valid / empty.
 */
export function validateProbationEndDate(input: {
  probationEndDate: Date | null;
  startDate: Date | null;
  endDate: Date | null;
}): string | null {
  if (!input.probationEndDate) {
    return null;
  }
  if (!input.startDate) {
    return "Set the contract start date before the probation end date.";
  }
  if (input.probationEndDate < input.startDate) {
    return "Probation end cannot be before the contract start date.";
  }
  if (input.endDate && input.probationEndDate > input.endDate) {
    return "Probation end cannot be after the contract end date.";
  }
  return null;
}

export function resolveProbationStatus(
  probationEndDate: string | Date | null | undefined,
  today: Date = new Date(),
  /** The appointment was confirmed: nothing is waiting, whatever the date. */
  confirmed = false,
  /** Days before the end that count as "upcoming" (the organisation's probation warning setting). */
  warningDays: number = DEFAULT_PROBATION_WARNING_DAYS,
): ProbationStatus {
  if (!probationEndDate) {
    return { phase: "none", daysUntilEnd: null, label: null };
  }
  if (confirmed) {
    return { phase: "confirmed", daysUntilEnd: null, label: "Probation confirmed" };
  }

  const end =
    typeof probationEndDate === "string"
      ? parseIsoToUtcDate(probationEndDate)
      : startOfUtcDay(probationEndDate);

  if (!end) {
    return { phase: "none", daysUntilEnd: null, label: null };
  }

  const todayUtc = startOfUtcDay(today);
  const daysUntilEnd = Math.round(
    (end.getTime() - todayUtc.getTime()) / (1000 * 60 * 60 * 24),
  );

  if (daysUntilEnd < 0) {
    return {
      phase: "ended",
      daysUntilEnd,
      label: "Probation ended",
    };
  }

  if (daysUntilEnd <= warningDays) {
    return {
      phase: "upcoming",
      daysUntilEnd,
      label:
        daysUntilEnd === 0
          ? "Probation ends today"
          : daysUntilEnd === 1
            ? "Probation ends in 1 day"
            : `Probation ends in ${daysUntilEnd} days`,
    };
  }

  return {
    phase: "active",
    daysUntilEnd,
    label: "In probation",
  };
}

export function formatProbationCountdown(daysUntilEnd: number): string {
  if (daysUntilEnd < 0) {
    const elapsed = Math.abs(daysUntilEnd);
    return elapsed === 1
      ? "Ended 1 day ago"
      : `Ended ${elapsed} days ago`;
  }
  if (daysUntilEnd === 0) {
    return "Ends today";
  }
  return daysUntilEnd === 1
    ? "1 day remaining"
    : `${daysUntilEnd} days remaining`;
}
