import { prisma } from "@/lib/prisma";
import { profileAmountSelect, toProfileAmount } from "@/src/modules/hr/data/get-leave-terms";
import type { AssignmentSpan, ProfileLeaveRow, ProfilePersonLeave } from "@/src/modules/hr/lib/employment-profile";
import type { ProfileAmount } from "@/src/modules/hr/lib/profile-amount";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";

function iso(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export type ProfileVersionRecord = {
  id: string;
  version: number;
  status: "DRAFT" | "ACTIVATED" | "DISCARDED";
  changeNote: string | null;
  effectiveFrom: string | null;
  activatedAt: string | null;
  activatedByName: string | null;
  leave: ProfileLeaveRow[];
  amounts: ProfileAmount[];
  /** Sources the whole version relies on, besides those on its days. */
  sources: { sourceId: string; clause: string | null }[];
};

export type ProfileListItem = {
  id: string;
  name: string;
  isArchived: boolean;
  versions: { id: string; version: number; status: ProfileVersionRecord["status"]; effectiveFrom: string | null }[];
  /** People under it today. */
  peopleNow: number;
};

export async function getEmploymentProfileList(organizationId: string, today: string): Promise<ProfileListItem[]> {
  const on = new Date(`${today}T00:00:00.000Z`);
  const rows = await prisma.employmentProfile.findMany({
    where: { organizationId },
    orderBy: [{ isArchived: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      isArchived: true,
      versions: { orderBy: { version: "desc" }, select: { id: true, version: true, status: true, effectiveFrom: true } },
      _count: { select: { assignments: { where: { startsOn: { lte: on }, OR: [{ endsOn: null }, { endsOn: { gte: on } }], employee: { isArchived: false } } } } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    isArchived: row.isArchived,
    versions: row.versions.map((version) => ({ ...version, effectiveFrom: version.effectiveFrom ? iso(version.effectiveFrom) : null })),
    peopleNow: row._count.assignments,
  }));
}

export type ProfileLeaveType = { id: string; name: string; code: string; isActive: boolean; requiresBalance: boolean; linkedLeaveType: { name: string } | null };

export async function getProfileLeaveTypes(organizationId: string): Promise<ProfileLeaveType[]> {
  return prisma.leaveType.findMany({
    where: { organizationId },
    orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, code: true, isActive: true, requiresBalance: true, linkedLeaveType: { select: { name: true } } },
  });
}

export type ProfileJobClass = { id: string; name: string };

/** Job classes an amount can be for: those in use, and any a version already names. */
export async function getProfileJobClasses(organizationId: string): Promise<ProfileJobClass[]> {
  return prisma.jobClassification.findMany({
    where: { organizationId, OR: [{ isActive: true }, { profileAmounts: { some: {} } }] },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}

export async function getEmploymentProfile(organizationId: string, id: string) {
  const row = await prisma.employmentProfile.findFirst({
    where: { id, organizationId },
    select: {
      id: true,
      name: true,
      description: true,
      isArchived: true,
      versions: {
        orderBy: { version: "desc" },
        select: {
          id: true,
          version: true,
          status: true,
          changeNote: true,
          effectiveFrom: true,
          activatedAt: true,
          activatedByUserId: true,
          leave: { orderBy: { sortOrder: "asc" }, select: { leaveTypeId: true, isOffered: true, displayName: true, helpText: true, sortOrder: true } },
          amounts: { orderBy: { sortOrder: "asc" }, select: profileAmountSelect },
          sourceLinks: { orderBy: { createdAt: "asc" }, select: { sourceId: true, clause: true } },
        },
      },
    },
  });
  if (!row) return null;
  const userIds = [...new Set(row.versions.flatMap((version) => (version.activatedByUserId ? [version.activatedByUserId] : [])))];
  const users = userIds.length > 0 ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, lastName: true } }) : [];
  const nameOf = new Map(users.map((user) => [user.id, `${user.firstName} ${user.lastName}`.trim()]));
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    isArchived: row.isArchived,
    versions: row.versions.map(
      ({ activatedByUserId, sourceLinks, ...version }): ProfileVersionRecord => ({
        ...version,
        amounts: version.amounts.map(toProfileAmount),
        sources: sourceLinks,
        effectiveFrom: version.effectiveFrom ? iso(version.effectiveFrom) : null,
        activatedAt: version.activatedAt?.toISOString() ?? null,
        activatedByName: activatedByUserId ? (nameOf.get(activatedByUserId) ?? null) : null,
      }),
    ),
  };
}

export type ProfilePerson = ProfilePersonLeave & {
  employeeNumber: string;
  assignments: (AssignmentSpan & { profileId: string; profileName: string; reason: string | null })[];
};

/** Staff with a live contract: the profile each is under, and the leave each holds. */
export async function getProfilePeople(organizationId: string, today: string): Promise<ProfilePerson[]> {
  const on = new Date(`${today}T00:00:00.000Z`);
  const staff = await prisma.employee.findMany({
    where: { organizationId, isArchived: false, ...staffOnlyEmployeeWhere(), contracts: { some: liveEmploymentContractWhere } },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      profileAssignments: {
        orderBy: { startsOn: "asc" },
        select: { id: true, profileId: true, startsOn: true, endsOn: true, reason: true, profile: { select: { name: true } } },
      },
      leaveBalances: {
        where: { supersededAt: null, contract: liveEmploymentContractWhere, cycleStart: { lte: on }, cycleEnd: { gte: on } },
        select: { leaveTypeId: true, availableBalance: true },
      },
      leaveRequests: {
        where: {
          endDate: { gte: on },
          status: { in: ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED", "APPROVED", "RECEIVED", "RETURNED"] },
        },
        select: { leaveTypeId: true },
      },
    },
  });
  return staff.map((person) => {
    const daysLeft: Record<string, number> = {};
    for (const row of person.leaveBalances) daysLeft[row.leaveTypeId] = (daysLeft[row.leaveTypeId] ?? 0) + Number(row.availableBalance);
    const openRequests: Record<string, number> = {};
    for (const row of person.leaveRequests) openRequests[row.leaveTypeId] = (openRequests[row.leaveTypeId] ?? 0) + 1;
    return {
      employeeId: person.id,
      employeeNumber: person.employeeNumber,
      name: `${person.preferredName || person.firstName} ${person.lastName}`.trim(),
      daysLeft,
      openRequests,
      assignments: person.profileAssignments.map((row) => ({
        id: row.id,
        profileId: row.profileId,
        profileName: row.profile.name,
        startsOn: iso(row.startsOn),
        endsOn: row.endsOn ? iso(row.endsOn) : null,
        reason: row.reason,
      })),
    };
  });
}
