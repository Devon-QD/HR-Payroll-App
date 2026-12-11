import { prisma } from "@/lib/prisma";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type DepartmentRecord = {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  isActive: boolean;
  updatedAt: string;
  employeeCount: number;
  positions: {
    id: string;
    title: string;
    code: string | null;
    description: string | null;
    systemRoleCode: string | null;
    authority: "NONE" | "JUNIOR" | "SENIOR" | "MANAGER" | "GENERAL_MANAGER";
    reportsToPositionId: string | null;
    isActive: boolean;
    updatedAt: string;
    employeeCount: number;
  }[];
};

export async function getPeopleStructure(): Promise<DepartmentRecord[]> {
  const sessionOrganizationId = await getSessionOrganizationId();
  const organization = sessionOrganizationId
    ? { id: sessionOrganizationId }
    : null;

  if (!organization) {
    return [];
  }

  const departments = await prisma.department.findMany({
    where: {
      organizationId: organization.id,
    },
    orderBy: {
      name: "asc",
    },
    select: {
      id: true,
      name: true,
      code: true,
      description: true,
      isActive: true,
      updatedAt: true,
      _count: {
        select: {
          employees: { where: staffOnlyEmployeeWhere() },
        },
      },
      positions: {
        orderBy: {
          title: "asc",
        },
        select: {
          id: true,
          title: true,
          code: true,
          description: true,
          systemRoleCode: true,
          authority: true,
          reportsToPositionId: true,
          isActive: true,
          updatedAt: true,
          _count: {
            select: {
              employees: { where: staffOnlyEmployeeWhere() },
            },
          },
        },
      },
    },
  });

  return departments.map((department) => ({
    id: department.id,
    name: department.name,
    code: department.code,
    description: department.description,
    isActive: department.isActive,
    updatedAt: department.updatedAt.toISOString(),
    employeeCount: department._count.employees,
    positions: department.positions.map((position) => ({
      id: position.id,
      title: position.title,
      code: position.code,
      description: position.description,
      systemRoleCode: position.systemRoleCode,
      authority: position.authority,
      reportsToPositionId: position.reportsToPositionId,
      isActive: position.isActive,
      updatedAt: position.updatedAt.toISOString(),
      employeeCount: position._count.employees,
    })),
  }));
}

export type DepartmentProfileRecord = {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  /** Hierarchy (asset platform slice 1d). */
  parentId: string | null;
  kind: string | null;
  costCentre: string | null;
  budgetRef: string | null;
  managerPositionId: string | null;
  /** Who's Out team cover: people who must be at work. */
  minimumOnDuty: number | null;
  parent: { id: string; name: string } | null;
  managerPosition: { id: string; title: string } | null;
  children: { id: string; name: string; isActive: boolean }[];
  /** Earlier names and codes, oldest first. */
  names: { id: string; name: string; code: string | null; effectiveFrom: string; effectiveUntil: string | null }[];
  positions: {
    id: string;
    title: string;
    code: string | null;
    description: string | null;
    isActive: boolean;
    employeeCount: number;
  }[];
  employees: {
    id: string;
    employeeNumber: string;
    firstName: string;
    lastName: string;
    employmentStatus: string;
    positionTitle: string | null;
  }[];
};

