/**
 * Pay while on leave, per leave type (Pay engine). A paid leave type pays in
 * full (as before), or in steps: for example maternity at full pay for the
 * first 30 days, half pay for the next 60, then nothing. Days are counted for
 * each leave on its own, or over the leave year.
 * Client-safe: pure.
 */

export const LEAVE_PAY_STEP_COUNTS = ["EACH_LEAVE", "LEAVE_YEAR"] as const;
export type LeavePayStepCount = (typeof LEAVE_PAY_STEP_COUNTS)[number];

export type LeavePayStep = { days: number; percent: number };
export type LeavePaySteps = {
  steps: LeavePayStep[];
  /** Pay after the last step, in %. */
  after: number;
  count: LeavePayStepCount;
  /** The steps are in calendar days. Missing: the leave's working days. */
  dayUnit?: "CALENDAR";
};

export const LEAVE_PAY_STEP_COUNT_LABEL: Record<LeavePayStepCount, string> = {
  EACH_LEAVE: "Each leave on its own",
  LEAVE_YEAR: "All of this leave in the leave year",
};

export const MAX_LEAVE_PAY_STEPS = 3;

type Checked = { ok: true; value: LeavePaySteps | null } | { ok: false; message: string };

const percentOk = (value: number) => Number.isFinite(value) && value >= 0 && value <= 100;

/** Checks the steps from a form or a saved value. Null: full pay. */
export function checkLeavePaySteps(value: unknown): Checked {
  if (value == null) return { ok: true, value: null };
  if (typeof value !== "object") return { ok: false, message: "Fill in the pay steps." };
  const raw = value as Record<string, unknown>;
  const list = Array.isArray(raw.steps) ? raw.steps : [];
  const steps: LeavePayStep[] = [];
  for (const entry of list.slice(0, MAX_LEAVE_PAY_STEPS)) {
    const row = (entry ?? {}) as Record<string, unknown>;
    if ((row.days == null || row.days === "") && (row.percent == null || row.percent === "")) continue;
    const days = Number(row.days);
    const percent = Number(row.percent);
    if (!Number.isFinite(days) || days <= 0 || days > 1_000) return { ok: false, message: "Each step needs a number of days from 1 to 1,000." };
    if (!percentOk(percent)) return { ok: false, message: "Pay for each step must be from 0 to 100%." };
    steps.push({ days: Math.round(days * 100) / 100, percent: Math.round(percent * 100) / 100 });
  }
  const after = raw.after == null || raw.after === "" ? 0 : Number(raw.after);
  if (!percentOk(after)) return { ok: false, message: "Pay after the steps must be from 0 to 100%." };
  if (steps.length === 0) return { ok: false, message: "Add at least one step, or choose full pay." };
  const count = (LEAVE_PAY_STEP_COUNTS as readonly string[]).includes(raw.count as string) ? (raw.count as LeavePayStepCount) : "EACH_LEAVE";
  return { ok: true, value: { steps, after: Math.round(after * 100) / 100, count, ...(raw.dayUnit === "CALENDAR" ? { dayUnit: "CALENDAR" as const } : {}) } };
}

/** Tolerant reader for a saved value: anything invalid reads as full pay. */
export function parseLeavePaySteps(value: unknown): LeavePaySteps | null {
  const checked = checkLeavePaySteps(value);
  return checked.ok ? checked.value : null;
}

/** "30 days at 100%, 60 days at 50%, then 0%" or "Full pay". */
export function leavePayStepsText(steps: LeavePaySteps | null): string {
  if (!steps) return "Full pay";
  const parts = steps.steps.map((step) => `${step.days} ${steps.dayUnit === "CALENDAR" ? "calendar " : ""}day${step.days === 1 ? "" : "s"} at ${step.percent}%`);
  return `${parts.join(", ")}, then ${steps.after}% (${steps.count === "LEAVE_YEAR" ? "counted over the leave year" : "counted for each leave"})`;
}

/** Pay in % for the day after `daysUsed` days of this leave were already counted. */
function percentAfter(steps: LeavePaySteps, daysUsed: number): { percent: number; left: number } {
  let start = 0;
  for (const step of steps.steps) {
    if (daysUsed < start + step.days) return { percent: step.percent, left: start + step.days - daysUsed };
    start += step.days;
  }
  return { percent: steps.after, left: Number.POSITIVE_INFINITY };
}

export type LeaveDayWeight = {
  date: string;
  /** How much of a step's days it uses. */
  weight: number;
  /** How much pay it stands for, when that differs: a Saturday uses a calendar day but holds no working day's pay. */
  pay?: number;
};

/** Every date from the first to the last, for steps in calendar days. */
export function calendarDates(start: string, end: string): string[] {
  const dates: string[] = [];
  for (let time = Date.parse(`${start}T00:00:00.000Z`); time <= Date.parse(`${end}T00:00:00.000Z`); time += 86_400_000) dates.push(new Date(time).toISOString().slice(0, 10));
  return dates;
}

/**
 * Walks the leave's days in date order (from where counting starts) and
 * returns, for the days from `from` on, how many are paid at each %, and
 * the share of a day not paid (Σ weight × (100 − %) ÷ 100).
 */
export function leavePayInPeriod(input: {
  steps: LeavePaySteps;
  /** Every counted day, oldest first, from where counting starts to the period end. */
  days: LeaveDayWeight[];
  /** First day of the period, "YYYY-MM-DD". */
  from: string;
}): { parts: Array<{ percent: number; days: number }>; unpaidDays: number; firstDay: number; lastDay: number } {
  let used = 0;
  const byPercent = new Map<number, number>();
  let unpaid = 0;
  let firstDay = 0;
  let lastDay = 0;
  for (const day of [...input.days].sort((a, b) => a.date.localeCompare(b.date))) {
    let weight = Math.max(0, day.weight);
    const payPerDay = day.pay == null || weight === 0 ? 1 : day.pay / weight;
    const inPeriod = day.date >= input.from;
    if (inPeriod && firstDay === 0) firstDay = used + 1;
    while (weight > 1e-9) {
      const { percent, left } = percentAfter(input.steps, used);
      const part = Math.min(weight, left);
      if (inPeriod) {
        byPercent.set(percent, (byPercent.get(percent) ?? 0) + part);
        unpaid += (part * payPerDay * (100 - percent)) / 100;
      }
      used += part;
      weight -= part;
    }
    if (inPeriod) lastDay = used;
  }
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    parts: [...byPercent.entries()].map(([percent, days]) => ({ percent, days: round(days) })).filter((part) => part.days > 0),
    unpaidDays: round(unpaid),
    firstDay,
    lastDay: round(lastDay),
  };
}
