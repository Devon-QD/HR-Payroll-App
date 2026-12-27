import { prisma } from "@/lib/prisma";
import { holidayOccurrence } from "@/src/core/dashboard/spotlight-model";
import { isoDateInTimeZone, todayIsoDate } from "@/src/lib/today";
import { gettingStarted, type GettingStarted } from "@/src/modules/hr/lib/getting-started";
import type { MeOverviewAttentionItem } from "@/src/modules/hr/lib/me-overview-attention-items";
import { buildMyToday, type MyTodayRow } from "@/src/modules/hr/lib/my-today";

const day = (date: Date) => date.toISOString().slice(0, 10);

/** The Today card: the person's own leave, newest payslip and the next holiday, read from the records that own them. */
export async function getMyTodayFacts(employeeId: string, organizationId: string) {
  const today = todayIsoDate();
  const [leave, payslip, holidays] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: {
        employeeId,
        endDate: { gte: new Date(`${today}T00:00:00.000Z`) },
        status: { in: ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED", "APPROVED"] },
      },
      orderBy: { startDate: "asc" },
      select: { id: true, status: true, startDate: true, endDate: true, leaveType: { select: { name: true } } },
    }),
    prisma.payslip.findFirst({
      where: { employeeId, status: "POSTED", releasedAt: { not: null } },
      orderBy: [{ payrollPeriod: { periodEnd: "desc" } }, { createdAt: "desc" }],
      select: { id: true, releasedAt: true, payrollPeriod: { select: { name: true } } },
    }),
    prisma.organizationHoliday.findMany({ where: { organizationId, isActive: true }, select: { id: true, name: true, holidayDate: true, isRecurring: true } }),
  ]);
  return {
    today,
    leave: leave.map((l) => ({ id: l.id, type: l.leaveType.name, status: l.status, startDate: day(l.startDate), endDate: day(l.endDate) })),
    payslip: payslip?.releasedAt ? { id: payslip.id, periodName: payslip.payrollPeriod.name, releasedOn: isoDateInTimeZone(payslip.releasedAt) } : null,
    holidays: holidays.map((h) => ({ id: h.id, name: h.name, date: holidayOccurrence(day(h.holidayDate), h.isRecurring, today) })),
  };
}

export function myTodayRows(facts: Awaited<ReturnType<typeof getMyTodayFacts>>, attention: MeOverviewAttentionItem[]): MyTodayRow[] {
  return buildMyToday({ ...facts, attention });
}

/** The short welcome, for someone new or when asked for from Guides. */
export async function getGettingStarted(input: { userId: string; employeeId: string; canAskForLeave: boolean; asked: boolean }): Promise<GettingStarted | null> {
  const today = todayIsoDate();
  const [employee, saved] = await Promise.all([
    prisma.employee.findUnique({
      where: { id: input.employeeId },
      select: {
        hireDate: true,
        phone: true,
        address: true,
        emergencyContactName: true,
        emergencyContacts: { take: 1, select: { id: true } },
        taxProfiles: { where: { taxYear: Number(today.slice(0, 4)) }, take: 1, select: { td1Submitted: true, td1DeclarationStatus: true } },
      },
    }),
    prisma.userHomeLayout.findUnique({ where: { userId: input.userId }, select: { gettingStarted: true } }),
  ]);
  if (!employee) return null;
  const td1 = employee.taxProfiles[0];
  return gettingStarted({
    today,
    hireDate: day(employee.hireDate),
    asked: input.asked,
    saved: saved?.gettingStarted ?? [],
    hasPhone: Boolean(employee.phone?.trim()),
    hasAddress: Boolean(employee.address?.trim()),
    hasEmergencyContact: Boolean(employee.emergencyContactName?.trim()) || employee.emergencyContacts.length > 0,
    hasTd1: Boolean(td1 && (td1.td1Submitted || td1.td1DeclarationStatus !== "NOT_SUBMITTED")),
    canAskForLeave: input.canAskForLeave,
  });
}
