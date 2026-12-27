/**
 * Where a person's service starts for leave, and whether one contract renews
 * another. Pure and client-safe: the server, the contract form and the
 * settings all use this one rule. It never changes a hire date or a contract.
 */
import { utcDay, type LeaveCounting } from "@/src/modules/hr/lib/leave-year";

const DAY = 86_400_000;

export type ServicePeriod = {
  /** YYYY-MM-DD. */
  start: string;
  /** Last day, or null while it runs with no end date. */
  end: string | null;
  /** How it came about: an amendment or extension is part of the one before. */
  changeType?: string | null;
};

export type ServiceFacts = Pick<LeaveCounting, "serviceFrom" | "serviceBreakDays"> & {
  hireDate: string | null;
  /** Earlier service HR recorded for this person; wins over the setting. */
  recognisedFrom: string | null;
  periods: ServicePeriod[];
};

/** Whole days with no contract between two of them (0: the next day; negative: they overlap). */
export function breakDaysBetween(previousEnd: string, nextStart: string): number {
  return Math.round((Date.parse(nextStart) - Date.parse(previousEnd)) / DAY) - 1;
}

/** Is a contract starting on `nextStart` a renewal, or a new period of employment? */
export function continuesFrom(previousEnd: string | null, nextStart: string, breakDays: number): boolean {
  return previousEnd == null || breakDaysBetween(previousEnd, nextStart) <= breakDays;
}

const SAME_CONTRACT = new Set(["AMENDMENT", "EXTENSION", "SALARY_ADJUSTMENT", "POSITION_CHANGE"]);

/** The day service counts from, as things stand on `on` (YYYY-MM-DD). Null: not known. */
export function serviceStartOn(facts: ServiceFacts, on: string): string | null {
  if (facts.recognisedFrom) return facts.recognisedFrom;
  if (facts.serviceFrom === "HIRE_DATE") return facts.hireDate;
  const begun = facts.periods.filter((row) => row.start <= on).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  const last = begun.at(-1);
  if (!last) return facts.hireDate;

  let start = last.start;
  if (facts.serviceFrom === "CONTRACT") {
    for (let i = begun.length - 1; i > 0; i -= 1) {
      const row = begun[i]!;
      if (!SAME_CONTRACT.has(row.changeType ?? "") || !continuesFrom(begun[i - 1]!.end, row.start, 0)) break;
      start = begun[i - 1]!.start;
    }
    return start;
  }
  // Back through every contract that reaches, within the break, the start found so far.
  for (let i = begun.length - 1; i >= 0; i -= 1) {
    if (begun[i]!.start < start && continuesFrom(begun[i]!.end, start, facts.serviceBreakDays)) {
      start = begun[i]!.start;
      i = begun.length;
    }
  }
  // Hired shortly before the first contract on file: the hire date counts.
  if (facts.hireDate && facts.hireDate < start && breakDaysBetween(facts.hireDate, start) <= facts.serviceBreakDays) return facts.hireDate;
  return start;
}

export const serviceDate = (value: string | null): Date | null => (value ? utcDay(new Date(`${value}T00:00:00.000Z`)) : null);
