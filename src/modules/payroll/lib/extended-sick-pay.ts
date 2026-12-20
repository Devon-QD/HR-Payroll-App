/**
 * Extended sick leave, step 5: what a payslip holds back for extended sick
 * days, by the decided periods (pay class %), and what it pays back or
 * recovers for days already held on posted payslips.
 *
 * A day not decided yet is held in full (owner, 2026-12-20). A day decided at
 * p% holds back (100 − p)%. Every posted regular payslip records, per day, the
 * share it held (SickPayCharge); a later payslip settles the difference
 * between what has been held and what the day should hold now, valued at the
 * day's pay when first charged. Back pay is taxed when paid.
 */

export type ExtendedSickDay = { leaveRequestId: string; date: string; weight: number; leaveTypeName: string };
/** The decided pay class for a day; null = not decided (held). */
export type DayDecision = { percent: number; className: string } | null;
export type HeldSoFar = { leaveRequestId: string; date: string; share: number; dayValue: number; leaveTypeName: string };
/** What a posted payslip records for one day. */
export type SickPayDay = { leaveRequestId: string; date: string; share: number; dayValue: number };

export type SickPayLine = { label: string; amount: number; detail: string; days: SickPayDay[] };

const round2 = (n: number) => Math.round(n * 100) / 100;
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;
const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Share of a day held back under a decision. */
export function heldShare(weight: number, decision: DayDecision): number {
  if (!decision) return round4(weight);
  return round4((weight * Math.max(0, Math.min(100, 100 - decision.percent))) / 100);
}

/** Lines for the extended days in this pay period, one per leave type and class. */
export function extendedSickLines(input: {
  days: readonly ExtendedSickDay[];
  decisionOn: (day: ExtendedSickDay) => DayDecision;
  dayValueOn: (date: string) => number;
  suffix?: string;
}): SickPayLine[] {
  const groups = new Map<string, { label: string; days: SickPayDay[]; dayCount: number }>();
  for (const day of [...input.days].sort((a, b) => a.date.localeCompare(b.date))) {
    const decision = input.decisionOn(day);
    const label = decision ? `${day.leaveTypeName} at ${decision.percent}% (${decision.className})` : `${day.leaveTypeName} past the balance (pay held until decided)`;
    const group = groups.get(label) ?? { label, days: [], dayCount: 0 };
    group.days.push({ leaveRequestId: day.leaveRequestId, date: day.date, share: heldShare(day.weight, decision), dayValue: cents(input.dayValueOn(day.date)) });
    group.dayCount += day.weight;
    groups.set(label, group);
  }
  return [...groups.values()].map((group) => {
    const amount = cents(group.days.reduce((sum, d) => sum + d.share * d.dayValue, 0));
    const decided = !group.label.includes("pay held");
    const count = round2(group.dayCount);
    return {
      label: group.label,
      amount,
      detail: `${count} day${count === 1 ? "" : "s"}, ${decided ? "the part not paid" : "not paid until decided"}${input.suffix ?? ""}`,
      days: group.days,
    };
  });
}

/**
 * Days held on posted payslips whose decision has changed since: what is owed
 * back (positive) or to recover (negative). `targetOf` gives the share a day
 * should hold now: 0 when it is no longer extended sick leave.
 */
export function settleHeldDays(input: { held: readonly HeldSoFar[]; targetOf: (leaveRequestId: string, date: string) => number }): { backPay: SickPayLine | null; recovery: SickPayLine | null } {
  const byDay = new Map<string, HeldSoFar>();
  for (const row of input.held) {
    const key = `${row.leaveRequestId}|${row.date}`;
    const seen = byDay.get(key);
    byDay.set(key, seen ? { ...seen, share: round4(seen.share + row.share) } : { ...row });
  }
  const back: SickPayDay[] = [];
  const recover: SickPayDay[] = [];
  for (const row of byDay.values()) {
    const target = round4(input.targetOf(row.leaveRequestId, row.date));
    const change = round4(target - row.share);
    if (change === 0) continue;
    const day = { leaveRequestId: row.leaveRequestId, date: row.date, share: change, dayValue: row.dayValue };
    (change < 0 ? back : recover).push(day);
  }
  const line = (days: SickPayDay[], label: string): SickPayLine | null => {
    if (days.length === 0) return null;
    days.sort((a, b) => a.date.localeCompare(b.date));
    const amount = cents(days.reduce((sum, d) => sum + Math.abs(d.share) * d.dayValue, 0));
    if (amount === 0) return null;
    const from = days[0]!.date;
    const to = days.at(-1)!.date;
    return { label, amount, detail: `${days.length} day${days.length === 1 ? "" : "s"} from ${from} to ${to}, decided since they were paid`, days };
  };
  return {
    backPay: line(back, "Sick leave back pay (decided since paid)"),
    recovery: line(recover, "Sick leave overpaid (decided since paid)"),
  };
}
