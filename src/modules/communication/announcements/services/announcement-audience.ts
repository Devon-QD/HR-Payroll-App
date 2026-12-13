import { prisma } from "@/lib/prisma";
import {
  type AudienceCandidate,
  type AudienceKind,
  resolveAudience,
} from "@/src/modules/communication/announcements/lib/announcement-rules";

/**
 * Every signed-in account of the organisation, with what the audience rules
 * need. Board members are loaded too, so the pure rules can exclude them
 * explicitly (and tests can prove it).
 */
export async function loadAudienceCandidates(organizationId: string): Promise<AudienceCandidate[]> {
  const [users, locations] = await Promise.all([
    prisma.user.findMany({
      where: { organizationId, archivedAt: null },
      select: {
        id: true,
        isActive: true,
        employeeId: true,
        employee: {
          select: {
            workforceCategory: true,
            employmentStatus: true,
            isArchived: true,
            departmentId: true,
            positionId: true,
          },
        },
        roles: { where: { status: "ACTIVE" }, select: { roleId: true } },
      },
    }),
    prisma.employeeWorkLocation.findMany({
      where: { organizationId },
      select: { employeeId: true, locationId: true },
    }),
  ]);
  const locationOf = new Map(locations.map((l) => [l.employeeId, l.locationId]));

  return users.map((u) => ({
    userId: u.id,
    isActive: u.isActive,
    employeeId: u.employeeId,
    workforceCategory: u.employee?.workforceCategory ?? null,
    employmentStatus: u.employee?.employmentStatus ?? null,
    isArchived: u.employee?.isArchived ?? false,
    departmentId: u.employee?.departmentId ?? null,
    locationId: u.employeeId ? (locationOf.get(u.employeeId) ?? null) : null,
    positionId: u.employee?.positionId ?? null,
    roleIds: u.roles.map((r) => r.roleId),
  }));
}

export async function resolveAnnouncementAudience(input: {
  organizationId: string;
  kind: AudienceKind;
  ids: readonly string[];
}): Promise<AudienceCandidate[]> {
  const candidates = await loadAudienceCandidates(input.organizationId);
  return resolveAudience(candidates, input.kind, input.ids);
}

/** Options for the audience picker (Board department and roles hidden). */
export async function loadAudienceOptions(organizationId: string) {
  const [departments, locations, roles, candidates] = await Promise.all([
    prisma.department.findMany({
      where: { organizationId, isActive: true, NOT: { code: "BOARD" } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.location.findMany({
      where: { organizationId, status: "ACTIVE" },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.role.findMany({
      where: { organizationId, isActive: true },
      select: { id: true, name: true, code: true },
      orderBy: { name: "asc" },
    }),
    loadAudienceCandidates(organizationId),
  ]);
  const count = (kind: AudienceKind, id: string) => resolveAudience(candidates, kind, [id]).length;
  return {
    allCount: resolveAudience(candidates, "ALL", []).length,
    departments: departments.map((d) => ({ id: d.id, label: d.name, count: count("DEPARTMENT", d.id) })),
    locations: locations.map((l) => ({ id: l.id, label: l.name, count: count("LOCATION", l.id) })),
    roles: roles
      .filter((r) => !/BOARD/i.test(r.code))
      .map((r) => ({ id: r.id, label: r.name, count: count("ROLE", r.id) })),
    candidates,
  };
}

export type AudienceOptions = Omit<Awaited<ReturnType<typeof loadAudienceOptions>>, "candidates">;
