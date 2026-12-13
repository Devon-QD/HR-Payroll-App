import { prisma } from "@/lib/prisma";
import { findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";
import type {
  DirectoryCandidate,
  DirectorySeat,
  DirectoryUser,
  RoutingDirectory,
} from "@/src/modules/workflow/lib/engine-types";

export const DEFAULT_HR_CAPABILITY = "leave.manage";

const userSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  isActive: true,
} as const;

const holderEmployeeSelect = {
  id: true,
  firstName: true,
  lastName: true,
  employmentStatus: true,
  workforceCategory: true,
  user: { select: userSelect },
} as const;

type HolderEmployee = {
  id: string;
  firstName: string;
  lastName: string;
  employmentStatus: string;
  workforceCategory: string;
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    isActive: boolean;
  } | null;
};

function toCandidate(employee: HolderEmployee, isActing: boolean): DirectoryCandidate {
  const user = employee.user?.isActive ? employee.user : null;
  return {
    employeeId: employee.id,
    employeeName: `${employee.firstName} ${employee.lastName}`,
    employmentStatus: employee.employmentStatus,
    workforceCategory: employee.workforceCategory,
    isActing,
    userId: user?.id ?? null,
    userEmail: user?.email ?? null,
    userName: user ? `${user.firstName} ${user.lastName}` : null,
  };
}

function dayBounds(asOf: Date) {
  const start = new Date(
    Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate()),
  );
  return start;
}

/**
 * Org snapshot for routing one subject. Seat candidates are ordered exactly
 * like the legacy leave resolvers (current assignments acting-first then
 * newest; then employees cached on the seat), so the engine and the legacy
 * router see the same people.
 */
