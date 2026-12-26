import "server-only";

import { prisma } from "@/lib/prisma";
import { requestCache } from "@/src/lib/request-memo";
import { formatDisplayDate } from "@/src/lib/format";
import { getThemePalette } from "@/src/lib/theme/palettes";
import { todayIsoDate } from "@/src/lib/today";
import {
  buildSetupChecklist,
  parseSetupChecklist,
  SETUP_CHECKLIST_SETTING_CODE,
  type SetupChecklist,
  type SetupChecklistState,
  type SetupFacts,
} from "@/src/modules/admin/lib/setup-checklist";
import { loadOrgTheme } from "@/src/modules/appearance/data/get-org-theme";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";
import { getOrganizationChart } from "@/src/modules/hr/data/get-organization-chart";
import { flattenOrganizationPositions } from "@/src/modules/hr/lib/organization-chart-view";
import { buildOrganizationHierarchyHealth } from "@/src/modules/hr/lib/organization-hierarchy-health";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { resolveSmtpConfiguration } from "@/src/modules/notifications/services/smtp-config";
import { loadAchExportSettings } from "@/src/modules/payroll/data/get-ach-settings";
import { getEmployerFiling } from "@/src/modules/payroll/data/employer-filing";
import { getPayrollReadiness } from "@/src/modules/payroll/data/get-payroll-readiness";
import { employerFilingComplete } from "@/src/modules/payroll/lib/employer-filing";

/** Anyone holding one of these can be the second person on people or pay. */
const PREPARES_OR_APPROVES = ["administration.manage", "people.manage", "payroll.manage", "payroll.pay_runs.approve"];

export const getSetupChecklistState = requestCache(async (organizationId: string): Promise<SetupChecklistState> => {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: SETUP_CHECKLIST_SETTING_CODE } },
    select: { value: true, status: true },
  });
  return parseSetupChecklist(row?.status === "ACTIVE" ? row.value : null);
});

type Version = { effectiveFrom: Date; effectiveTo: Date | null };

/** The years, this one and next, that every kind of rate is filled in for. */
async function loadRates(organizationId: string, year: number): Promise<SetupFacts["rates"]> {
  const where = { organizationId, isActive: true };
  const select = { effectiveFrom: true, effectiveTo: true };
  const [paye, nis, health] = await Promise.all([
    prisma.payeTaxConfig.findMany({ where, select }),
    prisma.nisEarningsClass.findMany({ where, select, distinct: ["effectiveFrom"] }),
    prisma.healthSurchargeConfig.findMany({ where, select }),
  ]);
  const covers = (rows: Version[], of: number) => {
    const last = new Date(Date.UTC(of, 11, 31));
    return rows.some((row) => row.effectiveFrom <= last && (row.effectiveTo === null || row.effectiveTo >= last));
  };
  const kinds: [string, Version[]][] = [["PAYE", paye], ["NIS", nis], ["health surcharge", health]];
  const missing = kinds.filter(([, rows]) => !covers(rows, year)).map(([name]) => name);
  // PAYE is set afresh each year; one with no end date says nothing about next year.
  const nextIn = paye.some((row) => row.effectiveFrom.getUTCFullYear() === year + 1) && kinds.every(([, rows]) => covers(rows, year + 1));
  return { year, missing, years: missing.length > 0 ? [] : nextIn ? [year, year + 1] : [year] };
}

async function loadManagerGaps(people: number): Promise<number> {
  const chart = people > 0 ? await getOrganizationChart() : null;
  if (!chart) return 0;
  // The same rule as "No manager set" on the Organisation page.
  const gaps = new Set(
    buildOrganizationHierarchyHealth(chart).issues
      .filter((issue) => issue.kind === "MISSING_REPORTS_TO" || issue.kind === "BROKEN_REPORTS_TO")
      .map((issue) => issue.positionId),
  );
  const seated = new Set<string>();
  const without = new Set<string>();
  for (const position of flattenOrganizationPositions(chart).values()) {
    for (const holder of position.holders) {
      seated.add(holder.employeeId);
      if (gaps.has(position.id) && !holder.reportsToPositionId) without.add(holder.employeeId);
    }
  }
  return without.size + Math.max(0, people - seated.size);
}

