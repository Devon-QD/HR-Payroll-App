import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { STARTER_CASE_STATUSES } from "@/src/modules/assets/lib/set-aside";

const who = (e: { firstName: string; lastName: string; preferredName: string | null }) => `${e.preferredName?.trim() || e.firstName} ${e.lastName}`.trim();
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export type StarterOption = { id: string; name: string; startsOn: string | null };

/** People with an open joining case, earliest start first. */
export async function listStarters(organizationId: string): Promise<StarterOption[]> {
  const cases = await prisma.employeeOnboardingCase.findMany({
    where: { organizationId, status: { in: [...STARTER_CASE_STATUSES] } },
    select: { confirmedStartDate: true, proposedStartDate: true, employee: { select: { id: true, firstName: true, lastName: true, preferredName: true } } },
    take: 200,
  });
  const byPerson = new Map<string, StarterOption>();
  for (const c of cases) {
    const startsOn = day(c.confirmedStartDate ?? c.proposedStartDate);
    if (!byPerson.has(c.employee.id)) byPerson.set(c.employee.id, { id: c.employee.id, name: who(c.employee), startsOn });
  }
  return [...byPerson.values()].sort((a, b) => (a.startsOn ?? "9999").localeCompare(b.startsOn ?? "9999") || a.name.localeCompare(b.name));
}

export type AssetSetAside = { employeeId: string; name: string; at: Date | null; by: string | null } | null;

export async function getAssetSetAside(organizationId: string, assetId: string): Promise<AssetSetAside> {
  const a = await prisma.asset.findFirst({
    where: { id: assetId, organizationId },
    select: { setAsideForEmployeeId: true, setAsideAt: true, setAsideByUserId: true, setAsideFor: { select: { firstName: true, lastName: true, preferredName: true } } },
  });
  if (!a?.setAsideForEmployeeId || !a.setAsideFor) return null;
  const by = a.setAsideByUserId ? await prisma.user.findUnique({ where: { id: a.setAsideByUserId }, select: { firstName: true, lastName: true } }) : null;
  return { employeeId: a.setAsideForEmployeeId, name: who(a.setAsideFor), at: a.setAsideAt, by: by ? `${by.firstName} ${by.lastName}` : null };
}

export type KeptForPerson = { id: string; assetNumber: string; label: string; status: string };

/** What is set aside for one person (their joining tab). */
export async function listSetAsideFor(organizationId: string, employeeId: string, scope: Prisma.AssetWhereInput = {}): Promise<KeptForPerson[]> {
  const rows = await prisma.asset.findMany({
    where: { AND: [{ organizationId, setAsideForEmployeeId: employeeId, archivedAt: null }, scope] },
    orderBy: { assetNumber: "asc" },
    select: { id: true, assetNumber: true, manufacturer: true, modelName: true, description: true, status: true },
  });
  return rows.map((r) => ({ id: r.id, assetNumber: r.assetNumber, label: [r.manufacturer, r.modelName].filter(Boolean).join(" ") || r.description || "Asset", status: r.status }));
}
