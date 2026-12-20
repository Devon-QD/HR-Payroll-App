import { prisma } from "@/lib/prisma";
import { leaveCountsForPayWhere } from "@/src/modules/hr/lib/leave-counts-for-pay";
import { heldShare, type DayDecision, type ExtendedSickDay, type HeldSoFar } from "@/src/modules/payroll/lib/extended-sick-pay";

/** Extended sick leave for one person's payslip (step 5). */
export type ExtendedSickPayInputs = {
  /** Extended days in the pay period. */
  days: ExtendedSickDay[];
  decisionOn: (day: { leaveRequestId: string; date: string }) => DayDecision;
  /** Shares held for days before the period, on posted payslips. */
  held: HeldSoFar[];
  /** What a held day should hold now: 0 when it is no longer extended sick leave. */
  targetOf: (leaveRequestId: string, date: string) => number;
};

const iso10 = (date: Date) => date.toISOString().slice(0, 10);

export async function loadExtendedSickPay(input: { employeeIds: string[]; periodStart: Date; periodEnd: Date }): Promise<Map<string, ExtendedSickPayInputs>> {
  const out = new Map<string, ExtendedSickPayInputs>();
  if (input.employeeIds.length === 0) return out;
  const [inPeriod, heldRows] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: { employeeId: { in: input.employeeIds }, status: leaveCountsForPayWhere(), extendedQuantity: { gt: 0 }, startDate: { lte: input.periodEnd }, endDate: { gte: input.periodStart } },
      select: { id: true },
    }),
    prisma.sickPayCharge.findMany({
      where: { employeeId: { in: input.employeeIds }, day: { lt: input.periodStart } },
      select: { employeeId: true, leaveRequestId: true, day: true, share: true, dayValue: true },
    }),
  ]);
  if (inPeriod.length === 0 && heldRows.length === 0) return out;
  const requestIds = [...new Set([...inPeriod.map((r) => r.id), ...heldRows.map((r) => r.leaveRequestId)])];
  // Every request involved, live or not: one no longer counting for pay holds nothing now.
  const requests = await prisma.leaveRequest.findMany({
    where: { id: { in: requestIds } },
    select: {
      id: true,
      employeeId: true,
      status: true,
      sickCaseId: true,
      leaveType: { select: { name: true } },
      days: { where: { portion: "EXTENDED" }, select: { leaveDate: true, quantity: true } },
    },
  });
  const counting = new Set(
    (await prisma.leaveRequest.findMany({ where: { id: { in: requestIds }, status: leaveCountsForPayWhere() }, select: { id: true } })).map((r) => r.id),
  );
  const caseIds = [...new Set(requests.flatMap((r) => (r.sickCaseId ? [r.sickCaseId] : [])))];
  const periods = caseIds.length
    ? await prisma.sickCasePeriod.findMany({
        where: { caseId: { in: caseIds }, status: "DECIDED" },
        select: { caseId: true, startDate: true, endDate: true, payClass: { select: { name: true, payPercent: true, topUpToPercent: true } } },
      })
    : [];
  const requestById = new Map(requests.map((r) => [r.id, r]));
  const decisionOn = (day: { leaveRequestId: string; date: string }): DayDecision => {
    const caseId = requestById.get(day.leaveRequestId)?.sickCaseId;
    if (!caseId) return null;
    const period = periods.find((p) => p.caseId === caseId && iso10(p.startDate) <= day.date && day.date <= iso10(p.endDate));
    if (!period) return null;
    // NIS top-up (owner, Q6): pay the topped-up level now; the confirmed
    // benefit comes off later through the leave's NIS benefit offset.
    const percent = period.payClass.topUpToPercent != null ? Math.max(Number(period.payClass.payPercent), Number(period.payClass.topUpToPercent)) : Number(period.payClass.payPercent);
    return { percent, className: period.payClass.name };
  };
  const weightOf = new Map<string, number>();
  for (const request of requests) {
    if (!counting.has(request.id)) continue;
    for (const day of request.days) weightOf.set(`${request.id}|${iso10(day.leaveDate)}`, Number(day.quantity));
  }
  const targetOf = (leaveRequestId: string, date: string) => {
    const weight = weightOf.get(`${leaveRequestId}|${date}`);
    return weight == null ? 0 : heldShare(weight, decisionOn({ leaveRequestId, date }));
  };
  const from = iso10(input.periodStart);
  const to = iso10(input.periodEnd);
  for (const employeeId of input.employeeIds) {
    const own = requests.filter((r) => r.employeeId === employeeId);
    const days: ExtendedSickDay[] = own
      .filter((r) => counting.has(r.id))
      .flatMap((r) =>
        r.days
          .map((d) => ({ leaveRequestId: r.id, date: iso10(d.leaveDate), weight: Number(d.quantity), leaveTypeName: r.leaveType.name }))
          .filter((d) => d.date >= from && d.date <= to && d.weight > 0),
      );
    const held: HeldSoFar[] = heldRows
      .filter((row) => row.employeeId === employeeId)
      .map((row) => ({ leaveRequestId: row.leaveRequestId, date: iso10(row.day), share: Number(row.share), dayValue: Number(row.dayValue), leaveTypeName: requestById.get(row.leaveRequestId)?.leaveType.name ?? "Sick leave" }));
    if (days.length > 0 || held.length > 0) out.set(employeeId, { days, decisionOn, held, targetOf });
  }
  return out;
}

/**
 * By month, for one sick leave case's requests: what posted payslips held,
 * what the decided periods say should be held now, and the difference the
 * next regular payslip settles (positive = pay back, negative = overpaid).
 */
export function sickPayByMonth(sickPay: ExtendedSickPayInputs | undefined, requestIds: ReadonlySet<string>): { month: string; held: number; shouldHold: number; difference: number }[] {
  const months = new Map<string, { month: string; held: number; now: number }>();
  for (const row of sickPay?.held ?? []) {
    if (!requestIds.has(row.leaveRequestId)) continue;
    const month = row.date.slice(0, 7);
    const entry = months.get(month) ?? { month, held: 0, now: 0 };
    entry.held += row.share * row.dayValue;
    months.set(month, entry);
  }
  // "now" counts each day once, whatever number of settlements it had.
  const seenDays = new Set<string>();
  for (const row of sickPay?.held ?? []) {
    const key = `${row.leaveRequestId}|${row.date}`;
    if (!requestIds.has(row.leaveRequestId) || seenDays.has(key)) continue;
    seenDays.add(key);
    months.get(row.date.slice(0, 7))!.now += sickPay!.targetOf(row.leaveRequestId, row.date) * row.dayValue;
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  return [...months.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({ month: m.month, held: round(m.held), shouldHold: round(m.now), difference: round(m.held - m.now) }));
}