export async function getDepartmentProfile(
  id: string,
): Promise<DepartmentProfileRecord | null> {
  const department = await prisma.department.findUnique({
    where: {
      id,
    },
    select: {
      id: true,
      name: true,
      code: true,
      description: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      parentId: true,
      kind: true,
      costCentre: true,
      budgetRef: true,
      managerPositionId: true,
      minimumOnDuty: true,
      parent: { select: { id: true, name: true } },
      managerPosition: { select: { id: true, title: true } },
      children: { orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } },
      names: {
        orderBy: { effectiveFrom: "asc" },
        select: { id: true, name: true, code: true, effectiveFrom: true, effectiveUntil: true },
      },
      positions: {
        orderBy: {
          title: "asc",
        },
        select: {
          id: true,
          title: true,
          code: true,
          description: true,
          isActive: true,
          _count: {
            select: {
              employees: { where: staffOnlyEmployeeWhere() },
            },
          },
        },
      },
      employees: {
        // Board members are payroll-only and hold no seat in the structure.
        where: staffOnlyEmployeeWhere(),
        orderBy: [
          {
            lastName: "asc",
          },
          {
            firstName: "asc",
          },
        ],
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          employmentStatus: true,
          position: {
            select: {
              title: true,
            },
          },
        },
      },
    },
  });

  if (!department) {
    return null;
  }

  return {
    id: department.id,
    name: department.name,
    code: department.code,
    description: department.description,
    isActive: department.isActive,
    createdAt: department.createdAt.toISOString(),
    updatedAt: department.updatedAt.toISOString(),
    parentId: department.parentId,
    kind: department.kind,
    costCentre: department.costCentre,
    budgetRef: department.budgetRef,
    managerPositionId: department.managerPositionId,
    minimumOnDuty: department.minimumOnDuty,
    parent: department.parent,
    managerPosition: department.managerPosition,
    children: department.children,
    names: department.names.map((n) => ({
      id: n.id,
      name: n.name,
      code: n.code,
      effectiveFrom: n.effectiveFrom.toISOString(),
      effectiveUntil: n.effectiveUntil?.toISOString() ?? null,
    })),
    positions: department.positions.map((position) => ({
      id: position.id,
      title: position.title,
      code: position.code,
      description: position.description,
      isActive: position.isActive,
      employeeCount: position._count.employees,
    })),
    employees: department.employees.map((employee) => ({
      id: employee.id,
      employeeNumber: employee.employeeNumber,
      firstName: employee.firstName,
      lastName: employee.lastName,
      employmentStatus: employee.employmentStatus,
      positionTitle: employee.position?.title ?? null,
    })),
  };
}

export type PositionProfileRecord = {
  id: string;
  title: string;
  code: string | null;
  description: string | null;
  systemRoleCode: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  department: {
    id: string;
    name: string;
    code: string | null;
  };
  employees: {
    id: string;
    employeeNumber: string;
    firstName: string;
    lastName: string;
    employmentStatus: string;
  }[];
  jobDescriptions: {
    id: string;
    versionNumber: number;
    title: string;
    status: string;
    isCurrent: boolean;
    effectiveFrom: string;
  }[];
};

export async function getPositionProfile(
  id: string,
): Promise<PositionProfileRecord | null> {
  const position = await prisma.position.findUnique({
    where: {
      id,
    },
    select: {
      id: true,
      title: true,
      code: true,
      description: true,
      systemRoleCode: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      department: {
        select: {
          id: true,
          name: true,
          code: true,
        },
      },
      employees: {
        // Board members are payroll-only and hold no seat in the structure.
        where: staffOnlyEmployeeWhere(),
        orderBy: [
          {
            lastName: "asc",
          },
          {
            firstName: "asc",
          },
        ],
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          employmentStatus: true,
        },
      },
      jobDescriptions: {
        orderBy: {
          versionNumber: "desc",
        },
        select: {
          id: true,
          versionNumber: true,
          title: true,
          status: true,
          isCurrent: true,
          effectiveFrom: true,
        },
      },
    },
  });

  if (!position) {
    return null;
  }

  return {
    id: position.id,
    title: position.title,
    code: position.code,
    description: position.description,
    systemRoleCode: position.systemRoleCode,
    isActive: position.isActive,
    createdAt: position.createdAt.toISOString(),
    updatedAt: position.updatedAt.toISOString(),
    department: position.department,
    employees: position.employees,
    jobDescriptions: position.jobDescriptions.map((jobDescription) => ({
      id: jobDescription.id,
      versionNumber: jobDescription.versionNumber,
      title: jobDescription.title,
      status: jobDescription.status,
      isCurrent: jobDescription.isCurrent,
      effectiveFrom: jobDescription.effectiveFrom.toISOString().slice(0, 10),
    })),
  };
}
