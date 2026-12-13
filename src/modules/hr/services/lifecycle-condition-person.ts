import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { ConditionPerson } from "@/src/modules/hr/lib/lifecycle-task-conditions";

/** What a condition looks at. The place is their own, or their position's. */
export async function conditionPerson(client: Prisma.TransactionClient | typeof prisma, employeeId: string): Promise<ConditionPerson> {
  const [employee, own] = await Promise.all([
    // board-allowed: one person, already chosen; Board members never get a case
    client.employee.findUnique({ where: { id: employeeId }, select: { employmentType: true, departmentId: true, positionId: true, position: { select: { locationId: true } } } }),
    client.employeeWorkLocation.findUnique({ where: { employeeId }, select: { locationId: true } }),
  ]);
  return { employmentType: employee?.employmentType ?? null, departmentId: employee?.departmentId ?? null, positionId: employee?.positionId ?? null, locationId: own?.locationId ?? employee?.position?.locationId ?? null };
}
