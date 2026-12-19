"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";

export type AssignmentReportingFormState = {
  status: "idle" | "success" | "error";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Set or clear a per-assignment reports-to override.
 * Empty reportsToPositionId clears the override (fall back to position default).
 */
export async function updateAssignmentReporting(
  _previousState: AssignmentReportingFormState,
  formData: FormData,
): Promise<AssignmentReportingFormState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const assignmentId = textValue(formData, "assignmentId");
  const managerValue = textValue(formData, "reportsToPositionId");
  let reportsToPositionId = managerValue.length > 0 ? managerValue : null;

  if (!assignmentId) {
    return {
      status: "error",
      message: "Assignment details are missing.",
    };
  }

  const assignment = await prisma.employeeAssignment.findUnique({
    where: { id: assignmentId },
    select: {
      id: true,
      isCurrent: true,
      reportsToPositionId: true,
      employeeId: true,
      positionId: true,
      employee: {
        select: {
          firstName: true,
          lastName: true,
          organizationId: true,
        },
      },
      position: {
        select: {
          id: true,
          title: true,
          reportsToPositionId: true,
        },
      },
      reportsToPosition: {
        select: {
          id: true,
          title: true,
        },
      },
    },
  });

  if (!assignment || !assignment.isCurrent) {
    return {
      status: "error",
      message: "The current assignment no longer exists.",
    };
  }

  if (!assignment.positionId || !assignment.position) {
    return {
      status: "error",
      message: "This assignment has no position seat to override.",
    };
  }

  // Choosing the position's own line is the usual line: store no personal
  // line, so the person stays in their position on the chart.
  if (reportsToPositionId && reportsToPositionId === assignment.position.reportsToPositionId) {
    reportsToPositionId = null;
  }
  if (reportsToPositionId === assignment.reportsToPositionId) {
    return { status: "success", message: "No change." };
  }

  let managerTitle: string | null = null;

  if (reportsToPositionId) {
    if (reportsToPositionId === assignment.positionId) {
      return {
        status: "error",
        message: "An employee cannot report to their own position seat.",
      };
    }

    const proposedManager = await prisma.position.findUnique({
      where: { id: reportsToPositionId },
      select: {
        id: true,
        title: true,
        department: {
          select: { organizationId: true },
        },
      },
    });

    if (
      !proposedManager ||
      proposedManager.department.organizationId !==
        assignment.employee.organizationId
    ) {
      return {
        status: "error",
        message: "We couldn't use the reporting position you chose. Refresh the page and choose again.",
      };
    }

    managerTitle = proposedManager.title;
  }

  const metadata = await getAuditRequestMetadata(formData);
  const employeeName = `${assignment.employee.firstName} ${assignment.employee.lastName}`;

  try {
    await prisma.$transaction(async (transaction) => {
      await transaction.employeeAssignment.update({
        where: { id: assignmentId },
        data: { reportsToPositionId },
      });

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "UPDATE",
          entityType: "AssignmentReporting",
          entityId: assignmentId,
          description: reportsToPositionId
            ? `Set reporting override for ${employeeName} (${assignment.position!.title}) → ${managerTitle}.`
            : `Cleared reporting override for ${employeeName} (${assignment.position!.title}); using position default.`,
          oldValues: {
            reportsToPositionId: assignment.reportsToPositionId,
            reportsToPositionTitle: assignment.reportsToPosition?.title ?? null,
          },
          newValues: {
            reportsToPositionId,
            reportsToPositionTitle: managerTitle,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });

    revalidatePath("/people/structure");
    revalidatePath("/people/structure/chart");
    revalidatePath(`/people/structure/positions/${assignment.positionId}`);
    revalidatePath(`/people/employees/${assignment.employeeId}`);
    revalidatePath("/people/leave");

    return {
      status: "success",
      message: reportsToPositionId
        ? `${employeeName} now reports to ${managerTitle}.`
        : `${employeeName} now follows the usual line.`,
    };
  } catch (error: unknown) {
    console.error("Unable to update assignment reporting:", error);

    return {
      status: "error",
      message: "The assignment reporting override could not be updated.",
    };
  }
}
