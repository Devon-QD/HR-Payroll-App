"use server";

import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { positionInOrg } from "@/src/modules/auth/lib/tenant-scope";
import { revalidatePath } from "next/cache";

import { recheckAfterStructureChange } from "@/src/modules/governance/services/upkeep";
import { prisma } from "@/lib/prisma";
import { countPositionLinks } from "@/src/modules/governance/data/position-links";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import {
  canDeletePosition,
  formatPositionDeleteConfirmMessage,
  formatPositionDeleteSuccessMessage,
  type CascadeRemoval,
  type PositionDeletionResult,
} from "@/src/modules/hr/lib/can-delete-position";
import { isGovernanceChartGroup } from "@/src/modules/hr/lib/position-chart-group";

export type DeletePositionState = {
  status: "idle" | "success" | "error";
  message: string;
};

export type PositionDeletionPreview =
  | {
      ok: true;
      title: string;
      cascade: CascadeRemoval[];
      confirmMessage: string;
    }
  | {
      ok: false;
      message: string;
    };

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function loadPositionDeletionContext(positionId: string) {
  const organizationId = await requireSessionOrganizationId();
  const position = await prisma.position.findUnique({
    where: {
      id: positionId,
      ...positionInOrg(organizationId),
    },
    select: {
      id: true,
      title: true,
      code: true,
      departmentId: true,
      chartGroup: true,
      reportsToPositionId: true,
      _count: {
        select: {
          employees: true,
          jobDescriptions: true,
          directReports: true,
          leaveAcknowledgements: true,
          employmentContracts: true,
          leaveApprovalSteps: true,
        },
      },
    },
  });

  if (!position) {
    return null;
  }

  const [
    currentAssignmentCount,
    assignmentReportingOverrideCount,
    appraisalCount,
    governanceLinkCount,
  ] = await Promise.all([
    prisma.employeeAssignment.count({
      where: { positionId: position.id, isCurrent: true },
    }),
    prisma.employeeAssignment.count({
      where: { reportsToPositionId: position.id },
    }),
    prisma.performanceAppraisal.count({
      where: {
        OR: [
          { jobDescription: { positionId: position.id } },
          { assignment: { positionId: position.id } },
        ],
      },
    }),
    countPositionLinks(organizationId, position.id),
  ]);

  const deletionCheck = canDeletePosition({
    title: position.title,
    chartGroup: position.chartGroup,
    currentAssignmentCount,
    seatedEmployeeCount: position._count.employees,
    jobDescriptionCount: position._count.jobDescriptions,
    directReportCount: position._count.directReports,
    leaveAcknowledgementCount: position._count.leaveAcknowledgements,
    employmentContractCount: position._count.employmentContracts,
    leaveApprovalStepCount: position._count.leaveApprovalSteps,
    appraisalCount,
    assignmentReportingOverrideCount,
    governanceLinkCount,
  });

  return {
    position,
    assignmentReportingOverrideCount,
    deletionCheck,
  };
}

export async function previewPositionDeletion(
  positionId: string,
): Promise<PositionDeletionPreview> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return { ok: false, message: actor.message };
  }

  if (!positionId.trim()) {
    return { ok: false, message: "Position details are missing." };
  }

  const context = await loadPositionDeletionContext(positionId.trim());

  if (!context) {
    return { ok: false, message: "The position no longer exists." };
  }

  const { position, deletionCheck } = context;

  if (!deletionCheck.allowed) {
    return { ok: false, message: deletionCheck.reason };
  }

  return {
    ok: true,
    title: position.title,
    cascade: deletionCheck.cascade,
    confirmMessage: formatPositionDeleteConfirmMessage(
      position.title,
      deletionCheck.cascade,
    ),
  };
}

