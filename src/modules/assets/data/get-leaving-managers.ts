import "server-only";

import { prisma } from "@/lib/prisma";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { expandDepartmentIds } from "@/src/modules/assets/authz/asset-scope";
import { activeGrantWhere } from "@/src/modules/assets/authz/get-asset-access";
import { usersInDepartments } from "@/src/modules/assets/data/asset-audience";
import { simpleRegisterGrant } from "@/src/modules/assets/lib/asset-registers";
import { everyManagerLeaving } from "@/src/modules/assets/lib/register-cover";
import { staffOnlyUserWhere } from "@/src/modules/hr/lib/staff-only";

/** Registers whose every manager has a last day set: register id → who, and the last day anyone is there. */
export async function getLeavingManagers(access: AssetAccess): Promise<Map<string, { names: string[]; lastDay: string }>> {
  const { organizationId, groups: index } = access;
  const cases = await prisma.employeeOffboardingCase.findMany({
    where: { organizationId, status: { in: ["OPEN", "CLEARED"] }, lastWorkingDate: { not: null }, employee: { user: { is: { isActive: true } } } },
    select: { lastWorkingDate: true, employee: { select: { user: { select: { id: true } } } } },
  });
  const out = new Map<string, { names: string[]; lastDay: string }>();
  if (cases.length === 0) return out;
  const lastDays = new Map(cases.flatMap((c) => (c.employee.user ? [[c.employee.user.id, c.lastWorkingDate!.toISOString().slice(0, 10)] as const] : [])));

  const grants = await prisma.assetAccessGrant.findMany({
    where: { organizationId, ...activeGrantWhere(new Date()), AND: [{ OR: [{ userId: { not: null } }, { subjectDepartmentId: { not: null } }] }] },
    select: {
      userId: true,
      subjectDepartmentId: true,
      actions: true,
      organisationWide: true,
      categoryCodes: true,
      locationIds: true,
      managementGroupIds: true,
      departmentIds: true,
      effectiveUntil: true,
      delegatedFromGrantId: true,
    },
  });
  // Cover ends by itself, so only lasting access counts.
  const managing = grants.flatMap((grant) => {
    const simple = simpleRegisterGrant({ ...grant, subjectKind: grant.userId ? "user" : "department" });
    return simple?.level === "MANAGE" ? [{ ...grant, groupId: simple.groupId }] : [];
  });
  const within = (departmentId: string) => expandDepartmentIds([departmentId], index);
  const [named, inDepartments] = await Promise.all([
    prisma.user.findMany({
      where: { organizationId, isActive: true, id: { in: managing.flatMap((g) => g.userId ?? []) }, ...staffOnlyUserWhere() },
      select: { id: true, firstName: true, lastName: true },
    }),
    usersInDepartments(organizationId, managing.flatMap((g) => (g.subjectDepartmentId ? within(g.subjectDepartmentId) : []))),
  ]);
  const byRegister = new Map<string, Map<string, { name: string; lastDay: string | null }>>();
  for (const grant of managing) {
    const departments = grant.subjectDepartmentId ? new Set(within(grant.subjectDepartmentId)) : null;
    const people = departments ? inDepartments.filter((user) => user.departmentId !== null && departments.has(user.departmentId)) : named.filter((user) => user.id === grant.userId);
    const managers = byRegister.get(grant.groupId) ?? new Map();
    for (const user of people) managers.set(user.id, { name: `${user.firstName} ${user.lastName}`.trim(), lastDay: lastDays.get(user.id) ?? null });
    byRegister.set(grant.groupId, managers);
  }
  for (const [id, managers] of byRegister) {
    const leaving = everyManagerLeaving([...managers.values()]);
    if (leaving) out.set(id, leaving);
  }
  return out;
}