export async function loadRoutingDirectory(input: {
  organizationId: string;
  subjectEmployeeId: string;
  workflowKey: string;
  asOf?: Date;
  /** Extra capability pools the definition uses. */
  capabilityCodes?: string[];
  hrCapabilityCode?: string;
}): Promise<RoutingDirectory | null> {
  const asOf = input.asOf ?? new Date();
  const hrCapabilityCode = input.hrCapabilityCode ?? DEFAULT_HR_CAPABILITY;
  const today = dayBounds(asOf);

  // board-allowed: the routing subject by id; route-resolver refuses Board subjects
  const subject = await prisma.employee.findFirst({
    where: { id: input.subjectEmployeeId, organizationId: input.organizationId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      workforceCategory: true,
      positionId: true,
      user: { select: { id: true } },
      assignments: {
        where: { isCurrent: true, positionId: { not: null } },
        orderBy: [{ isActing: "desc" }, { startDate: "desc" }],
        take: 1,
        select: { positionId: true, reportsToPositionId: true },
      },
    },
  });
  if (!subject) return null;

  const codes = [
    ...new Set([hrCapabilityCode, ...(input.capabilityCodes ?? [])].filter(Boolean)),
  ];

  const [positions, users, personOverrides, backupRow, delegations, awayRequests, ...holders] =
    await Promise.all([
      // board-allowed: route-resolver drops Board holders itself (workforceCategory in holderEmployeeSelect) and explains why
      prisma.position.findMany({
        where: { department: { organizationId: input.organizationId } },
        select: {
          id: true,
          title: true,
          reportsToPositionId: true,
          headOfDepartmentPositionId: true,
          chartGroup: true,
          assignments: {
            where: { isCurrent: true },
            orderBy: [{ isActing: "desc" }, { startDate: "desc" }],
            select: { isActing: true, employee: { select: holderEmployeeSelect } },
          },
          employees: {
            where: {
              isArchived: false,
              employmentStatus: { in: ["ACTIVE", "ON_LEAVE", "SUSPENDED"] },
            },
            select: holderEmployeeSelect,
          },
        },
      }),
      // board-allowed: route-resolver skips Board-linked users itself (existing exclusion)
      prisma.user.findMany({
        where: { organizationId: input.organizationId },
        select: {
          ...userSelect,
          employee: {
            select: { id: true, workforceCategory: true, employmentStatus: true },
          },
        },
      }),
      prisma.workflowApproverOverride.findMany({
        where: {
          organizationId: input.organizationId,
          subjectEmployeeId: subject.id,
          revokedAt: null,
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.workflowBackupApprover.findFirst({
        where: {
          organizationId: input.organizationId,
          subjectEmployeeId: subject.id,
          revokedAt: null,
          // A person's backup covers every approval (leave, expense claims).
        },
        orderBy: { createdAt: "desc" },
        select: { backupUserId: true },
      }),
      prisma.workflowDelegation.findMany({
        // A scoped temporary authority (TAC-…) must never be read as general cover.
        where: { organizationId: input.organizationId, revokedAt: null, reference: null },
        orderBy: { createdAt: "desc" },
      }),
      // People away today (approved / received leave covering today).
      prisma.leaveRequest.findMany({
        where: {
          organizationId: input.organizationId,
          status: { in: ["APPROVED", "RECEIVED"] },
          startDate: { lte: today },
          endDate: { gte: today },
        },
        select: { employee: { select: { user: { select: { id: true } } } } },
      }),
      ...codes.map((code) => findUsersWithPermission(input.organizationId, code)),
    ]);

  const seatsById = new Map<string, DirectorySeat>();
  for (const position of positions) {
    const fromAssignments = position.assignments.map((a) =>
      toCandidate(a.employee as HolderEmployee, a.isActing),
    );
    const fromEmployees = position.employees
      .filter((e) => !fromAssignments.some((c) => c.employeeId === e.id))
      .map((e) => toCandidate(e as HolderEmployee, false));
    seatsById.set(position.id, {
      positionId: position.id,
      positionTitle: position.title,
      reportsToPositionId: position.reportsToPositionId,
      chartGroup: position.chartGroup,
      headOfDepartmentPositionId: position.headOfDepartmentPositionId,
      candidates: [...fromAssignments, ...fromEmployees],
    });
  }

  const usersById = new Map<string, DirectoryUser>(
    users.map((u) => [
      u.id,
      {
        userId: u.id,
        name: `${u.firstName} ${u.lastName}`,
        email: u.email,
        employeeId: u.employee?.id ?? null,
        workforceCategory: u.employee?.workforceCategory ?? null,
        employmentStatus: u.employee?.employmentStatus ?? null,
        isActive: u.isActive,
      },
    ]),
  );

  const unavailableUserIds = new Set<string>();
  for (const request of awayRequests) {
    const id = request.employee.user?.id;
    if (id) unavailableUserIds.add(id);
  }
  for (const user of usersById.values()) {
    if (user.employmentStatus === "ON_LEAVE") unavailableUserIds.add(user.userId);
  }

  const capabilityHolders = new Map<string, string[]>();
  codes.forEach((code, index) => {
    capabilityHolders.set(code, (holders[index] ?? []).map((h) => h.id));
  });

  const assignment = subject.assignments[0] ?? null;

  return {
    workflowKey: input.workflowKey,
    asOf,
    subject: {
      employeeId: subject.id,
      employeeName: `${subject.firstName} ${subject.lastName}`,
      workforceCategory: subject.workforceCategory,
      userId: subject.user?.id ?? null,
      positionId: assignment?.positionId ?? subject.positionId ?? null,
      assignmentReportsToPositionId: assignment?.reportsToPositionId ?? null,
    },
    seatsById,
    usersById,
    personOverrides: personOverrides.map((o) => ({
      id: o.id,
      approverUserId: o.approverUserId,
      workflowKey: o.workflowKey,
      effectiveFrom: o.effectiveFrom,
      effectiveTo: o.effectiveTo,
      revokedAt: o.revokedAt,
    })),
    subjectBackupUserId: backupRow?.backupUserId ?? null,
    delegations: delegations.map((d) => ({
      id: d.id,
      kind: d.kind,
      fromUserId: d.fromUserId,
      toUserId: d.toUserId,
      workflowKey: d.workflowKey,
      startsOn: d.startsOn,
      endsOn: d.endsOn,
      revokedAt: d.revokedAt,
    })),
    capabilityHolders,
    unavailableUserIds,
    hrCapabilityCode,
  };
}
