"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import {
  isManualJobDescriptionSelection,
  normalizeJobTitle,
  resolveSubmittedJobDescriptionId,
} from "@/src/modules/hr/lib/contract-job-description";
import { findOrCreatePositionJobDescriptionStub } from "@/src/modules/hr/lib/find-or-create-job-description-stub";
import { hydrateStubJobDescriptions } from "@/src/modules/hr/lib/hydrate-stub-job-descriptions";
import { resolveCompleteJobDescription } from "@/src/modules/hr/lib/resolve-complete-job-description";

export type AttachJobDescriptionFormState = {
  status: "idle" | "error" | "success";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function attachJobDescriptionToContract(
  _previousState: AttachJobDescriptionFormState,
  formData: FormData,
): Promise<AttachJobDescriptionFormState> {
  const actor = await requireActor("contracts.manage", "people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const employeeId = textValue(formData, "employeeId");
  const contractId = textValue(formData, "contractId");
  const submittedJobDescriptionId = textValue(formData, "jobDescriptionId");
  const wantsManualJobDescription = isManualJobDescriptionSelection(
    submittedJobDescriptionId,
  );
  const jobDescriptionId = resolveSubmittedJobDescriptionId(
    submittedJobDescriptionId,
  );
  const submittedJobTitle = normalizeJobTitle(textValue(formData, "jobTitle"));

  if (!employeeId || !contractId) {
    return {
      status: "error",
      message: "Create a contract before attaching a job description.",
    };
  }

  const contract = await prisma.employmentContract.findFirst({
    where: {
      id: contractId,
      employeeId,
    },
    select: {
      id: true,
      isCurrent: true,
      startDate: true,
      positionId: true,
      jobTitle: true,
      employee: {
        select: {
          organizationId: true,
          positionId: true,
        },
      },
    },
  });

  if (!contract) {
    return {
      status: "error",
      message: "The contract no longer exists.",
    };
  }

  await prisma.$transaction((transaction) =>
    hydrateStubJobDescriptions(
      transaction,
      contract.employee.organizationId,
    ),
  );

  let nextJobDescriptionId: string | null = null;
  let nextJobTitle: string | null = null;

  if (jobDescriptionId) {
    const resolved = await resolveCompleteJobDescription(
      prisma,
      contract.employee.organizationId,
      jobDescriptionId,
    );

    if (!resolved) {
      return {
        status: "error",
        message: "Select a valid job description.",
      };
    }

    nextJobDescriptionId = resolved.id;
    nextJobTitle = resolved.title.trim() || null;
  } else if (wantsManualJobDescription) {
    const positionId = contract.positionId ?? contract.employee.positionId;
    const stubTitle =
      submittedJobTitle || normalizeJobTitle(contract.jobTitle);

    if (!positionId) {
      return {
        status: "error",
        message:
          "Assign a position on the contract before adding a job title.",
      };
    }

    if (!stubTitle) {
      return {
        status: "error",
        message: "Enter a job title until a catalog job description is available.",
      };
    }

    nextJobTitle = stubTitle;
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (transaction) => {
    if (wantsManualJobDescription && nextJobTitle) {
      const positionId = contract.positionId ?? contract.employee.positionId;
      if (positionId) {
        const stub = await findOrCreatePositionJobDescriptionStub(transaction, {
          positionId,
          title: nextJobTitle,
          effectiveFrom: contract.startDate,
        });
        await hydrateStubJobDescriptions(
          transaction,
          contract.employee.organizationId,
        );
        const resolved = await resolveCompleteJobDescription(
          transaction,
          contract.employee.organizationId,
          stub.id,
        );
        nextJobDescriptionId = resolved?.id ?? stub.id;
        nextJobTitle = resolved?.title ?? stub.title;
      }
    }

    await transaction.employmentContract.update({
      where: { id: contract.id },
      data: {
        jobDescriptionId: nextJobDescriptionId,
        ...(nextJobTitle ? { jobTitle: nextJobTitle } : {}),
      },
    });

    if (contract.isCurrent) {
      await transaction.employeeAssignment.updateMany({
        where: {
          employeeId,
          isCurrent: true,
        },
        data: {
          jobDescriptionId: nextJobDescriptionId,
        },
      });
    }

    await transaction.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "EmploymentContractJobDescription",
        entityId: contract.id,
        description: "Attached a job description to an employment contract.",
        newValues: {
          employeeId,
          contractId: contract.id,
          jobDescriptionId: nextJobDescriptionId,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
    });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "INVALID_JOB_TITLE") {
      return {
        status: "error",
        message:
          "Enter a job title until a catalog job description is available.",
      };
    }

    throw error;
  }

  revalidatePath(`/people/employees/${employeeId}`);
  revalidatePath(`/people/employees/${employeeId}/job-description`);
  revalidatePath(`/people/employees/${employeeId}/contracts`);
  revalidatePath(`/people/employees/${employeeId}/contracts/${contract.id}`);
  revalidatePath("/me/job-description");
  revalidatePath("/people/employees");
  revalidatePath("/people/structure/job-descriptions");

  return {
    status: "success",
    message: nextJobDescriptionId
      ? "Job description attached to this contract."
      : "Job description removed from this contract.",
  };
}
