import { prisma } from "@/lib/prisma";

/**
 * What "Correct this position" and "Remove — added in error" need for one
 * person: their current position (or, with none, the most recent one), the
 * one before it, and anything that would stop the removal.
 *
 * Extra positions held beside the main one are not here: they have their own
 * end / remove controls.
 */
export type AssignmentCorrection = {
  assignment: {
    id: string;
    updatedAt: string;
    departmentId: string;
    departmentName: string;
    positionId: string | null;
    positionTitle: string | null;
    reportsToPositionId: string | null;
    startDate: string;
    endDate: string | null;
    isCurrent: boolean;
  };
  /** The position they go back to if this one is removed. */
  previous: {
    label: string;
    startDate: string;
    /** It was closed by this one, so removing this one reopens it. */
    reopens: boolean;
  } | null;
  /** Earliest allowed start date (hire date, or the day after the previous start). */
  earliestStart: string;
  removal: { allowed: boolean; reasons: string[] };
  positions: Array<{ id: string; label: string; departmentId: string }>;
  departments: Array<{ id: string; name: string }>;
};

function day(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function isDayBefore(earlier: Date | null, later: Date): boolean {
  if (!earlier) return false;
  const expected = new Date(later);
  expected.setUTCDate(expected.getUTCDate() - 1);
  return day(earlier) === day(expected);
}

export async function getAssignmentCorrection(
  organizationId: string,
  employeeId: string,
): Promise<AssignmentCorrection | null> {
  // board-allowed: one named person's own record, opened from their profile
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId },
    select: { id: true, hireDate: true, user: { select: { id: true } } },
  });
  if (!employee) return null;

  const rows = await prisma.employeeAssignment.findMany({
    where: { employeeId, isSecondary: false },
    orderBy: [{ isCurrent: "desc" }, { startDate: "desc" }],
    take: 1,
    select: {
      id: true,
      updatedAt: true,
      departmentId: true,
      positionId: true,
      reportsToPositionId: true,
      startDate: true,
      endDate: true,
      isCurrent: true,
      department: { select: { name: true } },
      position: { select: { title: true } },
    },
  });
  const target = rows[0];
  if (!target) return null;

  const previousRow = await prisma.employeeAssignment.findFirst({
    where: {
      employeeId,
      isSecondary: false,
      id: { not: target.id },
      startDate: { lt: target.startDate },
    },
    orderBy: { startDate: "desc" },
    select: {
      startDate: true,
      endDate: true,
      department: { select: { name: true } },
      position: { select: { title: true } },
    },
  });

  const reasons: string[] = [];
  if (!target.isCurrent) {
    reasons.push("Only a current position can be removed. Correct this one instead.");
  } else {
    const [appraisals, appliedChange, decisions, acknowledgements] = await Promise.all([
      prisma.performanceAppraisal.count({ where: { assignmentId: target.id } }),
      prisma.employeeJobChange.findFirst({
        where: { appliedAssignmentId: target.id, status: "APPLIED" },
        select: { id: true },
      }),
      target.positionId && employee.user
        ? prisma.leaveApprovalStep.count({
            where: {
              approverPositionId: target.positionId,
              approverUserId: employee.user.id,
              decidedAt: { gte: target.startDate },
              status: { in: ["APPROVED", "REJECTED"] },
            },
          })
        : Promise.resolve(0),
      target.positionId
        ? prisma.leaveRequestAcknowledgement.count({
            where: {
              positionId: target.positionId,
              acknowledgerEmployeeId: employeeId,
              acknowledgedAt: { gte: target.startDate },
            },
          })
        : Promise.resolve(0),
    ]);
    if (appraisals > 0) {
      reasons.push(`${plural(appraisals, "appraisal is", "appraisals are")} linked to it.`);
    }
    if (appliedChange) {
      reasons.push("It was made by an approved position change, so it stays on file. Correct it instead.");
    }
    if (decisions + acknowledgements > 0) {
      reasons.push(
        `They have already decided or signed ${plural(decisions + acknowledgements, "leave request", "leave requests")} in this position.`,
      );
    }
  }

  const [positions, departments] = await Promise.all([
    prisma.position.findMany({
      where: {
        department: { organizationId },
        OR: [{ isActive: true }, ...(target.positionId ? [{ id: target.positionId }] : [])],
      },
      orderBy: [{ department: { name: "asc" } }, { title: "asc" }],
      select: { id: true, title: true, code: true, departmentId: true, department: { select: { name: true } } },
    }),
    prisma.department.findMany({
      where: { organizationId, OR: [{ isActive: true }, { id: target.departmentId }] },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  const earliest = previousRow
    ? (() => {
        const next = new Date(previousRow.startDate);
        next.setUTCDate(next.getUTCDate() + 1);
        return next > employee.hireDate ? next : employee.hireDate;
      })()
    : employee.hireDate;

  return {
    assignment: {
      id: target.id,
      updatedAt: target.updatedAt.toISOString(),
      departmentId: target.departmentId,
      departmentName: target.department.name,
      positionId: target.positionId,
      positionTitle: target.position?.title ?? null,
      reportsToPositionId: target.reportsToPositionId,
      startDate: day(target.startDate),
      endDate: target.endDate ? day(target.endDate) : null,
      isCurrent: target.isCurrent,
    },
    previous: previousRow
      ? {
          label: previousRow.position?.title
            ? `${previousRow.position.title} · ${previousRow.department.name}`
            : previousRow.department.name,
          startDate: day(previousRow.startDate),
          reopens: isDayBefore(previousRow.endDate, target.startDate),
        }
      : null,
    earliestStart: day(earliest),
    removal: { allowed: reasons.length === 0, reasons },
    positions: positions.map((position) => ({
      id: position.id,
      label: `${position.title}${position.code ? ` (${position.code})` : ""} · ${position.department.name}`,
      departmentId: position.departmentId,
    })),
    departments,
  };
}
