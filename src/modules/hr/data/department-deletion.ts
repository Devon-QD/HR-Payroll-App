import "server-only";

import { prisma } from "@/lib/prisma";
import { inOrg } from "@/src/modules/auth/lib/tenant-scope";
import { countPositionLinks } from "@/src/modules/governance/data/position-links";
import {
  canDeleteDepartment,
  type DepartmentDeletionResult,
  type DepartmentPositionBlocker,
} from "@/src/modules/hr/lib/can-delete-department";
import { canDeletePosition } from "@/src/modules/hr/lib/can-delete-position";

/**
 * Everything that still uses a department, counted for the delete check.
 * Its own positions go through the same check as deleting a position, except
 * that positions inside the same department may report to each other.
 */
export async function loadDepartmentDeletion(organizationId: string, departmentId: string) {
  // board-allowed: every seat-holder blocks a delete, Board members included
  const department = await prisma.department.findUnique({
    where: { id: departmentId, ...inOrg(organizationId) },
    select: {
      id: true,
      organizationId: true,
      name: true,
      code: true,
      description: true,
      isActive: true,
      positions: { select: { id: true, title: true, chartGroup: true } },
      _count: {
        select: {
          employees: true,
          employeeAssignments: true,
          employmentContracts: true,
          employmentRecords: true,
          children: true,
          subDepartmentPositions: true,
          registryRecords: true,
          responsibleRegistryRecords: true,
          inventoryIssuedTo: true,
          inventoryItems: true,
          responsibleForAssets: true,
          assetRoles: true,
        },
      },
    },
  });

  if (!department) return null;

  const positionIds = department.positions.map((position) => position.id);

  const [jobChangeCount, policyCount, registryActionCount, registryReferenceTypeCount, assetGrantCount, positionChecks] = await Promise.all([
    prisma.employeeJobChange.count({
      where: { organizationId, OR: [{ fromDepartmentId: department.id }, { toDepartmentId: department.id }] },
    }),
    prisma.policy.count({ where: { organizationId, departmentId: department.id } }),
    prisma.registryAction.count({ where: { organizationId, ownerDepartmentId: department.id } }),
    prisma.registryReferenceType.count({ where: { organizationId, issuingDepartmentIds: { has: department.id } } }),
    prisma.assetAccessGrant.count({
      where: {
        organizationId,
        OR: [{ departmentIds: { has: department.id } }, { subjectDepartmentId: department.id, revokedAt: null }],
      },
    }),
    // One position at a time, so a big department does not flood the database.
    inSequence(department.positions, async (position) => {
        const [counts, anyAssignmentCount, currentAssignmentCount, reportingOverrideCount, appraisalCount, governanceLinkCount, outsideReports] =
          await Promise.all([
            // board-allowed: every seat-holder blocks a delete, Board members included
            prisma.position.findUniqueOrThrow({
              where: { id: position.id },
              select: {
                _count: {
                  select: {
                    employees: true,
                    jobDescriptions: true,
                    leaveAcknowledgements: true,
                    employmentContracts: true,
                    leaveApprovalSteps: true,
                    contractApprovalSteps: true,
                    employmentRecords: true,
                  },
                },
              },
            }),
            prisma.employeeAssignment.count({ where: { positionId: position.id } }),
            prisma.employeeAssignment.count({ where: { positionId: position.id, isCurrent: true } }),
            prisma.employeeAssignment.count({ where: { reportsToPositionId: position.id } }),
            prisma.performanceAppraisal.count({
              where: {
                OR: [{ jobDescription: { positionId: position.id } }, { assignment: { positionId: position.id } }],
              },
            }),
            countPositionLinks(organizationId, position.id),
            prisma.position.count({
              where: { reportsToPositionId: position.id, id: { notIn: positionIds } },
            }),
          ]);

        const check = canDeletePosition({
          title: position.title,
          chartGroup: position.chartGroup,
          currentAssignmentCount,
          seatedEmployeeCount: counts._count.employees,
          jobDescriptionCount: counts._count.jobDescriptions,
          // Positions in the same department go with it.
          directReportCount: outsideReports,
          leaveAcknowledgementCount: counts._count.leaveAcknowledgements,
          employmentContractCount: counts._count.employmentContracts,
          leaveApprovalStepCount: counts._count.leaveApprovalSteps,
          appraisalCount,
          governanceLinkCount,
          assignmentReportingOverrideCount: reportingOverrideCount,
        });

        const reasons = check.allowed ? [] : [...check.blockers];
        // Job history is kept, so past assignments on the seat block it too.
        const pastAssignments = anyAssignmentCount - currentAssignmentCount;
        if (pastAssignments > 0) reasons.push(`${pastAssignments} past job history ${pastAssignments === 1 ? "entry" : "entries"}`);
        if (counts._count.contractApprovalSteps > 0) {
          reasons.push(`${counts._count.contractApprovalSteps} contract approval step${counts._count.contractApprovalSteps === 1 ? "" : "s"}`);
        }
        if (counts._count.employmentRecords > 0) {
          reasons.push(`${counts._count.employmentRecords} employment record${counts._count.employmentRecords === 1 ? "" : "s"}`);
        }

        return {
          id: position.id,
          title: position.title,
          reasons,
          jobDescriptionCount: counts._count.jobDescriptions,
          reportingOverrideCount,
        };
    }),
  ]);

  const positionBlockers: DepartmentPositionBlocker[] = positionChecks
    .filter((position) => position.reasons.length > 0)
    .map((position) => ({ title: position.title, reasons: position.reasons }));

  const deletionCheck: DepartmentDeletionResult = canDeleteDepartment({
    name: department.name,
    currentEmployeeCount: department._count.employees,
    assignmentCount: department._count.employeeAssignments,
    jobChangeCount,
    employmentContractCount: department._count.employmentContracts,
    employmentRecordCount: department._count.employmentRecords,
    childDepartmentCount: department._count.children,
    positionBlockers,
    subDepartmentPositionCount: department._count.subDepartmentPositions,
    registryRecordCount: department._count.registryRecords + department._count.responsibleRegistryRecords,
    registryActionCount,
    registryReferenceTypeCount,
    stockIssueCount: department._count.inventoryIssuedTo,
    stockItemCount: department._count.inventoryItems,
    responsibleAssetCount: department._count.responsibleForAssets,
    assetRoleCount: department._count.assetRoles,
    assetGrantCount,
    policyCount,
  });

  const jobDescriptionCount = positionChecks.reduce((sum, position) => sum + position.jobDescriptionCount, 0);
  const reportingOverrideCount = positionChecks.reduce((sum, position) => sum + position.reportingOverrideCount, 0);

  return {
    department,
    positionIds,
    jobDescriptionCount,
    reportingOverrideCount,
    deletionCheck,
  };
}

async function inSequence<T, R>(items: T[], run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (const item of items) out.push(await run(item));
  return out;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/** What goes with the department, for the confirmation and the audit entry. */
export function departmentDeleteRemoves(input: {
  positionCount: number;
  jobDescriptionCount: number;
  reportingOverrideCount: number;
}): string[] {
  const lines: string[] = [];
  if (input.positionCount > 0) lines.push(`${plural(input.positionCount, "unused position")} in it`);
  if (input.jobDescriptionCount > 0) lines.push(`${plural(input.jobDescriptionCount, "job description")} for those positions`);
  if (input.reportingOverrideCount > 0) {
    lines.push(`${plural(input.reportingOverrideCount, "reporting line")} pointing at those positions (cleared, the job history stays)`);
  }
  return lines;
}
