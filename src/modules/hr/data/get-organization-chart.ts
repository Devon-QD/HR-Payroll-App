import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  seatHoldersByLiveContract,
  type ChartContractSeatMismatch,
} from "@/src/modules/hr/lib/organization-chart-contract-seating";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export type OrganizationChartPosition = {
  id: string;
  title: string;
  code: string | null;
  description: string | null;
  departmentId: string;
  departmentName: string;
  reportsToPositionId: string | null;
  /** GOVERNANCE = board-style seat; collapsed in chart display. */
  chartGroup: "GOVERNANCE" | null;
  isActive: boolean;
  updatedAt: string;
  /** Synthetic Board unit node (not a real Position row). */
  isChartUnit?: boolean;
  holders: {
    assignmentId: string;
    employeeId: string;
    employeeNumber: string;
    employeeName: string;
    preferredName: string | null;
    isActing: boolean;
    assignmentType: string;
    startDate: string;
    /** Per-assignment reports-to override; null = use position default. */
    reportsToPositionId: string | null;
    /**
     * Live-contract title for this person when it differs from the seat node
     * title (rare — seating normally places them under the contract position).
     */
    effectivePositionTitle?: string | null;
    /** Assignment seat disagrees with live contract position. */
    contractSeatMismatch?: boolean;
    /**
     * When this person is chart-attached under a manager via override, the
     * real seat position (for selection / actions).
     */
    seatPositionId?: string | null;
    seatPositionTitle?: string | null;
  }[];
  /**
   * People who report here via assignment override (display under this
   * manager). Filled by applyAssignmentOverrideChartPlacement for chart view.
   */
  overrideReports: {
    assignmentId: string;
    employeeId: string;
    employeeNumber: string;
    employeeName: string;
    preferredName: string | null;
    isActing: boolean;
    assignmentType: string;
    startDate: string;
    reportsToPositionId: string | null;
    effectivePositionTitle?: string | null;
    contractSeatMismatch?: boolean;
    seatPositionId?: string | null;
    seatPositionTitle?: string | null;
  }[];
  directReports: OrganizationChartPosition[];
};

export type OrganizationChartData = {
  organization: {
    id: string;
    name: string;
  };
  rootPositions: OrganizationChartPosition[];
  unassignedPositions: OrganizationChartPosition[];
  /** Employees whose live contract position disagrees with current assignment. */
  contractSeatMismatches: ChartContractSeatMismatch[];
  totals: {
    departments: number;
    positions: number;
    occupiedPositions: number;
    vacantPositions: number;
    actingAssignments: number;
  };
};

type FlatPosition = Omit<OrganizationChartPosition, "directReports"> & {
  directReports: OrganizationChartPosition[];
};

