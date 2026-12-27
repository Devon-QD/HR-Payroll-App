import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { dbOrDefault } from "@/src/lib/db-or-default";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";
import { DEFAULT_CONTEXTS, leaveTypeContexts } from "@/src/modules/governance/lib/contexts";
import { dayFrom, dayNumber, type ActingAppointment, type Authority, type ContextType, type Coverage, type OrgSnapshot, type Rule, type ScopeType } from "@/src/modules/governance/lib/model";
import { getGovernancePolicy } from "@/src/modules/governance/services/policy";

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Everything the resolvers need about one organisation, in a fixed number of
 * queries whatever its size. Never cached: authority is always read fresh.
 */
export async function loadOrgSnapshot(
  organizationId: string,
  options: { asOf?: Date; capabilityCodes?: string[]; db?: Db; /** Include ended rules and cover, for history views. */ history?: boolean } = {},
): Promise<OrgSnapshot> {
  const db = dbOrDefault(options.db);
  const asOf = options.asOf ?? new Date();
  const today = dayFrom(dayNumber(asOf));
  const codes = [...new Set(["leave.manage", ...(options.capabilityCodes ?? [])])];
  const ended = options.history ? {} : { endedAt: null };
  const revoked = options.history ? {} : { revokedAt: null };

  const [policy, positions, employees, users, departments, locations, types, rules, authorities, coverages, groups, overrides, backups, leave, roles, appointments, actingSeats, leaveTypes, profiles] = await Promise.all([
    getGovernancePolicy(organizationId, db),
    db.position.findMany({
      where: { department: { organizationId } },
      select: { id: true, title: true, code: true, departmentId: true, reportsToPositionId: true, headOfDepartmentPositionId: true, jobClassificationId: true, locationId: true, chartGroup: true, isActive: true, jobClassification: { select: { managementLevel: true } } },
    }),
    // board-allowed: the resolver refuses Board members itself and says why
    db.employee.findMany({
      where: { organizationId, deletedAt: null, isArchived: false },
      select: {
        id: true, firstName: true, lastName: true, employeeNumber: true, employmentStatus: true, employmentType: true, workforceCategory: true, positionId: true, departmentId: true,
        assignments: {
          where: { OR: [{ isCurrent: true }, { isSecondary: true, startDate: { lte: asOf }, OR: [{ endDate: null }, { endDate: { gte: today } }] }] },
          orderBy: [{ isCurrent: "desc" }, { isActing: "desc" }, { startDate: "desc" }],
          select: { positionId: true, departmentId: true, reportsToPositionId: true, isActing: true, isCurrent: true, isSecondary: true, startDate: true },
        },
        // Dates never overlap for one person, so there is at most one.
        profileAssignments: { where: { startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }] }, take: 1, select: { profileId: true } },
      },
    }),
    // board-allowed: the resolver refuses Board-linked users itself
    db.user.findMany({ where: { organizationId }, select: { id: true, firstName: true, lastName: true, email: true, isActive: true, employeeId: true } }),
    db.department.findMany({ where: { organizationId }, select: { id: true, name: true, parentId: true, managerPositionId: true } }),
    db.location.findMany({ where: { organizationId }, select: { id: true, name: true, parentId: true } }),
    db.relationshipType.findMany({ where: { organizationId }, orderBy: { sortOrder: "asc" } }),
    db.governanceRule.findMany({ where: { organizationId, ...ended } }),
    db.signingAuthority.findMany({ where: { organizationId, ...revoked }, orderBy: { reference: "asc" } }),
    db.workflowDelegation.findMany({ where: { organizationId, ...revoked }, orderBy: { createdAt: "desc" } }),
    db.authorityGroup.findMany({ where: { organizationId }, include: { members: { where: ended, orderBy: [{ isChair: "desc" }, { createdAt: "asc" }] } } }),
    db.workflowApproverOverride.findMany({ where: { organizationId, revokedAt: null }, orderBy: { createdAt: "desc" } }),
    db.workflowBackupApprover.findMany({ where: { organizationId, revokedAt: null }, orderBy: { createdAt: "asc" } }),
    db.leaveRequest.findMany({
      where: { organizationId, status: { in: ["APPROVED", "RECEIVED"] }, endDate: { gte: today } },
      select: { id: true, employeeId: true, startDate: true, endDate: true, returnConfirmedAt: true },
    }),
    db.userRole.findMany({
      where: { ...effectiveUserRoleWhere(), user: { organizationId, isActive: true }, role: { isActive: true, permissions: { some: { permission: { code: { in: codes }, isActive: true } } } } },
      select: { userId: true, role: { select: { permissions: { where: { permission: { code: { in: codes }, isActive: true } }, select: { permission: { select: { code: true } } } } } } },
    }),
    db.employeeJobChange.findMany({
      where: { organizationId, kind: "ACTING_APPOINTMENT", placement: "BESIDE", status: { in: ["APPROVED", "APPLIED"] }, ...(options.history ? {} : { OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }] }) },
      select: { id: true, employeeId: true, toPositionId: true, status: true, effectiveFrom: true, effectiveTo: true, appliedAssignmentId: true },
    }),
    db.employeeAssignment.findMany({
      where: { employee: { organizationId }, isSecondary: true, isActing: true, ...(options.history ? {} : { OR: [{ endDate: null }, { endDate: { gte: today } }] }) },
      select: { id: true, startDate: true, endDate: true },
    }),
    db.leaveType.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true, category: true, isActive: true } }),
    db.employmentProfile.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true, isArchived: true } }),
  ]);

  // An applied appointment lasts as long as its seat; an approved one is still to come.
  const seatDates = new Map(actingSeats.map((s) => [s.id, s]));
  const now = dayNumber(new Date());
  const acting = appointments.flatMap((a): ActingAppointment[] => {
    if (!a.toPositionId) return [];
    const base = { id: a.id, employeeId: a.employeeId, positionId: a.toPositionId };
    if (a.status === "APPROVED") return dayNumber(a.effectiveFrom) > now ? [{ ...base, from: a.effectiveFrom, to: a.effectiveTo }] : [];
    const seat = seatDates.get(a.appliedAssignmentId ?? "");
    return seat ? [{ ...base, from: seat.startDate, to: seat.endDate }] : [];
  });

  const userByEmployee = new Map(users.filter((u) => u.employeeId).map((u) => [u.employeeId!, u.id]));
  const holders = new Map<string, { id: string; rank: number; start: number }[]>();
  const snapshotEmployees: OrgSnapshot["employees"] = new Map();
  for (const e of employees) {
    const current = e.assignments.find((a) => a.isCurrent);
    const positionId = current?.positionId ?? e.positionId;
    const secondary = e.assignments.filter((a) => a.isSecondary && a.positionId);
    const seat = (id: string | null, rank: number, start = 0) => {
      if (!id) return;
      const list = holders.get(id) ?? [];
      if (!list.some((h) => h.id === e.id)) list.push({ id: e.id, rank, start });
      holders.set(id, list);
    };
    seat(positionId, current?.positionId ? (current.isActing ? 0 : 1) : 2, current?.startDate.getTime());
    for (const s of secondary) seat(s.positionId, 3, s.startDate.getTime());
    snapshotEmployees.set(e.id, {
      id: e.id,
      name: `${e.firstName} ${e.lastName}`,
      number: e.employeeNumber,
      status: e.employmentStatus,
      isBoard: e.workforceCategory === "BOARD",
      userId: userByEmployee.get(e.id) ?? null,
      positionId: positionId ?? null,
      departmentId: current?.departmentId ?? e.departmentId,
      reportsToPositionId: current?.reportsToPositionId ?? null,
      isActing: current?.isActing ?? false,
      secondaryPositionIds: secondary.map((s) => s.positionId!),
      actingPositionIds: secondary.filter((s) => s.isActing).map((s) => s.positionId!),
      employmentType: e.employmentType,
      profileId: e.profileAssignments[0]?.profileId ?? null,
    });
  }

  const capabilityHolders = new Map<string, string[]>(codes.map((c) => [c, []]));
  for (const row of roles) {
    for (const p of row.role.permissions) {
      const list = capabilityHolders.get(p.permission.code)!;
      if (!list.includes(row.userId)) list.push(row.userId);
    }
  }
  const number = (v: Prisma.Decimal | null) => (v == null ? null : Number(v));

  return {
    organizationId,
    policy,
    positions: new Map(positions.map((p) => [p.id, {
      id: p.id,
      title: p.title,
      code: p.code,
      departmentId: p.departmentId,
      reportsToPositionId: p.reportsToPositionId,
      headPositionId: p.headOfDepartmentPositionId,
      classificationId: p.jobClassificationId,
      managementLevel: p.jobClassification?.managementLevel ?? null,
      locationId: p.locationId,
      isGovernance: p.chartGroup === "GOVERNANCE",
      isActive: p.isActive,
      holderIds: (holders.get(p.id) ?? []).sort((a, b) => a.rank - b.rank || b.start - a.start || a.id.localeCompare(b.id)).map((h) => h.id),
    }])),
    employees: snapshotEmployees,
    profiles: new Map(profiles.map((p) => [p.id, p])),
    users: new Map(users.map((u) => [u.id, { id: u.id, name: `${u.firstName} ${u.lastName}`, email: u.email, isActive: u.isActive, employeeId: u.employeeId }])),
    departments: new Map(departments.map((x) => [x.id, x])),
    locations: new Map(locations.map((x) => [x.id, x])),
    contexts: new Map([
      ...[...DEFAULT_CONTEXTS, ...types.filter((t) => t.isActive)].map((t): ContextType => ({ code: t.code, name: t.name, parentCode: t.parentCode })),
      ...leaveTypeContexts(leaveTypes),
    ].map((c) => [c.code, c])),
    rules: rules.map((r) => ({ ...r, kind: r.kind as Rule["kind"], scopeType: r.scopeType as ScopeType })),
    authorities: authorities.map((a) => ({ ...a, holderType: a.holderType as Authority["holderType"], maxDays: number(a.maxDays), maxAmount: number(a.maxAmount) })),
    coverages: coverages.map((c): Coverage => ({ ...c, maxDays: number(c.maxDays), maxAmount: number(c.maxAmount) })),
    groups: new Map(groups.map((g) => [g.id, { id: g.id, name: g.name, isActive: g.isActive, members: g.members.map((m) => ({ positionId: m.positionId, userId: m.userId, from: m.effectiveFrom, to: m.effectiveTo, endedAt: m.endedAt })) }])),
    personOverrides: overrides.map((o) => ({ employeeId: o.subjectEmployeeId, userId: o.approverUserId, workflowKey: o.workflowKey, from: o.effectiveFrom, to: o.effectiveTo })),
    backups: new Map(backups.map((b) => [b.subjectEmployeeId, b.backupUserId])),
    acting,
    absences: leave
      // Back at work early: the rest of the leave no longer counts as away.
      .map((l) => ({ employeeId: l.employeeId, from: l.startDate, to: l.returnConfirmedAt && l.returnConfirmedAt < l.endDate ? dayFrom(dayNumber(l.returnConfirmedAt) - 1) : l.endDate, requestId: l.id }))
      .filter((a) => a.to >= a.from),
    capabilityHolders,
  };
}
