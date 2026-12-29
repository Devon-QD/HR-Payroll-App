import "server-only";

import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { isBoardHolder } from "@/src/modules/assets/lib/asset-holder";
import { assetDisplayName } from "@/src/modules/assets/lib/employee-assigned-asset";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import { peopleHolding, type PersonHolding } from "@/src/modules/assets/lib/people-holding";

/** Everyone who has equipment the viewer may see, staff and Board. */
export async function getPeopleHolding(access: AssetAccess): Promise<PersonHolding[]> {
  const today = todayIsoDate();
  const assets = await prisma.asset.findMany({
    where: { AND: [{ organizationId: access.organizationId, archivedAt: null, assignedEmployeeId: { not: null } }, access.where("view")] },
    select: {
      id: true, assetNumber: true, manufacturer: true, modelName: true,
      assignedEmployee: { select: { id: true, firstName: true, lastName: true, preferredName: true, workforceCategory: true, department: { select: { name: true } } } },
      assignments: { where: { returnedAt: null }, take: 1, select: { expectedReturnAt: true } },
    },
  });
  return peopleHolding(
    assets.flatMap((asset) => {
      const person = asset.assignedEmployee;
      if (!person) return [];
      const board = isBoardHolder(person);
      const due = asset.assignments[0]?.expectedReturnAt?.toISOString().slice(0, 10);
      return [{ id: asset.id, name: assetDisplayName(asset), number: asset.assetNumber, overdue: Boolean(due && due < today), person: { id: person.id, name: employeeDisplayName(person), department: board ? null : (person.department?.name ?? null), board } }];
    }),
  );
}
