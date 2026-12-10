import "server-only";

import { prisma } from "@/lib/prisma";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

/** A colleague who can cover while someone is on leave. */
export type LeaveCoverOption = {
  id: string;
  name: string;
  departmentName: string | null;
  /** Same department as the person going on leave: listed first. */
  sameDepartment: boolean;
};

/** Current employment; combined with staffOnlyEmployeeWhere() at each query. */
const CURRENT_EMPLOYMENT = {
  isArchived: false,
  employmentStatus: { in: ["ACTIVE" as const, "ON_LEAVE" as const] },
};

/** Current staff who could cover for `employeeId`, their own department first. */
export async function getLeaveCoverOptions(input: {
  organizationId: string;
  employeeId: string;
}): Promise<LeaveCoverOption[]> {
  const [self, staff] = await Promise.all([
    prisma.employee.findFirst({
      where: { id: input.employeeId, organizationId: input.organizationId, ...staffOnlyEmployeeWhere() },
      select: { departmentId: true },
    }),
    prisma.employee.findMany({
      where: {
        organizationId: input.organizationId,
        id: { not: input.employeeId },
        ...CURRENT_EMPLOYMENT,
        ...staffOnlyEmployeeWhere(),
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      take: 2000,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        departmentId: true,
        department: { select: { name: true } },
      },
    }),
  ]);

  const options = staff.map((e) => ({
    id: e.id,
    name: `${e.firstName} ${e.lastName}`.trim(),
    departmentName: e.department?.name ?? null,
    sameDepartment: Boolean(self?.departmentId) && e.departmentId === self?.departmentId,
  }));
  return [...options.filter((o) => o.sameDepartment), ...options.filter((o) => !o.sameDepartment)];
}

/**
 * Check a chosen cover. Empty means "no one" (null). It must be a current
 * staff member of the same organisation and not the person on leave.
 */
export async function resolveLeaveCover(input: {
  organizationId: string;
  employeeId: string;
  coverEmployeeId: string | null;
}): Promise<{ ok: true; coverEmployeeId: string | null } | { ok: false; message: string }> {
  if (!input.coverEmployeeId) return { ok: true, coverEmployeeId: null };
  if (input.coverEmployeeId === input.employeeId) {
    return { ok: false, message: "Choose someone else to cover; it can't be the person on leave." };
  }
  const found = await prisma.employee.count({
    where: {
      id: input.coverEmployeeId,
      organizationId: input.organizationId,
      ...CURRENT_EMPLOYMENT,
      ...staffOnlyEmployeeWhere(),
    },
  });
  if (found === 0) {
    return { ok: false, message: "Choose a current colleague from the list to cover." };
  }
  return { ok: true, coverEmployeeId: input.coverEmployeeId };
}
