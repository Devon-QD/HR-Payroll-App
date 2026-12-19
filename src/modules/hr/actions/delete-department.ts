"use server";

import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recheckAfterStructureChange } from "@/src/modules/governance/services/upkeep";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { RECORD_DELETION_OFF_MESSAGE } from "@/src/modules/admin/lib/record-deletion";
import {
  departmentDeleteRemoves,
  loadDepartmentDeletion,
} from "@/src/modules/hr/data/department-deletion";

export type DeleteDepartmentState = {
  status: "idle" | "error";
  message: string;
};

export type DepartmentDeletionPreview =
  | { ok: true; name: string; removes: string[] }
  | { ok: false; message: string };

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * What deleting the department would do, or the plain reasons it cannot be
 * deleted, for the confirmation before anything is clicked.
 */
export async function previewDepartmentDeletion(
  departmentId: string,
): Promise<DepartmentDeletionPreview> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) return { ok: false, message: actor.message };

  const id = typeof departmentId === "string" ? departmentId.trim() : "";
  if (!id) return { ok: false, message: "Department details are missing." };

  const organizationId = await requireSessionOrganizationId();
  if (!(await isRecordDeletionAllowed(organizationId))) return { ok: false, message: RECORD_DELETION_OFF_MESSAGE };

  const context = await loadDepartmentDeletion(organizationId, id);
  if (!context) return { ok: false, message: "The department no longer exists." };
  if (!context.deletionCheck.allowed) return { ok: false, message: context.deletionCheck.reason };

  return {
    ok: true,
    name: context.department.name,
    removes: departmentDeleteRemoves({
      positionCount: context.positionIds.length,
      jobDescriptionCount: context.jobDescriptionCount,
      reportingOverrideCount: context.reportingOverrideCount,
    }),
  };
}

/**
 * Deletes an empty, unused department. Job history, contracts, positions in
 * use and everything else that names the department stop the delete; nothing
 * else is removed or rewritten except its own unused positions (with their
 * job descriptions), checked the same way as deleting a position.
 */
export async function deleteDepartment(
  _previousState: DeleteDepartmentState,
  formData: FormData,
): Promise<DeleteDepartmentState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const departmentId = textValue(formData, "departmentId");
  const confirmed = formData.get("confirmed") === "on";

  if (!departmentId) {
    return {
      status: "error",
      message: "Department details are missing.",
    };
  }

  if (!confirmed) {
    return {
      status: "error",
      message: "Confirm that this department should be permanently deleted.",
    };
  }

  const organizationId = await requireSessionOrganizationId();
  if (!(await isRecordDeletionAllowed(organizationId))) {
    return { status: "error", message: RECORD_DELETION_OFF_MESSAGE };
  }

  const context = await loadDepartmentDeletion(organizationId, departmentId);

  if (!context) {
    return {
      status: "error",
      message: "The department no longer exists.",
    };
  }

  const { department, positionIds, deletionCheck } = context;

  if (!deletionCheck.allowed) {
    return {
      status: "error",
      message: deletionCheck.reason,
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (transaction) => {
      if (positionIds.length > 0) {
        // The same clean-up as deleting a position: only pointers at these
        // seats are cleared; no history row is removed.
        await transaction.position.updateMany({
          where: { reportsToPositionId: { in: positionIds } },
          data: { reportsToPositionId: null },
        });

        await transaction.position.updateMany({
          where: { headOfDepartmentPositionId: { in: positionIds } },
          data: { headOfDepartmentPositionId: null },
        });

        await transaction.employeeAssignment.updateMany({
          where: { reportsToPositionId: { in: positionIds } },
          data: { reportsToPositionId: null },
        });

        await transaction.userRole.updateMany({
          where: { sourcePositionId: { in: positionIds } },
          data: { sourcePositionId: null },
        });

        const jobDescriptions = await transaction.positionJobDescription.findMany({
          where: { positionId: { in: positionIds } },
          select: { id: true },
        });
        const jobDescriptionIds = jobDescriptions.map((row) => row.id);

        if (jobDescriptionIds.length > 0) {
          await transaction.employeeAssignment.updateMany({
            where: { jobDescriptionId: { in: jobDescriptionIds } },
            data: { jobDescriptionId: null },
          });
          await transaction.positionJobDescription.deleteMany({
            where: { id: { in: jobDescriptionIds } },
          });
        }

        await transaction.position.deleteMany({
          where: { id: { in: positionIds }, departmentId: department.id },
        });
      }

      await transaction.department.delete({
        where: {
          id: department.id,
        },
      });

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          organizationId: department.organizationId,
          moduleKey: "hr",
          action: "DELETE",
          entityType: "Department",
          entityId: department.id,
          description: `Deleted department ${department.name}.`,
          oldValues: {
            name: department.name,
            code: department.code,
            description: department.description,
            isActive: department.isActive,
            deletedPositions: department.positions.map((position) => position.title),
            deletedJobDescriptionCount: context.jobDescriptionCount,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });

    await recheckAfterStructureChange(department.organizationId);
    revalidatePath("/people/structure");
    revalidatePath("/people/structure/chart");
    revalidatePath("/people");
    revalidatePath(`/people/structure/departments/${departmentId}`);
    revalidatePath(`/people/structure/departments/${departmentId}/edit`);

    redirect("/people/structure");
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") {
      throw error;
    }

    console.error("Unable to delete department:", error);

    return {
      status: "error",
      message:
        "The department could not be deleted because something else still uses it. Switch it off instead: Edit department and untick “Department is active”.",
    };
  }
}