/** Everything the list needs, for the signed-in person's own organisation. */
export async function getSetupChecklist(organizationId: string, viewerId: string): Promise<SetupChecklist> {
  const year = Number(todayIsoDate().slice(0, 4));
  const inYear = { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31)) };
  const peopleLoad = prisma.employee.count({
    where: { organizationId, isArchived: false, employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] }, ...staffOnlyEmployeeWhere() },
  });
  // Every new install comes with the Board and its three seats: not a sign that anything was set up.
  const ownDepartment = {
    organizationId,
    isActive: true,
    OR: [{ code: null }, { code: { not: "BOARD" } }],
  };
  const stateLoad = getSetupChecklistState(organizationId);
  const [state, organization, departments, positions, others, leaveTypes, holidays, people, withoutManager, rates, checkedBy, filing, ach, readiness, smtp, backup, theme] =
    await Promise.all([
      stateLoad,
      prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true, status: true } }),
      prisma.department.count({ where: ownDepartment }),
      prisma.position.count({ where: { isActive: true, department: ownDepartment } }),
      prisma.user.findMany({
        where: {
          organizationId,
          isActive: true,
          archivedAt: null,
          id: { not: viewerId },
          roles: {
            some: {
              ...effectiveUserRoleWhere(),
              role: { isActive: true, permissions: { some: { permission: { code: { in: PREPARES_OR_APPROVES } } } } },
            },
          },
        },
        orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
        select: { firstName: true, lastName: true },
      }),
      prisma.leaveType.count({ where: { organizationId, isActive: true } }),
      prisma.organizationHoliday.count({ where: { organizationId, isActive: true, OR: [{ holidayDate: inYear }, { isRecurring: true }] } }),
      peopleLoad,
      peopleLoad.then(loadManagerGaps),
      loadRates(organizationId, year),
      stateLoad.then(({ ratesChecked }) =>
        ratesChecked ? prisma.user.findFirst({ where: { id: ratesChecked.byUserId, organizationId }, select: { firstName: true, lastName: true } }) : null,
      ),
      getEmployerFiling(organizationId),
      loadAchExportSettings(organizationId),
      getPayrollReadiness({ includeFileCompleteness: false }),
      resolveSmtpConfiguration(organizationId),
      prisma.backupRun.findFirst({
        where: { kind: "BACKUP", status: { in: ["OK", "PARTIAL"] }, finishedAt: { not: null } },
        orderBy: { finishedAt: "desc" },
        select: { finishedAt: true, usbState: true, networkState: true },
      }),
      loadOrgTheme(organizationId),
    ]);
  const complete = employerFilingComplete(filing);
  const fullName = (user: { firstName: string; lastName: string }) => `${user.firstName} ${user.lastName}`.trim();

  return buildSetupChecklist(
    {
      organisationName: organization.status === "DRAFT" ? null : organization.name,
      departments,
      positions,
      otherApprovers: others.map(fullName),
      leaveTypes,
      holidays: { year, count: holidays },
      people,
      withoutManager,
      rates,
      ratesCheckedBy: state.ratesChecked
        ? { name: checkedBy ? fullName(checkedBy) : "someone who has left", on: formatDisplayDate(state.ratesChecked.at) }
        : null,
      filing: { bir: complete.td4, nis: complete.nis },
      salaryFileOn: ach.enabled,
      payReady: { ready: readiness.readyCount, total: readiness.rows.length },
      emailOn: smtp.enabled && Boolean(smtp.host),
      backup: backup?.finishedAt
        ? { on: formatDisplayDate(backup.finishedAt.toISOString()), offServer: backup.usbState === "ok" || backup.networkState === "ok" }
        : null,
      theme: theme.source === "default" ? null : theme.palette === "custom" ? "Your own colour" : getThemePalette(theme.palette).label,
    },
    state,
  );
}

/**
 * The card on Home: only for whoever sets the app up, and only until the
 * steps are done or a pay run has been posted. An organisation already
 * running payroll costs one small query.
 */
export async function getHomeSetup(organizationId: string, viewerId: string): Promise<{ done: number; total: number; next: string } | null> {
  const paid = await prisma.payRun.findFirst({
    where: { organizationId, status: { in: ["POSTED", "RECONCILED", "CLOSED"] } },
    select: { id: true },
  });
  if (paid) return null;
  const { done, total, next } = await getSetupChecklist(organizationId, viewerId);
  return next ? { done, total, next: next.title } : null;
}
