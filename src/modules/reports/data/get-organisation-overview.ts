import "server-only";

import { prisma } from "@/lib/prisma";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { isoDateInTimeZone } from "@/src/lib/today";

export type OverviewPayrollMonth = {
  period: string;
  periodEnd: string;
  payees: number;
  gross: number;
  paye: number;
  nis: number;
  healthSurcharge: number;
  net: number;
};

export type OrganisationOverview = {
  asOf: string;
  people: {
    headcount: number;
    byDepartment: Array<{ name: string; count: number }>;
    startersThisYear: number;
    leaversThisYear: number;
    onLeaveToday: number;
    leaveDaysThisYear: number;
    contractsEnding90: number;
  };
  payroll: OverviewPayrollMonth[] | null;
  service: { openHelpRequests: number };
  assets: { total: number; assigned: number; inRepair: number; overdueLoans: number; value: number } | null;
};

const num = (value: { toString(): string } | null | undefined) => (value == null ? 0 : Number(value.toString()));
const APPROVED_LEAVE = ["APPROVED", "RECEIVED"] as const;

/**
 * Organisation overview (GM / Board pack): totals only, no individual pay.
 * Staff counts leave Board members out (they're payroll payees, not staff);
 * payroll totals include every payee on regular runs.
 */
export async function getOrganisationOverview(
  organizationId: string,
  options: { includePayroll: boolean; includeAssets: boolean },
  now = new Date(),
): Promise<OrganisationOverview> {
  const todayIso = isoDateInTimeZone(now);
  const yearStart = new Date(Date.UTC(Number(todayIso.slice(0, 4)), 0, 1));
  const in90 = new Date(now.getTime() + 90 * 86_400_000);
  const activeStaff = {
    organizationId,
    isArchived: false,
    employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] as ("ACTIVE" | "ON_LEAVE")[] },
    ...staffOnlyEmployeeWhere(),
  };

  const [
    headcount,
    byDepartment,
    starters,
    leavers,
    onLeave,
    leaveDays,
    contractsEnding,
    openHelp,
  ] = await Promise.all([
    prisma.employee.count({ where: { ...activeStaff, ...staffOnlyEmployeeWhere() } }),
    prisma.employee.groupBy({ by: ["departmentId"], where: { ...activeStaff, ...staffOnlyEmployeeWhere() }, _count: { _all: true } }),
    prisma.employee.count({ where: { organizationId, ...staffOnlyEmployeeWhere(), hireDate: { gte: yearStart, lte: now } } }),
    prisma.employee.count({
      where: { organizationId, ...staffOnlyEmployeeWhere(), terminationDate: { gte: yearStart, lte: now } },
    }),
    prisma.leaveRequest.count({
      where: {
        organizationId,
        status: { in: [...APPROVED_LEAVE] },
        startDate: { lte: now },
        endDate: { gte: new Date(todayIso) },
        employee: staffOnlyEmployeeWhere(),
      },
    }),
    prisma.leaveRequest.aggregate({
      where: {
        organizationId,
        status: { in: [...APPROVED_LEAVE] },
        startDate: { gte: yearStart, lte: now },
        employee: staffOnlyEmployeeWhere(),
      },
      _sum: { requestedQuantity: true },
    }),
    prisma.employmentContract.count({
      where: {
        isCurrent: true,
        status: "ACTIVE",
        endDate: { gte: now, lte: in90 },
        employee: { organizationId, ...staffOnlyEmployeeWhere() },
      },
    }),
    prisma.helpDeskTicket.count({ where: { organizationId, deletedAt: null, status: { in: ["OPEN", "IN_PROGRESS", "WAITING_ON_STAFF"] } } }),
  ]);

  const departmentIds = byDepartment.map((row) => row.departmentId).filter((id): id is string => Boolean(id));
  const departments = await prisma.department.findMany({ where: { id: { in: departmentIds } }, select: { id: true, name: true } });
  const departmentName = new Map(departments.map((row) => [row.id, row.name]));

  let payroll: OverviewPayrollMonth[] | null = null;
  if (options.includePayroll) {
    // board-allowed: payroll cost totals include every payee on regular runs
    const groups = await prisma.payslip.groupBy({
      by: ["payrollPeriodId"],
      where: { status: "POSTED", payRun: { organizationId, runKind: "REGULAR" } },
      _sum: { grossPay: true, netPay: true, payeAmount: true, nisEmployeeAmount: true, healthSurchargeAmount: true },
      _count: { _all: true },
    });
    const periods = await prisma.payrollPeriod.findMany({
      where: { id: { in: groups.map((row) => row.payrollPeriodId) } },
      select: { id: true, name: true, periodEnd: true },
    });
    const periodById = new Map(periods.map((row) => [row.id, row]));
    payroll = groups
      .map((row) => {
        const period = periodById.get(row.payrollPeriodId);
        return {
          period: period?.name ?? "Period",
          periodEnd: period?.periodEnd.toISOString().slice(0, 10) ?? "",
          payees: row._count._all,
          gross: num(row._sum.grossPay),
          paye: num(row._sum.payeAmount),
          nis: num(row._sum.nisEmployeeAmount),
          healthSurcharge: num(row._sum.healthSurchargeAmount),
          net: num(row._sum.netPay),
        };
      })
      .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))
      .slice(0, 12);
  }

  let assets: OrganisationOverview["assets"] = null;
  if (options.includeAssets) {
    const [byStatus, value, overdue] = await Promise.all([
      prisma.asset.groupBy({ by: ["status"], where: { organizationId, archivedAt: null }, _count: { _all: true } }),
      prisma.asset.aggregate({ where: { organizationId, archivedAt: null }, _sum: { purchaseCost: true } }),
      prisma.assetAssignment.count({ where: { organizationId, returnedAt: null, expectedReturnAt: { lt: now } } }),
    ]);
    const count = (status: string) => byStatus.find((row) => row.status === status)?._count._all ?? 0;
    assets = {
      total: byStatus.filter((row) => !["RETIRED", "LOST", "STOLEN"].includes(row.status)).reduce((sum, row) => sum + row._count._all, 0),
      assigned: count("ASSIGNED"),
      inRepair: count("IN_REPAIR"),
      overdueLoans: overdue,
      value: num(value._sum.purchaseCost),
    };
  }

  return {
    asOf: now.toISOString(),
    people: {
      headcount,
      byDepartment: byDepartment
        .map((row) => ({ name: row.departmentId ? (departmentName.get(row.departmentId) ?? "Other") : "No department", count: row._count._all }))
        .sort((a, b) => b.count - a.count),
      startersThisYear: starters,
      leaversThisYear: leavers,
      onLeaveToday: onLeave,
      leaveDaysThisYear: num(leaveDays._sum.requestedQuantity),
      contractsEnding90: contractsEnding,
    },
    payroll,
    service: { openHelpRequests: openHelp },
    assets,
  };
}
