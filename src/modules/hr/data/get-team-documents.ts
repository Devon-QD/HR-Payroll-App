import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export type DirectReportSummary = {
  employeeId: string;
  employeeNumber: string;
  displayName: string;
  departmentName: string | null;
  positionTitle: string | null;
  managerVisibleLetterCount: number;
};

type SupervisorHolder = {
  isActing: boolean;
  employeeId: string;
  hasActiveUser: boolean;
};

function pickSupervisorEmployeeId(holders: SupervisorHolder[]): string | null {
  if (holders.length === 0) {
    return null;
  }

  const withActiveUser = holders.find((holder) => holder.hasActiveUser);
  return (withActiveUser ?? holders[0])?.employeeId ?? null;
}

/**
 * Every working employee with their reporting officer, one step up. Resolves
 * the org graph in bulk (no per-employee N+1).
 *
 * `supervisorEmployeeId` follows the position's reporting line only, and
 * decides who may open whose record, leave and letters. `managerEmployeeId`
 * puts the person's own "reports to" first, as leave approval does; it is for
 * counts, and must not be used to grant access.
 */
export const getReportingRows = cache(async function getReportingRows() {
  const candidates = await prisma.employee.findMany({
    where: {
      isArchived: false,
      employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] },
      ...staffOnlyEmployeeWhere(),
    },
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      department: { select: { name: true } },
      position: {
        select: {
          id: true,
          title: true,
          reportsToPositionId: true,
        },
      },
      assignments: {
        where: {
          isCurrent: true,
          positionId: { not: null },
        },
        orderBy: [{ isActing: "desc" }, { startDate: "desc" }],
        take: 1,
        select: {
          reportsToPositionId: true,
          position: {
            select: {
              id: true,
              title: true,
              reportsToPositionId: true,
            },
          },
        },
      },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });

  const candidatePositions = candidates.map((candidate) => {
    const position = candidate.assignments[0]?.position ?? candidate.position;
    return {
      candidate,
      positionId: position?.id ?? null,
      positionTitle: position?.title ?? null,
      reportsToPositionId: position?.reportsToPositionId ?? null,
      ownReportsToPositionId: candidate.assignments[0]?.reportsToPositionId ?? null,
    };
  });

  const supervisorPositionIds = [
    ...new Set(
      candidatePositions
        .flatMap((row) => [row.reportsToPositionId, row.ownReportsToPositionId])
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  if (supervisorPositionIds.length === 0) {
    return [];
  }

  const supervisorPositions = await prisma.position.findMany({
    where: { id: { in: supervisorPositionIds } },
    select: {
      id: true,
      assignments: {
        where: { isCurrent: true },
        orderBy: [{ isActing: "desc" }, { startDate: "desc" }],
        select: {
          isActing: true,
          employee: {
            select: {
              id: true,
              user: { select: { isActive: true } },
            },
          },
        },
      },
      employees: {
        where: {
          isArchived: false,
          employmentStatus: { in: ["ACTIVE", "ON_LEAVE", "SUSPENDED"] },
          ...staffOnlyEmployeeWhere(),
        },
        select: {
          id: true,
          user: { select: { isActive: true } },
        },
      },
    },
  });

  const supervisorByPositionId = new Map<string, string | null>();
  for (const position of supervisorPositions) {
    const assignmentHolders: SupervisorHolder[] = position.assignments.map(
      (item) => ({
        isActing: item.isActing,
        employeeId: item.employee.id,
        hasActiveUser: Boolean(item.employee.user?.isActive),
      }),
    );
    const assignedIds = new Set(
      assignmentHolders.map((holder) => holder.employeeId),
    );
    const employeeHolders: SupervisorHolder[] = position.employees
      .filter((holder) => !assignedIds.has(holder.id))
      .map((holder) => ({
        isActing: false,
        employeeId: holder.id,
        hasActiveUser: Boolean(holder.user?.isActive),
      }));

    supervisorByPositionId.set(
      position.id,
      pickSupervisorEmployeeId([...assignmentHolders, ...employeeHolders]),
    );
  }

  const holderOf = (positionId: string | null) =>
    positionId ? (supervisorByPositionId.get(positionId) ?? null) : null;
  return candidatePositions.map((row) => ({
    candidate: row.candidate,
    positionId: row.positionId,
    positionTitle: row.positionTitle,
    /** The position reported to: the person's own line first, else their position's. */
    managerPositionId: row.ownReportsToPositionId ?? row.reportsToPositionId,
    supervisorEmployeeId: holderOf(row.reportsToPositionId),
    managerEmployeeId: holderOf(row.ownReportsToPositionId ?? row.reportsToPositionId),
  }));
});

