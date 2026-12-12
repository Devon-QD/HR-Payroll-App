import { probationUndecidedWhere } from "@/src/modules/hr/lib/probation-decision-where";
import { prisma } from "@/lib/prisma";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import {
  countByMonth,
  headcountOn,
  lastMonths,
  monthEnd,
  sumByMonth,
  topWithOther,
  turnoverPercent,
  type MonthKey,
} from "@/src/modules/reports/lib/insights-math";

const APPROVED_LEAVE = ["APPROVED", "RECEIVED"] as const;
const MONTHS = 12;

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const num = (v: unknown) => (v == null ? 0 : Number(v.toString()));

export type Insights = {
  months: MonthKey[];
  people: {
    headcountNow: number;
    headcountByMonth: number[];
    startersByMonth: number[];
    leaversByMonth: number[];
    turnoverPercent: number;
    leaversInPeriod: number;
    byDepartment: { label: string; value: number }[];
  };
  leave: {
    daysByMonth: number[];
    byType: { label: string; value: number }[];
  };
  /** Null when the viewer can't see payroll totals. */
  payroll: {
    grossByMonth: number[];
    netByMonth: number[];
    byDepartment: { label: string; value: number }[];
    totalGross: number;
  } | null;
  expenses: {
    paidByMonth: number[];
    byCategory: { label: string; value: number }[];
    totalPaid: number;
  } | null;
  endingSoon: { kind: "Contract" | "Probation"; name: string; detail: string; date: string; href: string }[];
};

/**
 * People and payroll insights: 12-month trends for headcount, starters and
 * leavers, leave, payroll cost and expenses, and what ends soon. Staff only
 * (Board members never appear in people figures); totals only for payroll.
 */
