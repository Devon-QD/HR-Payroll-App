import { prisma } from "@/lib/prisma";
import { getEmployeeReadiness } from "@/src/core/lifecycle/get-employee-readiness";
import { todayIsoDate } from "@/src/lib/today";
import { PAYROLL_SETUP_CAPABILITIES } from "@/src/modules/auth/lib/capability-check";
import { missingEmployeeDetails, type MissingDetailsInput } from "@/src/modules/hr/lib/employee-overview-facts";
import { getProbationWarningDays } from "@/src/modules/hr/data/probation-warning";
import { personToDos } from "@/src/modules/hr/lib/person-to-do";
import { hasLeft } from "@/src/modules/hr/lib/registration";

type Viewer = { canAny: (...codes: string[]) => boolean };

const CASE = { orderBy: { openedAt: "desc" }, select: { tasks: { select: { status: true, requirementKeys: true } } } } as const;

/**
 * The one list of what is left for a person, for HR. The caller has checked
 * people.manage. Null when they have left, or are not staff here.
 */
export async function getPersonToDos(
  organizationId: string,
  employee: MissingDetailsInput & { id: string; employmentStatus: string },
  viewer: Viewer,
) {
  const open = { organizationId, employeeId: employee.id };
  const [readiness, onboarding, offboarding, warningDays] = await Promise.all([
    getEmployeeReadiness(organizationId, employee.id),
    prisma.employeeOnboardingCase.findMany({ ...CASE, where: { ...open, status: { in: ["OPEN", "READY"] } } }),
    prisma.employeeOffboardingCase.findMany({ ...CASE, where: { ...open, status: { in: ["OPEN", "CLEARED"] } } }),
    getProbationWarningDays(organizationId),
  ]);
  if (!readiness || (!readiness.leaving && hasLeft(employee.employmentStatus))) return null;
  return personToDos({
    employeeId: employee.id,
    today: todayIsoDate(),
    leaving: readiness.leaving,
    facts: readiness.facts,
    missingDetails: missingEmployeeDetails(employee),
    warningDays,
    openCases: [
      ...onboarding.map((row) => ({ kind: "onboarding" as const, tasks: row.tasks })),
      ...offboarding.map((row) => ({ kind: "offboarding" as const, tasks: row.tasks })),
    ],
    canOpen: (href) =>
      href.startsWith("/payroll/") ? viewer.canAny(...PAYROLL_SETUP_CAPABILITIES)
      : href.startsWith("/administration/") ? viewer.canAny("administration.view")
      : true,
  });
}