export async function getOrganizationChart(): Promise<OrganizationChartData | null> {
  const sessionOrgId = await getSessionOrganizationId();
  if (!sessionOrgId) {
    return null;
  }

  const organization = await prisma.organization.findFirst({
    where: { id: sessionOrgId },
    select: {
      id: true,
      name: true,
      departments: {
        where: {
          isActive: true,
        },
        orderBy: {
          name: "asc",
        },
        select: {
          id: true,
          name: true,
          positions: {
            orderBy: [
              {
                title: "asc",
              },
              {
                createdAt: "asc",
              },
            ],
            select: {
              id: true,
              title: true,
              code: true,
              description: true,
              departmentId: true,
              reportsToPositionId: true,
              chartGroup: true,
              isActive: true,
              updatedAt: true,
              assignments: {
                where: {
                  isCurrent: true,
                  // Board members hold no seat in the org structure.
                  employee: staffOnlyEmployeeWhere(),
                },
                orderBy: [
                  {
                    isActing: "desc",
                  },
                  {
                    startDate: "asc",
                  },
                ],
                select: {
                  id: true,
                  positionId: true,
                  assignmentType: true,
                  isActing: true,
                  startDate: true,
                  reportsToPositionId: true,
                  employee: {
                    select: {
                      id: true,
                      employeeNumber: true,
                      firstName: true,
                      lastName: true,
                      preferredName: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!organization) {
    return null;
  }

  const assignmentSources = organization.departments.flatMap((department) =>
    department.positions.flatMap((position) =>
      position.assignments.map((assignment) => ({
        assignmentId: assignment.id,
        assignmentPositionId: assignment.positionId ?? position.id,
        employeeId: assignment.employee.id,
        employeeNumber: assignment.employee.employeeNumber,
        employeeName: `${assignment.employee.firstName} ${assignment.employee.lastName}`,
        preferredName: assignment.employee.preferredName,
        isActing: assignment.isActing,
        assignmentType: assignment.assignmentType,
        startDate: assignment.startDate.toISOString().slice(0, 10),
        reportsToPositionId: assignment.reportsToPositionId,
      })),
    ),
  );

  const employeeIds = [...new Set(assignmentSources.map((row) => row.employeeId))];

  const liveContracts =
    employeeIds.length === 0
      ? []
      : await prisma.employmentContract.findMany({
          where: {
            employeeId: { in: employeeIds },
            ...liveEmploymentContractWhere,
          },
          select: {
            employeeId: true,
            positionId: true,
            jobTitle: true,
            position: {
              select: {
                title: true,
              },
            },
            jobDescription: {
              select: {
                title: true,
              },
            },
          },
        });

  const contractsByEmployeeId = new Map(
    liveContracts.map((contract) => [
      contract.employeeId,
      {
        employeeId: contract.employeeId,
        positionId: contract.positionId,
        jobTitle: contract.jobTitle,
        jobDescriptionTitle: contract.jobDescription?.title ?? null,
        positionTitle: contract.position?.title ?? null,
      },
    ]),
  );

  const positionTitleById = new Map(
    organization.departments.flatMap((department) =>
      department.positions.map(
        (position) => [position.id, position.title] as const,
      ),
    ),
  );

  const { holdersByPositionId, mismatches } = seatHoldersByLiveContract({
    assignments: assignmentSources,
    contractsByEmployeeId,
    positionTitleById,
  });

  const flatPositions: FlatPosition[] = organization.departments.flatMap(
    (department) =>
      department.positions.map((position) => ({
        id: position.id,
        title: position.title,
        code: position.code,
        description: position.description,
        departmentId: position.departmentId,
        departmentName: department.name,
        reportsToPositionId: position.reportsToPositionId,
        chartGroup:
          position.chartGroup === "GOVERNANCE" ? ("GOVERNANCE" as const) : null,
        isActive: position.isActive,
        updatedAt: position.updatedAt.toISOString(),
        holders: (holdersByPositionId.get(position.id) ?? []).map((holder) => ({
          assignmentId: holder.assignmentId,
          employeeId: holder.employeeId,
          employeeNumber: holder.employeeNumber,
          employeeName: holder.employeeName,
          preferredName: holder.preferredName,
          isActing: holder.isActing,
          assignmentType: holder.assignmentType,
          startDate: holder.startDate,
          reportsToPositionId: holder.reportsToPositionId,
          effectivePositionTitle: holder.effectivePositionTitle,
          contractSeatMismatch: holder.contractSeatMismatch,
        })),
        overrideReports: [],
        directReports: [],
      })),
  );

  const positionMap = new Map(
    flatPositions.map((position) => [position.id, position]),
  );

  const rootPositions: OrganizationChartPosition[] = [];
  const unassignedPositions: OrganizationChartPosition[] = [];

  for (const position of flatPositions) {
    if (!position.reportsToPositionId) {
      rootPositions.push(position);
      continue;
    }

    const parent = positionMap.get(position.reportsToPositionId);

    if (!parent) {
      unassignedPositions.push(position);
      continue;
    }

    parent.directReports.push(position);
  }

  function sortHierarchy(positions: OrganizationChartPosition[]) {
    positions.sort((left, right) => left.title.localeCompare(right.title));

    for (const position of positions) {
      sortHierarchy(position.directReports);
    }
  }

  sortHierarchy(rootPositions);
  sortHierarchy(unassignedPositions);

  const occupiedPositions = flatPositions.filter(
    (position) => position.holders.length > 0,
  ).length;

  return {
    organization: {
      id: organization.id,
      name: organization.name,
    },
    rootPositions,
    unassignedPositions,
    contractSeatMismatches: mismatches,
    totals: {
      departments: organization.departments.length,
      positions: flatPositions.length,
      occupiedPositions,
      vacantPositions: flatPositions.length - occupiedPositions,
      actingAssignments: flatPositions.reduce(
        (total, position) =>
          total + position.holders.filter((holder) => holder.isActing).length,
        0,
      ),
    },
  };
}

export type PositionReportingEditorData = {
  position: {
    id: string;
    title: string;
    code: string | null;
    departmentId: string;
    departmentName: string;
    reportsToPositionId: string | null;
    updatedAt: string;
  };
  availableManagers: {
    id: string;
    title: string;
    code: string | null;
    departmentName: string;
    currentHolderNames: string[];
  }[];
};

async function collectDescendantPositionIds(
  positionId: string,
): Promise<Set<string>> {
  const positions = await prisma.position.findMany({
    select: {
      id: true,
      reportsToPositionId: true,
    },
  });

  const childrenByParent = new Map<string, string[]>();

  for (const position of positions) {
    if (!position.reportsToPositionId) {
      continue;
    }

    const children = childrenByParent.get(position.reportsToPositionId) ?? [];

    children.push(position.id);

    childrenByParent.set(position.reportsToPositionId, children);
  }

  const descendants = new Set<string>();
  const queue = [...(childrenByParent.get(positionId) ?? [])];

  while (queue.length > 0) {
    const current = queue.shift()!;

    if (descendants.has(current)) {
      continue;
    }

    descendants.add(current);

    queue.push(...(childrenByParent.get(current) ?? []));
  }

  return descendants;
}

export async function getPositionReportingEditorData(
  positionId: string,
): Promise<PositionReportingEditorData | null> {
  const position = await prisma.position.findUnique({
    where: {
      id: positionId,
    },
    select: {
      id: true,
      title: true,
      code: true,
      departmentId: true,
      reportsToPositionId: true,
      updatedAt: true,
      department: {
        select: {
          name: true,
          organizationId: true,
        },
      },
    },
  });

  if (!position) {
    return null;
  }

  const descendantIds = await collectDescendantPositionIds(position.id);

  const excludedIds = new Set([position.id, ...descendantIds]);

  const managers = await prisma.position.findMany({
    where: {
      department: {
        organizationId: position.department.organizationId,
      },
      isActive: true,
      id: {
        notIn: [...excludedIds],
      },
    },
    orderBy: [
      {
        department: {
          name: "asc",
        },
      },
      {
        title: "asc",
      },
    ],
    select: {
      id: true,
      title: true,
      code: true,
      department: {
        select: {
          name: true,
        },
      },
      assignments: {
        where: {
          isCurrent: true,
          employee: staffOnlyEmployeeWhere(),
        },
        select: {
          employee: {
            select: {
              firstName: true,
              lastName: true,
            },
          },
        },
      },
    },
  });

  return {
    position: {
      id: position.id,
      title: position.title,
      code: position.code,
      departmentId: position.departmentId,
      departmentName: position.department.name,
      reportsToPositionId: position.reportsToPositionId,
      updatedAt: position.updatedAt.toISOString(),
    },
    availableManagers: managers.map((manager) => ({
      id: manager.id,
      title: manager.title,
      code: manager.code,
      departmentName: manager.department.name,
      currentHolderNames: manager.assignments.map(
        (assignment) =>
          `${assignment.employee.firstName} ${assignment.employee.lastName}`,
      ),
    })),
  };
}
