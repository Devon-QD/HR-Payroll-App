import { prisma } from "@/lib/prisma";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { authoritiesOf } from "@/src/modules/governance/lib/authority";
import { inDates } from "@/src/modules/governance/lib/model";

export type PersonAccess = { key: string; employeeId: string | null; name: string; number: string | null; hasUser: boolean; canSignIn: boolean; position: string | null; extra: string[]; roles: string[]; authorities: string[] };

export async function listPeopleAccess(organizationId: string): Promise<PersonAccess[]> {
  const [org, roles] = await Promise.all([
    loadOrgSnapshot(organizationId),
    prisma.userRole.findMany({ where: { ...effectiveUserRoleWhere(), user: { organizationId }, role: { isActive: true } }, select: { userId: true, role: { select: { name: true } } } }),
  ]);
  const now = new Date();
  const seat = (id: string | null) => { const p = org.positions.get(id ?? ""); return p ? `${p.title}${p.code ? ` (${p.code})` : ""}` : null; };
  const byUser = (id: string | null) => ({
    roles: [...new Set(roles.filter((r) => r.userId === id).map((r) => r.role.name))].sort(),
    authorities: id ? [...authoritiesOf(org, id, now).map((a) => `${a.name} (${a.reference})`), ...org.acting.filter((x) => org.users.get(id)?.employeeId === x.employeeId && inDates(now, x.from, x.to)).flatMap((x) => org.authorities.filter((a) => a.holderType === "ACTING" && a.holderId === x.id).map((a) => `Acting ${seat(x.positionId) ?? "in a position"}: ${a.name} (${a.reference})`)), ...org.coverages.filter((c) => c.kind === "DELEGATION" && c.toUserId === id && c.reference && c.startsOn <= now && (!c.endsOn || c.endsOn.getTime() + 86_400_000 > now.getTime())).map((c) => `For ${org.users.get(c.fromUserId)?.name ?? "an officer"} (${c.reference})`)] : [],
  });
  const employees = [...org.employees.values()].filter((e) => ["ACTIVE", "ON_LEAVE"].includes(e.status)).map((e): PersonAccess => ({ key: e.id, employeeId: e.id, name: e.name, number: e.number, hasUser: e.userId != null, canSignIn: org.users.get(e.userId ?? "")?.isActive ?? false, position: seat(e.positionId), extra: e.secondaryPositionIds.flatMap((id) => seat(id) ?? []), ...byUser(e.userId) }));
  const others = [...org.users.values()].filter((u) => !u.employeeId).map((u): PersonAccess => ({ key: u.id, employeeId: null, name: u.name, number: null, hasUser: true, canSignIn: u.isActive, position: null, extra: [], ...byUser(u.id) }));
  return [...employees, ...others].sort((a, b) => a.name.localeCompare(b.name));
}
