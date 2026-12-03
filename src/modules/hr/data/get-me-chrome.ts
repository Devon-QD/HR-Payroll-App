import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import {
  attachedJobDescriptionTitle,
  currentActiveJobDescriptionTitleSelect,
  resolveEmployeePositionTitle,
} from "@/src/modules/hr/lib/employee-position";
import {
  resolveEmployeeLeadershipRole,
  type EmployeeLeadershipRole,
} from "@/src/modules/hr/lib/employee-leadership-role";
import {
  reconcileEmploymentContractsForEmployee,
  liveEmploymentContractWhere,
} from "@/src/modules/hr/services/expire-ended-employment-contracts";

export type MeChromeData = {
  /** Linked employee id (null when the account has no employee record). */
  employeeId: string | null;
  displayName: string;
  firstName: string | null;
  lastName: string | null;
  employeeNumber: string | null;
  workforceCategory: string | null;
  positionTitle: string | null;
  departmentName: string | null;
  employmentStatus: string | null;
  employmentType: string | null;
  leadershipRole: EmployeeLeadershipRole;
  /** True when the holder’s position has child reporting lines (MSS Team tab). */
  hasDirectReports: boolean;
  /** True once HR has started an appraisal for this person (Appraisals tab). */
  hasAppraisals: boolean;
  /** False when the signed-in user has no linked employee record. */
  hasEmployeeRecord: boolean;
};

/**
 * Slim self-service chrome for `/me` layout — cached per request.
 */
export const getMeChrome = cache(async (): Promise<MeChromeData> => {
  const capabilities = await requireAuthenticatedCapabilities();

  const empty: MeChromeData = {
    employeeId: null,
    displayName: "My Profile",
    firstName: null,
    lastName: null,
    employeeNumber: null,
    workforceCategory: null,
    positionTitle: null,
    departmentName: null,
    employmentStatus: null,
    employmentType: null,
    leadershipRole: resolveEmployeeLeadershipRole({
      positionTitle: null,
      reportsToPositionId: null,
      directReportCount: 0,
    }),
    hasDirectReports: false,
    hasAppraisals: false,
    hasEmployeeRecord: false,
  };

  if (!capabilities.employeeId) {
    return empty;
  }

  await reconcileEmploymentContractsForEmployee(capabilities.employeeId);

  const employee = await prisma.employee.findUnique({
    where: { id: capabilities.employeeId },
    select: {
      firstName: true,
      middleName: true,
      lastName: true,
      preferredName: true,
      employeeNumber: true,
      workforceCategory: true,
      employmentStatus: true,
      employmentType: true,
      department: { select: { name: true } },
      position: {
        select: {
          title: true,
          reportsToPositionId: true,
          jobDescriptions: currentActiveJobDescriptionTitleSelect,
          _count: {
            select: { directReports: true },
          },
        },
      },
      assignments: {
        where: { isCurrent: true },
        take: 1,
        select: {
          jobDescription: { select: { title: true } },
          position: {
            select: {
              title: true,
              reportsToPositionId: true,
              _count: {
                select: { directReports: true },
              },
            },
          },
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
    return empty;
  }

  const assignmentPosition = employee.assignments[0]?.position ?? null;
  const directReportCount =
    assignmentPosition?._count.directReports ??
    employee.position?._count.directReports ??
    0;
  const positionTitle = resolveEmployeePositionTitle({
    jobDescriptionTitle: attachedJobDescriptionTitle({
      contractTitle: employee.contracts[0]?.jobDescription?.title,
      assignmentTitle: employee.assignments[0]?.jobDescription?.title,
      positionTitle: employee.position?.jobDescriptions[0]?.title,
    }),
    assignmentPositionTitle: assignmentPosition?.title ?? null,
    positionTitle: employee.position?.title ?? null,
    contractJobTitle: employee.contracts[0]?.jobTitle ?? null,
  });

  return {
    employeeId: capabilities.employeeId,
    displayName:
      employee.preferredName?.trim() ||
      `${employee.firstName}${
        employee.middleName ? ` ${employee.middleName}` : ""
      } ${employee.lastName}`,
    firstName: employee.firstName,
    lastName: employee.lastName,
    employeeNumber: employee.employeeNumber,
    workforceCategory: employee.workforceCategory,
    positionTitle,
    departmentName: employee.department?.name ?? null,
    employmentStatus: employee.employmentStatus,
    employmentType: employee.employmentType,
    leadershipRole: resolveEmployeeLeadershipRole({
      positionTitle:
        assignmentPosition?.title ?? employee.position?.title ?? null,
      reportsToPositionId:
        assignmentPosition?.reportsToPositionId ??
        employee.position?.reportsToPositionId ??
        null,
      directReportCount,
    }),
    hasDirectReports: directReportCount > 0,
    hasAppraisals:
      (await prisma.performanceAppraisal.count({
        where: { employeeId: capabilities.employeeId, status: { not: "CANCELLED" } },
      })) > 0,
    hasEmployeeRecord: true,
  };
});
