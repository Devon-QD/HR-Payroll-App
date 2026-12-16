import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { CURRENT_EMPLOYMENT_STATUSES } from "@/src/modules/hr/data/get-employees";
import { getLifecycleOverviewFor } from "@/src/modules/hr/data/get-lifecycle-overview-page";
import { CONTRACT_ENDING_SOON_DAYS } from "@/src/modules/hr/lib/directory-dates";
import { buildPeopleAttention, type PeopleAttention } from "@/src/modules/hr/lib/people-attention";
import { addDays } from "@/src/modules/hr/lib/probation-plan";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";

/**
 * What needs HR's attention, per current staff member: the Joining and
 * leaving list's open items plus contracts ending within 90 days. HR only;
 * the caller checks.
 */
export async function getPeopleAttention(viewer: UserCapabilities): Promise<PeopleAttention> {
  const organizationId = await requireSessionOrganizationId();
  const today = todayIsoDate();
  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  const [overview, contracts, listed] = await Promise.all([
    getLifecycleOverviewFor(viewer, organizationId),
    prisma.employmentContract.findMany({
      where: {
        ...liveEmploymentContractWhere,
        endDate: { gte: day(today), lte: day(addDays(today, CONTRACT_ENDING_SOON_DAYS)) },
        employee: { organizationId, isArchived: false },
      },
      select: { id: true, employeeId: true, endDate: true },
    }),
    prisma.employee.findMany({
      where: {
        organizationId,
        isArchived: false,
        ...staffOnlyEmployeeWhere(),
        employmentStatus: { in: [...CURRENT_EMPLOYMENT_STATUSES] },
      },
      select: { id: true },
    }),
  ]);

  return buildPeopleAttention(
    overview,
    contracts.flatMap((contract) =>
      contract.endDate
        ? [{ employeeId: contract.employeeId, contractId: contract.id, endDate: contract.endDate.toISOString().slice(0, 10) }]
        : [],
    ),
    new Set(listed.map((employee) => employee.id)),
    (iso) => formatDisplayDate(iso),
  );
}