export async function deletePosition(
  _previousState: DeletePositionState,
  formData: FormData,
): Promise<DeletePositionState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { status: "error", message: deletion.message };

  const positionId = textValue(formData, "positionId");
  const confirmed = formData.get("confirmed") === "on";
  const cascadeConfirmed = formData.get("cascadeConfirmed") === "on";

  if (!positionId) {
    return {
      status: "error",
      message: "Position details are missing.",
    };
  }

  if (!confirmed) {
    return {
      status: "error",
      message: "Confirm that this position should be permanently deleted.",
    };
  }

  const context = await loadPositionDeletionContext(positionId);

  if (!context) {
    return {
      status: "error",
      message: "The position no longer exists.",
    };
  }

  const { position, assignmentReportingOverrideCount, deletionCheck } =
    context;

  if (!deletionCheck.allowed) {
    return {
      status: "error",
      message: deletionCheck.reason,
    };
  }

  const cascade = deletionCheck.cascade;
  const needsCascadeConfirm = cascade.some(
    (item) => item.key === "jobDescriptions",
  );

  if (needsCascadeConfirm && !cascadeConfirmed) {
    return {
      status: "error",
      message:
        "Confirm that job descriptions and other listed artifacts should also be permanently deleted.",
    };
  }

  if (isGovernanceChartGroup(position.chartGroup)) {
    // Governance seats may still be deleted when empty, but warn via confirm copy only.
  }

  const metadata = await getAuditRequestMetadata(formData);
  const cascadeSummary = summarizeCascade(deletionCheck);

  try {
    await prisma.$transaction(async (transaction) => {
      // Clear reporting pointers that reference this seat (safe when no hard blockers).
      await transaction.position.updateMany({
        where: { reportsToPositionId: position.id },
        data: { reportsToPositionId: null },
      });

      await transaction.position.updateMany({
        where: { headOfDepartmentPositionId: position.id },
        data: { headOfDepartmentPositionId: null },
      });

      if (assignmentReportingOverrideCount > 0) {
        await transaction.employeeAssignment.updateMany({
          where: { reportsToPositionId: position.id },
          data: { reportsToPositionId: null },
        });
      }

      // Historical (non-current) assignment rows may still point here — clear FK.
      await transaction.employeeAssignment.updateMany({
        where: { positionId: position.id },
        data: { positionId: null },
      });

      await transaction.userRole.updateMany({
        where: { sourcePositionId: position.id },
        data: { sourcePositionId: null },
      });

      if (needsCascadeConfirm) {
        const jobDescriptions =
          await transaction.positionJobDescription.findMany({
            where: { positionId: position.id },
            select: { id: true },
          });
        const jobDescriptionIds = jobDescriptions.map((row) => row.id);

        if (jobDescriptionIds.length > 0) {
          await transaction.employeeAssignment.updateMany({
            where: { jobDescriptionId: { in: jobDescriptionIds } },
            data: { jobDescriptionId: null },
          });

          // Defensive: appraisals / contracts should already be hard-blocked.
          await transaction.performanceAppraisal.updateMany({
            where: { jobDescriptionId: { in: jobDescriptionIds } },
            data: { jobDescriptionId: null },
          });

          await transaction.positionJobDescription.deleteMany({
            where: { positionId: position.id },
          });
        }
      }

      await transaction.position.delete({
        where: { id: position.id },
      });

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "DELETE",
          entityType: "Position",
          entityId: position.id,
          description: `Deleted position ${position.title}${cascadeSummary ? ` (${cascadeSummary})` : ""}.`,
          oldValues: {
            title: position.title,
            code: position.code,
            departmentId: position.departmentId,
            reportsToPositionId: position.reportsToPositionId,
            chartGroup: position.chartGroup,
            cascade,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });

    await recheckAfterStructureChange(await requireSessionOrganizationId());
    revalidatePath("/people/structure");
    revalidatePath("/people/structure/chart");
    revalidatePath(`/people/structure/positions/${positionId}`);
    revalidatePath(`/people/structure/departments/${position.departmentId}`);
    revalidatePath("/people");

    return {
      status: "success",
      message: formatPositionDeleteSuccessMessage(position.title, cascade),
    };
  } catch (error: unknown) {
    console.error("Unable to delete position:", error);

    return {
      status: "error",
      message:
        "The position could not be deleted. It may still be referenced by related records.",
    };
  }
}

function summarizeCascade(
  deletionCheck: Extract<PositionDeletionResult, { allowed: true }>,
): string {
  if (deletionCheck.cascade.length === 0) {
    return "";
  }

  return deletionCheck.cascade.map((item) => item.label).join("; ");
}