export async function getInsights(
  organizationId: string,
  options: { includePayroll: boolean; includeExpenses: boolean },
  now = new Date(),
): Promise<Insights> {
  const months = lastMonths(now, MONTHS);
  const from = new Date(`${months[0]}-01T00:00:00.000Z`);
  const today = iso(now)!;

  const [people, leave, leaveTypes, departments, contracts, probations] = await Promise.all([
    prisma.employee.findMany({
      where: { organizationId, ...staffOnlyEmployeeWhere() },
      select: { id: true, hireDate: true, terminationDate: true, departmentId: true, isArchived: true },
    }),
    prisma.leaveRequest.findMany({
      where: { organizationId, status: { in: [...APPROVED_LEAVE] }, startDate: { gte: from, lte: now }, employee: staffOnlyEmployeeWhere() },
      select: { startDate: true, requestedQuantity: true, leaveTypeId: true },
    }),
    prisma.leaveType.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    prisma.department.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    prisma.employmentContract.findMany({
      where: {
        isCurrent: true,
        status: "ACTIVE",
        endDate: { gte: now, lte: new Date(now.getTime() + 90 * 86_400_000) },
        employee: { organizationId, ...staffOnlyEmployeeWhere() },
      },
      select: { id: true, endDate: true, jobTitle: true, employeeId: true, employee: { select: { firstName: true, lastName: true, preferredName: true } } },
      orderBy: { endDate: "asc" },
    }),
    prisma.employmentContract.findMany({
      where: {
        isCurrent: true,
        status: "ACTIVE",
        ...probationUndecidedWhere,
        probationEndDate: { gte: now, lte: new Date(now.getTime() + 60 * 86_400_000) },
        employee: { organizationId, ...staffOnlyEmployeeWhere() },
      },
      select: { id: true, probationEndDate: true, jobTitle: true, employeeId: true, employee: { select: { firstName: true, lastName: true, preferredName: true } } },
      orderBy: { probationEndDate: "asc" },
    }),
  ]);

  const tenure = people.map((p) => ({ hireDate: iso(p.hireDate), terminationDate: iso(p.terminationDate) }));
  const headcountByMonth = months.map((m) => headcountOn(tenure, m === months[months.length - 1] ? today : monthEnd(m)));
  const leaversByMonth = countByMonth(tenure.map((t) => (t.terminationDate && t.terminationDate <= today ? t.terminationDate : null)), months);
  const departmentName = new Map(departments.map((d) => [d.id, d.name]));
  const current = people.filter((p) => !p.isArchived && headcountOn([{ hireDate: iso(p.hireDate), terminationDate: iso(p.terminationDate) }], today) === 1);
  const byDept = new Map<string, number>();
  for (const p of current) {
    const label = (p.departmentId && departmentName.get(p.departmentId)) || "No department";
    byDept.set(label, (byDept.get(label) ?? 0) + 1);
  }
  const typeName = new Map(leaveTypes.map((t) => [t.id, t.name]));
  const leaveByType = new Map<string, number>();
  for (const row of leave) {
    const label = typeName.get(row.leaveTypeId) ?? "Leave";
    leaveByType.set(label, (leaveByType.get(label) ?? 0) + num(row.requestedQuantity));
  }

  let payroll: Insights["payroll"] = null;
  if (options.includePayroll) {
    // board-allowed: payroll cost totals include every payee on regular runs
    const slips = await prisma.payslip.findMany({
      where: { status: "POSTED", payRun: { organizationId, runKind: "REGULAR" }, payrollPeriod: { periodEnd: { gte: from } } },
      select: { grossPay: true, netPay: true, employeeId: true, payrollPeriod: { select: { periodEnd: true } } },
    });
    const deptOf = new Map(people.map((p) => [p.id, p.departmentId]));
    const byDepartment = new Map<string, number>();
    for (const slip of slips) {
      const dept = deptOf.get(slip.employeeId);
      const label = dept ? (departmentName.get(dept) ?? "No department") : "Board and other payees";
      byDepartment.set(label, (byDepartment.get(label) ?? 0) + num(slip.grossPay));
    }
    const dated = slips.map((s) => ({ date: s.payrollPeriod.periodEnd.toISOString(), gross: num(s.grossPay), net: num(s.netPay) }));
    const grossByMonth = sumByMonth(dated.map((d) => ({ date: d.date, value: d.gross })), months);
    payroll = {
      grossByMonth,
      netByMonth: sumByMonth(dated.map((d) => ({ date: d.date, value: d.net })), months),
      byDepartment: topWithOther([...byDepartment].map(([label, value]) => ({ label, value: Math.round(value * 100) / 100 })), 8),
      totalGross: Math.round(grossByMonth.reduce((a, b) => a + b, 0) * 100) / 100,
    };
  }

  let expenses: Insights["expenses"] = null;
  if (options.includeExpenses) {
    const paid = await prisma.expenseClaim.findMany({
      where: { organizationId, status: "PAID", paidAt: { gte: from } },
      select: { amount: true, paidAt: true, category: { select: { name: true } } },
    });
    const byCategory = new Map<string, number>();
    for (const claim of paid) byCategory.set(claim.category.name, (byCategory.get(claim.category.name) ?? 0) + num(claim.amount));
    const paidByMonth = sumByMonth(paid.map((c) => ({ date: c.paidAt!.toISOString(), value: num(c.amount) })), months);
    expenses = {
      paidByMonth,
      byCategory: topWithOther([...byCategory].map(([label, value]) => ({ label, value: Math.round(value * 100) / 100 })), 8),
      totalPaid: Math.round(paidByMonth.reduce((a, b) => a + b, 0) * 100) / 100,
    };
  }

  const name = (e: { firstName: string; lastName: string; preferredName: string | null }) => `${e.preferredName || e.firstName} ${e.lastName}`;
  const leaversInPeriod = leaversByMonth.reduce((a, b) => a + b, 0);
  return {
    months,
    people: {
      headcountNow: headcountByMonth[headcountByMonth.length - 1] ?? 0,
      headcountByMonth,
      startersByMonth: countByMonth(tenure.map((t) => (t.hireDate && t.hireDate <= today ? t.hireDate : null)), months),
      leaversByMonth,
      turnoverPercent: turnoverPercent(leaversInPeriod, headcountByMonth),
      leaversInPeriod,
      byDepartment: topWithOther([...byDept].map(([label, value]) => ({ label, value })), 8),
    },
    leave: {
      daysByMonth: sumByMonth(leave.map((l) => ({ date: l.startDate.toISOString(), value: num(l.requestedQuantity) })), months),
      byType: topWithOther([...leaveByType].map(([label, value]) => ({ label, value: Math.round(value * 10) / 10 })), 6),
    },
    payroll,
    expenses,
    endingSoon: [
      ...contracts.map((c) => ({
        kind: "Contract" as const,
        name: name(c.employee),
        detail: c.jobTitle,
        date: iso(c.endDate)!,
        href: `/people/employees/${c.employeeId}/contracts/${c.id}`,
      })),
      ...probations.map((c) => ({
        kind: "Probation" as const,
        name: name(c.employee),
        detail: c.jobTitle,
        date: iso(c.probationEndDate)!,
        href: `/people/employees/${c.employeeId}/contracts/${c.id}`,
      })),
    ].sort((a, b) => a.date.localeCompare(b.date)),
  };
}
