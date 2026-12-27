import { leaveCountsForPayWhere } from "@/src/modules/hr/lib/leave-counts-for-pay";
import { balanceDaysOf } from "@/src/modules/hr/lib/sick-case";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { parseLeavePaySteps, type LeavePaySteps } from "@/src/modules/payroll/lib/leave-pay-steps";
import type { PaidLeaveRequest } from "@/src/modules/payroll/lib/time-off-pay";

/** Paid leave of a type that pays in steps, grouped the way its days are counted. */
export type SteppedLeaveGroup = {
  leaveTypeName: string;
  steps: LeavePaySteps;
  /** Where counting starts: the leave's first day, or the leave year's. "YYYY-MM-DD". */
  countFrom: string;
  /** The leave counted, oldest first (one leave, or all of it in the leave year so far). */
  requests: PaidLeaveRequest[];
  /** Set when this leave is made up to full pay with the NIS benefit: its id, kept on the payslip line. */
  leaveRequestId?: string;
  /** Gratuity counts its days in full. */
  countsForGratuity?: boolean;
};

const iso10 = (date: Date) => date.toISOString().slice(0, 10);
const YEAR_MS = 400 * 86_400_000;

/**
 * Approved or recorded paid leave in the period, of leave types that pay in steps, by
 * person. For counting over the leave year, the year is the person's leave
 * balance cycle for that leave (or the calendar year when there is none).
 */
export async function loadSteppedLeave(input: {
  employeeIds: string[];
  periodStart: Date;
  periodEnd: Date;
  /** Leave that is without pay although its type is paid (getLeaveIdsWithoutPay). */
  withoutPay?: ReadonlySet<string>;
}): Promise<Map<string, SteppedLeaveGroup[]>> {
  const result = new Map<string, SteppedLeaveGroup[]>();
  if (input.employeeIds.length === 0) return result;
  const steppedTypes = { isPaid: true, NOT: { paySteps: { equals: Prisma.DbNull } } } satisfies Prisma.LeaveTypeWhereInput;
  const inPeriod = await prisma.leaveRequest.findMany({
    where: {
      employeeId: { in: input.employeeIds },
      status: leaveCountsForPayWhere(),
      startDate: { lte: input.periodEnd },
      endDate: { gte: input.periodStart },
      leaveType: steppedTypes,
    },
    select: { employeeId: true, leaveTypeId: true },
  });
  if (inPeriod.length === 0) return result;

  const employeeIds = [...new Set(inPeriod.map((row) => row.employeeId))];
  const typeIds = [...new Set(inPeriod.map((row) => row.leaveTypeId))];
  const [requests, balances] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: {
        employeeId: { in: employeeIds },
        leaveTypeId: { in: typeIds },
        status: leaveCountsForPayWhere(),
        startDate: { lte: input.periodEnd },
        endDate: { gte: new Date(input.periodStart.getTime() - YEAR_MS) },
      },
      orderBy: { startDate: "asc" },
      select: {
        id: true,
        employeeId: true,
        leaveTypeId: true,
        startDate: true,
        endDate: true,
        requestedQuantity: true,
        extendedQuantity: true,
        extendedFrom: true,
        leaveType: { select: { name: true, unit: true, category: true, chargesWeekendBetween: true, paySteps: true, offsetsNisBenefit: true, nisBenefitTopsUp: true, countsFullyForGratuity: true } },
      },
    }),
    prisma.employeeLeaveBalance.findMany({
      where: { employeeId: { in: employeeIds }, leaveTypeId: { in: typeIds }, supersededAt: null },
      select: { employeeId: true, leaveTypeId: true, cycleStart: true, cycleEnd: true },
    }),
  ]);

  const periodFrom = iso10(input.periodStart);
  const periodTo = iso10(input.periodEnd);
  const yearStart = (employeeId: string, leaveTypeId: string, day: string) => {
    const cycle = balances.find(
      (row) => row.employeeId === employeeId && row.leaveTypeId === leaveTypeId && iso10(row.cycleStart) <= day && iso10(row.cycleEnd) >= day,
    );
    return cycle ? iso10(cycle.cycleStart) : `${day.slice(0, 4)}-01-01`;
  };

  for (const employeeId of employeeIds) {
    const groups = new Map<string, SteppedLeaveGroup>();
    const own = requests.filter((row) => row.employeeId === employeeId);
    for (const request of own) {
      const steps = parseLeavePaySteps(request.leaveType.paySteps);
      if (!steps || input.withoutPay?.has(request.id)) continue;
      const gratuity = request.leaveType.countsFullyForGratuity ? { countsForGratuity: true } : {};
      // Sick days past the balance are held as unpaid leave, not paid in steps.
      const ordinary = balanceDaysOf(request);
      if (ordinary <= 0) continue;
      const start = iso10(request.startDate);
      const end = request.extendedFrom && request.extendedQuantity ? iso10(new Date(request.extendedFrom.getTime() - 86_400_000)) : iso10(request.endDate);
      const asRequest: PaidLeaveRequest = {
        startDate: start,
        endDate: end,
        quantity: ordinary,
        unit: request.leaveType.unit,
        name: request.leaveType.name,
        category: request.leaveType.category,
        chargesWeekendBetween: request.leaveType.chargesWeekendBetween,
      };
      if (steps.count === "EACH_LEAVE") {
        if (start > periodTo || end < periodFrom) continue;
        groups.set(request.id, { leaveTypeName: request.leaveType.name, steps, countFrom: start, requests: [asRequest], ...gratuity, ...(request.leaveType.offsetsNisBenefit && request.leaveType.nisBenefitTopsUp ? { leaveRequestId: request.id } : {}) });
        continue;
      }
      const countFrom = yearStart(employeeId, request.leaveTypeId, start);
      const key = `${request.leaveTypeId}:${countFrom}`;
      const group = groups.get(key) ?? { leaveTypeName: request.leaveType.name, steps, countFrom, requests: [], ...gratuity };
      group.requests.push(asRequest);
      groups.set(key, group);
    }
    // Leave-year groups with nothing in the period don't change this payslip.
    const list = [...groups.values()].filter((group) => group.requests.some((row) => row.startDate <= periodTo && row.endDate >= periodFrom));
    if (list.length > 0) result.set(employeeId, list);
  }
  return result;
}
