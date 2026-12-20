/**
 * Extended sick leave, step 3: splitting a sick request into ordinary days
 * (from the balance) and extended days (past it, under a policy), the stage
 * each extended day is proposed for, and when a request joins a case.
 * Pure and client-safe. Proposals only: nothing here decides pay.
 */
import { absenceGapDays, type AbsenceGapRule } from "@/src/modules/hr/lib/leave-document-rules";
import type { SickPolicyStageDraft } from "@/src/modules/hr/lib/sick-policy";

export type SickDay = { leaveDate: string; quantity: number };
export type LeaveDayPortion = "ORDINARY" | "EXTENDED";

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00.000Z`) / DAY_MS);
const round2 = (value: number) => Math.round(value * 100) / 100;

export type SickDaySplit = {
  ordinaryQuantity: number;
  extendedQuantity: number;
  /** The first extended day; null when everything fits the balance. */
  extendedFrom: string | null;
  /** One per day, in date order. */
  portions: LeaveDayPortion[];
};

/**
 * Days in date order take from the balance while whole days fit; from the
 * first day that doesn't, the rest are extended. A part day left in the
 * balance (2.5 available, whole days asked) stays there.
 */
export function splitSickDays(days: readonly SickDay[], available: number): SickDaySplit {
  const order = days.map((day, index) => ({ ...day, index })).sort((a, b) => a.leaveDate.localeCompare(b.leaveDate));
  const portions: LeaveDayPortion[] = new Array(days.length).fill("ORDINARY");
  let used = 0;
  let extendedFrom: string | null = null;
  let extended = 0;
  for (const day of order) {
    if (extendedFrom == null && used + day.quantity <= Math.max(0, available) + 1e-9) {
      used += day.quantity;
      continue;
    }
    extendedFrom ??= day.leaveDate;
    portions[day.index] = "EXTENDED";
    extended += day.quantity;
  }
  return { ordinaryQuantity: round2(used), extendedQuantity: round2(extended), extendedFrom, portions };
}

/** How much of a stage one extended day uses. */
const UNIT_DAYS = { DAYS: 1, WEEKS: 7, MONTHS: 30 } as const;

export type StagePlanPart = {
  stageIndex: number;
  from: string;
  to: string;
  /** Leave days (as the request counts them) in this stage. */
  days: number;
  payClassId: string;
};

export type StagePlan = {
  parts: StagePlanPart[];
  /** Leave days of this request past the last stage. */
  pastLastStage: number;
  /** Stage the request's first extended day is in; null when past them all. */
  firstStageIndex: number | null;
};

/**
 * The proposed stage for each extended day of this request, counting the
 * extended days already used before it (same case for one illness, the
 * window for counting over a period). Working-day stages count the leave's
 * days; calendar, week and month stages count calendar days, weekends inside
 * the absence included (a month is 30 days in a proposal; the decision in
 * step 4 sets the real dates).
 */
export function planSickStages(input: {
  stages: readonly Pick<SickPolicyStageDraft, "length" | "unit" | "dayBasis" | "payClassId">[];
  before: readonly SickDay[];
  days: readonly SickDay[];
}): StagePlan {
  const capacity = input.stages.map((stage) => stage.length * UNIT_DAYS[stage.unit]);
  const usedIn = capacity.map(() => 0);
  const all = [
    ...input.before.map((day) => ({ ...day, mine: false })),
    ...input.days.map((day) => ({ ...day, mine: true })),
  ].sort((a, b) => a.leaveDate.localeCompare(b.leaveDate));
  const parts: StagePlanPart[] = [];
  let pastLastStage = 0;
  let firstStageIndex: number | null | undefined;
  let stage = 0;
  let previous: string | null = null;
  for (const day of all) {
    // Calendar use: the days since the previous extended day, when the absence carries on (up to a long weekend).
    const gap = previous == null ? 1 : dayNumber(day.leaveDate) - dayNumber(previous);
    const calendarUse = gap >= 1 && gap <= 4 ? gap : 1;
    previous = day.leaveDate;
    let placed: number | null = null;
    while (stage < input.stages.length) {
      const current = input.stages[stage]!;
      const use = current.unit === "DAYS" && current.dayBasis === "WORKING" ? day.quantity : calendarUse;
      if (usedIn[stage]! + use <= capacity[stage]! + 1e-9 || usedIn[stage] === 0) {
        usedIn[stage] = (usedIn[stage] ?? 0) + use;
        placed = stage;
        break;
      }
      stage += 1;
    }
    if (!day.mine) continue;
    if (firstStageIndex === undefined) firstStageIndex = placed;
    if (placed == null) {
      pastLastStage += day.quantity;
      continue;
    }
    const last = parts[parts.length - 1];
    if (last && last.stageIndex === placed) {
      last.to = day.leaveDate;
      last.days = round2(last.days + day.quantity);
    } else {
      parts.push({ stageIndex: placed, from: day.leaveDate, to: day.leaveDate, days: day.quantity, payClassId: input.stages[placed]!.payClassId });
    }
  }
  return { parts, pastLastStage: round2(pastLastStage), firstStageIndex: firstStageIndex ?? null };
}

/** Whether a new sick request carries on an open case's absence (Leave rules gap). */
export function continuesSickCase(input: {
  caseRequests: readonly { startDate: string; endDate: string }[];
  startDate: string;
  endDate: string;
  gap: AbsenceGapRule;
  holidays: ReadonlySet<string>;
}): boolean {
  for (const request of input.caseRequests) {
    if (input.startDate <= request.endDate && input.endDate >= request.startDate) return true;
    if (request.endDate < input.startDate && absenceGapDays(request.endDate, input.startDate, input.gap.basis, input.holidays) <= input.gap.days) return true;
    if (input.endDate < request.startDate && absenceGapDays(input.endDate, request.startDate, input.gap.basis, input.holidays) <= input.gap.days) return true;
  }
  return false;
}

/** Served long enough for the policy (months from the hire date to the first extended day). */
export function meetsMinimumService(hireDate: string, on: string, minimumMonths: number | null): boolean {
  if (!minimumMonths) return true;
  const hire = new Date(`${hireDate.slice(0, 10)}T00:00:00.000Z`);
  const year = hire.getUTCFullYear();
  const month = hire.getUTCMonth() + minimumMonths;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const reached = new Date(Date.UTC(year, month, Math.min(hire.getUTCDate(), lastDay))).toISOString().slice(0, 10);
  return on >= reached;
}

/** The first day of the counting window for counting over a period. */
export function cumulativeWindowStart(on: string, months: number): string {
  const date = new Date(`${on.slice(0, 10)}T00:00:00.000Z`);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() - months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay))).toISOString().slice(0, 10);
}

/** What a request draws from its balance: everything but its extended days. */
export function balanceDaysOf(request: { requestedQuantity: { toString(): string } | number; extendedQuantity?: { toString(): string } | number | null }): number {
  const whole = Number(request.requestedQuantity.toString());
  const extended = request.extendedQuantity == null ? 0 : Number(request.extendedQuantity.toString());
  return round2(whole - extended);
}

/** The next case number for a year: SLC-YYYY-NNNN. */
export function sickCaseNumber(year: number, sequence: number): string {
  return `SLC-${year}-${String(sequence).padStart(4, "0")}`;
}
