import "server-only";

import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

/** The employee, only when they belong to the signed-in user's organisation. */
export async function getScopedEmployee(employeeId: string) {
  const [organizationId, employee] = await Promise.all([
    getSessionOrganizationId(),
    prisma.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, organizationId: true, firstName: true, lastName: true, employeeNumber: true },
    }),
  ]);
  if (!employee || !organizationId || employee.organizationId !== organizationId) return null;
  return employee;
}
