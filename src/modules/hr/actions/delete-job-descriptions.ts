"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type DeleteJobDescriptionsFormState = {
  status: "idle" | "error" | "success";
  message: string;
  deletedCount?: number;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function revalidateAfterJobDescriptionDelete() {
  revalidatePath("/people/structure/job-descriptions");
  revalidatePath("/people/structure");
  revalidatePath("/people/employees");
  revalidatePath("/people");
  revalidatePath("/contracts");
  revalidatePath("/me");
  revalidatePath("/me/job-description");
}

export async function deleteAllJobDescriptions(
  _previousState: DeleteJobDescriptionsFormState,
  formData: FormData,
): Promise<DeleteJobDescriptionsFormState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  if (formData.get("confirmed") !== "on") {
    return {
      status: "error",
      message: "Confirm that every job description should be permanently deleted.",
    };
  }

  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return {
      status: "error",
      message: "No organization is associated with this session.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    const deletedCount = await prisma.$transaction(async (transaction) => {
      const rows = await transaction.positionJobDescription.findMany({
        where: {
          position: {
            department: {
              organizationId,
            },
          },
        },
        select: {
          id: true,
        },
      });

      const jobDescriptionIds = rows.map((row) => row.id);

      if (jobDescriptionIds.length === 0) {
        return 0;
      }

      await transaction.employeeAssignment.updateMany({
        where: {
          jobDescriptionId: { in: jobDescriptionIds },
        },
        data: {
          jobDescriptionId: null,
        },
      });

      await transaction.performanceAppraisal.updateMany({
        where: {
          jobDescriptionId: { in: jobDescriptionIds },
        },
        data: {
          jobDescriptionId: null,
        },
      });

      await transaction.employmentContract.updateMany({
        where: {
          jobDescriptionId: { in: jobDescriptionIds },
        },
        data: {
          jobDescriptionId: null,
        },
      });

      await transaction.jobDescriptionCriterion.deleteMany({
        where: {
          jobDescriptionId: { in: jobDescriptionIds },
        },
      });

      await transaction.positionJobDescription.deleteMany({
        where: {
          id: { in: jobDescriptionIds },
        },
      });

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "DELETE",
          entityType: "PositionJobDescription",
          entityId: organizationId,
          description: `Deleted ${jobDescriptionIds.length} job description${
            jobDescriptionIds.length === 1 ? "" : "s"
          }.`,
          oldValues: {
            deletedCount: jobDescriptionIds.length,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });

      return jobDescriptionIds.length;
    });

    revalidateAfterJobDescriptionDelete();

    return {
      status: "success",
      message:
        deletedCount === 0
          ? "There were no job descriptions to delete."
          : `Deleted ${deletedCount} job description${
              deletedCount === 1 ? "" : "s"
            }.`,
      deletedCount,
    };
  } catch (error: unknown) {
    console.error("Unable to delete job descriptions:", error);

    return {
      status: "error",
      message: "The job descriptions could not be deleted.",
    };
  }
}

export async function deleteJobDescription(
  _previousState: DeleteJobDescriptionsFormState,
  formData: FormData,
): Promise<DeleteJobDescriptionsFormState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  if (formData.get("confirmed") !== "on") {
    return {
      status: "error",
      message: "Confirm that this job description should be permanently deleted.",
    };
  }

  const id = textValue(formData, "id");
  const organizationId = await getSessionOrganizationId();

  if (!id || !organizationId) {
    return {
      status: "error",
      message: "The job description no longer exists.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    const deleted = await prisma.$transaction(async (transaction) => {
      const current = await transaction.positionJobDescription.findFirst({
        where: {
          id,
          position: {
            department: {
              organizationId,
            },
          },
        },
        select: {
          id: true,
          title: true,
          versionNumber: true,
          positionId: true,
        },
      });

      if (!current) {
        return null;
      }

      await transaction.employeeAssignment.updateMany({
        where: { jobDescriptionId: current.id },
        data: { jobDescriptionId: null },
      });
      await transaction.performanceAppraisal.updateMany({
        where: { jobDescriptionId: current.id },
        data: { jobDescriptionId: null },
      });
      await transaction.employmentContract.updateMany({
        where: { jobDescriptionId: current.id },
        data: { jobDescriptionId: null },
      });
      await transaction.jobDescriptionCriterion.deleteMany({
        where: { jobDescriptionId: current.id },
      });
      await transaction.positionJobDescription.delete({
        where: { id: current.id },
      });

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "DELETE",
          entityType: "PositionJobDescription",
          entityId: current.id,
          description: `Deleted job description version ${current.versionNumber} (${current.title}).`,
          oldValues: {
            positionId: current.positionId,
            versionNumber: current.versionNumber,
            title: current.title,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });

      return current;
    });

    if (!deleted) {
      return {
        status: "error",
        message: "The job description no longer exists.",
      };
    }

    revalidateAfterJobDescriptionDelete();
    revalidatePath(
      `/people/structure/positions/${deleted.positionId}/job-descriptions`,
    );
    revalidatePath(`/people/structure/positions/${deleted.positionId}`);

    return {
      status: "success",
      message: `Deleted ${deleted.title}.`,
      deletedCount: 1,
    };
  } catch (error: unknown) {
    console.error("Unable to delete job description:", error);

    return {
      status: "error",
      message: "The job description could not be deleted.",
    };
  }
}