/** Who each person reports to (an employee id), for those who report to somebody. */
export async function getSupervisors(): Promise<Map<string, string>> {
  return new Map((await getReportingRows()).flatMap((row) => (row.supervisorEmployeeId && row.supervisorEmployeeId !== row.candidate.id ? [[row.candidate.id, row.supervisorEmployeeId] as const] : [])));
}

/** Employees for whom `supervisorEmployeeId` is the resolved reporting officer. */
export async function getDirectReportsForSupervisor(
  supervisorEmployeeId: string,
): Promise<DirectReportSummary[]> {
  const reportRows = (await getReportingRows()).filter(
    (row) =>
      row.supervisorEmployeeId === supervisorEmployeeId && row.candidate.id !== supervisorEmployeeId,
  );

  if (reportRows.length === 0) {
    return [];
  }

  const reportIds = reportRows.map((row) => row.candidate.id);
  const letterCounts = await prisma.employeeCorrespondence.groupBy({
    by: ["employeeId"],
    where: {
      employeeId: { in: reportIds },
      managerVisible: true,
      status: { in: ["ISSUED", "ACKNOWLEDGED"] },
    },
    _count: { _all: true },
  });
  const letterCountByEmployee = new Map(
    letterCounts.map((row) => [row.employeeId, row._count._all]),
  );

  return reportRows.map(({ candidate, positionTitle }) => ({
    employeeId: candidate.id,
    employeeNumber: candidate.employeeNumber,
    displayName: `${candidate.firstName} ${candidate.lastName}`,
    departmentName: candidate.department?.name ?? null,
    positionTitle,
    managerVisibleLetterCount: letterCountByEmployee.get(candidate.id) ?? 0,
  }));
}

export type TeamDocumentLetter = {
  id: string;
  title: string;
  category: string;
  status: string;
  issueDate: string | null;
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  detailHref: string;
};

export async function getTeamManagerVisibleLetters(
  supervisorEmployeeId: string,
): Promise<{
  reports: DirectReportSummary[];
  letters: TeamDocumentLetter[];
}> {
  const reports = await getDirectReportsForSupervisor(supervisorEmployeeId);
  const reportIds = reports.map((report) => report.employeeId);

  if (reportIds.length === 0) {
    return { reports, letters: [] };
  }

  const letters = await prisma.employeeCorrespondence.findMany({
    where: {
      employeeId: { in: reportIds },
      managerVisible: true,
      status: { in: ["ISSUED", "ACKNOWLEDGED"] },
    },
    orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
    take: 200,
    select: {
      id: true,
      title: true,
      category: true,
      status: true,
      issueDate: true,
      employeeId: true,
      employee: {
        select: {
          firstName: true,
          lastName: true,
          employeeNumber: true,
        },
      },
    },
  });

  return {
    reports,
    letters: letters.map((letter) => ({
      id: letter.id,
      title: letter.title,
      category: letter.category,
      status: letter.status,
      issueDate: letter.issueDate?.toISOString().slice(0, 10) ?? null,
      employeeId: letter.employeeId,
      employeeName: `${letter.employee.firstName} ${letter.employee.lastName}`,
      employeeNumber: letter.employee.employeeNumber,
      detailHref: `/people/employees/${letter.employeeId}/documents/${letter.id}`,
    })),
  };
}
