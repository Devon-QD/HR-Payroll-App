import { cache } from "react";

import { prisma } from "@/lib/prisma";
import {
  attachedJobDescriptionTitle,
  currentActiveJobDescriptionTitleSelect,
  resolveEmployeePositionTitle,
} from "@/src/modules/hr/lib/employee-position";
import {
  resolveEmployeeLeadershipRole,
  type EmployeeLeadershipRole,
} from "@/src/modules/hr/lib/employee-leadership-role";
import { isFullEmployee } from "@/src/modules/hr/lib/workforce-category";
import {
  reconcileEmploymentContractsForEmployee,
  liveEmploymentContractWhere,
} from "@/src/modules/hr/services/expire-ended-employment-contracts";

export type EmployeeEntityChrome = {
  id: string;
  employeeNumber: string;
  firstName: string;
  lastName: string;
  displayName: string;
  workforceCategory: string;
  isFullEmployee: boolean;
  leadershipRole: EmployeeLeadershipRole;
  positionTitle: string | null;
  /** Header facts (presentation only). */
  departmentName?: string | null;
  hireDate?: Date | null;
};

/** Request-cached: the tab page and its frame share one load. */
export const getEmployeeEntityChrome = cache(
  async (employeeId: string): Promise<EmployeeEntityChrome | null> => {
    await reconcileEmploymentContractsForEmployee(employeeId);

    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        id: true,
        employeeNumber: true,
        firstName: true,
        lastName: true,
        middleName: true,
        workforceCategory: true,
        hireDate: true,
        department: { select: { name: true } },
        position: {
          select: {
            id: true,
            title: true,
            reportsToPositionId: true,
            jobDescriptions: currentActiveJobDescriptionTitleSelect,
            _count: {
              select: {
                directReports: true,
              },
            },
          },
        },
        assignments: {
          where: { isCurrent: true },
          take: 1,
          select: {
            jobDescription: { select: { title: true } },
          },
        },
        contracts: {
          where: liveEmploymentContractWhere,
          take: 1,
          select: {
            jobTitle: true,
            jobDescription: { select: { title: true } },
          },
        },
      },
    });

    if (!employee) {
      return null;
    }

    const displayName = `${employee.firstName}${
      employee.middleName ? ` ${employee.middleName}` : ""
    } ${employee.lastName}`;

    return {
      id: employee.id,
      employeeNumber: employee.employeeNumber,
      firstName: employee.firstName,
      lastName: employee.lastName,
      displayName,
      workforceCategory: employee.workforceCategory,
      isFullEmployee: isFullEmployee(employee.workforceCategory),
      departmentName: employee.department?.name ?? null,
      hireDate: employee.hireDate,
      positionTitle: resolveEmployeePositionTitle({
        jobDescriptionTitle: attachedJobDescriptionTitle({
          contractTitle: employee.contracts[0]?.jobDescription?.title,
          assignmentTitle: employee.assignments[0]?.jobDescription?.title,
          positionTitle: employee.position?.jobDescriptions[0]?.title,
        }),
        positionTitle: employee.position?.title,
        contractJobTitle: employee.contracts[0]?.jobTitle,
      }),
      leadershipRole: resolveEmployeeLeadershipRole({
        positionTitle: employee.position?.title ?? null,
        reportsToPositionId: employee.position?.reportsToPositionId ?? null,
        directReportCount: employee.position?._count.directReports ?? 0,
      }),
    };
  },
);
