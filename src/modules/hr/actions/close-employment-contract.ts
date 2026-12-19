"use server";

import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { employeeOwnedInOrg } from "@/src/modules/auth/lib/tenant-scope";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  EmploymentContractStatus,
  EmploymentStatus,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { alertBoardAssetReturnsAfterChange } from "@/src/modules/assets/services/notify-board-asset-returns";

export type CloseContractFormState = {
  status: "idle" | "success" | "error" | "conflict";
  message: string;
  fieldErrors?: Record<string, string>;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function parseDate(value: string): Date | null {
  if (!value) {
    return null;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export async function closeEmploymentContract(
  _previousState: CloseContractFormState,
  formData: FormData,
): Promise<CloseContractFormState> {
  const actor = await requireActor("contracts.manage", "people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const employeeId = textValue(formData, "employeeId");
  const contractId = textValue(formData, "contractId");
  const submittedUpdatedAt = textValue(formData, "updatedAt");
  const closureStatusValue = textValue(formData, "closureStatus");
  const effectiveDate = parseDate(textValue(formData, "effectiveDate"));
  const terminationReason = nullableText(formData, "terminationReason");
  const documentReference = nullableText(formData, "documentReference");
  const updateEmployeeStatus = formData.get("updateEmployeeStatus") === "on";
  const employeeStatusValue = textValue(formData, "employeeStatus");
  const confirmed = formData.get("confirmed") === "on";
  // Home's decision card closes the contract without leaving Home.
  const stayOnPage = formData.get("stayOnPage") === "1";

  const permittedStatuses = new Set<EmploymentContractStatus>([
    EmploymentContractStatus.EXPIRED,
    EmploymentContractStatus.TERMINATED,
    EmploymentContractStatus.CANCELLED,
  ]);

  const fieldErrors: Record<string, string> = {};

  if (!permittedStatuses.has(closureStatusValue as EmploymentContractStatus)) {
    fieldErrors.closureStatus = "Select a valid closure type.";
  }

  if (!effectiveDate) {
    fieldErrors.effectiveDate = "Enter a valid effective date.";
  }

  if (closureStatusValue === "TERMINATED" && !terminationReason) {
    fieldErrors.terminationReason =
      "Enter the reason for terminating the contract.";
  }

  if (!confirmed) {
    fieldErrors.confirmed = "Confirm that the contract should be closed.";
  }

  if (
    updateEmployeeStatus &&
    !Object.values(EmploymentStatus).includes(
      employeeStatusValue as EmploymentStatus,
    )
  ) {
    fieldErrors.employeeStatus = "Select a valid employee status.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const contract = await prisma.employmentContract.findFirst({
    where: {
      id: contractId,
      ...employeeOwnedInOrg(await requireSessionOrganizationId()),
      employeeId,
    },
    include: {
      employee: {
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          employmentStatus: true,
        },
      },
    },
  });

  if (!contract) {
    return {
      status: "error",
      message: "The employment contract no longer exists.",
    };
  }

  if (!contract.isCurrent) {
    return {
      status: "error",
      message: "Only the current contract can be closed.",
    };
  }

  if (
    !submittedUpdatedAt ||
    contract.updatedAt.toISOString() !== submittedUpdatedAt
  ) {
    return {
      status: "conflict",
      message: "Someone else changed this contract while you were working. Refresh the page, then try again.",
    };
  }

  if (effectiveDate! < contract.startDate) {
    return {
      status: "error",
      message: "The closure date cannot be before the contract start date.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (transaction) => {
      const result = await transaction.employmentContract.updateMany({
        where: {
          id: contractId,
          employeeId,
          isCurrent: true,
          updatedAt: contract.updatedAt,
        },
        data: {
          status: closureStatusValue as EmploymentContractStatus,
          isCurrent: false,
          endDate:
            closureStatusValue === "EXPIRED"
              ? effectiveDate
              : (contract.endDate ?? effectiveDate),
          terminationDate:
            closureStatusValue === "TERMINATED" ? effectiveDate : null,
          terminationReason:
            closureStatusValue === "TERMINATED" ? terminationReason : null,
          documentReference: documentReference ?? contract.documentReference,
        },
      });

      if (result.count !== 1) {
        throw new Error("CONTRACT_CONFLICT");
      }

      if (updateEmployeeStatus) {
        await transaction.employee.update({
          where: {
            id: employeeId,
          },
          data: {
            employmentStatus: employeeStatusValue as EmploymentStatus,
            terminationDate:
              employeeStatusValue === EmploymentStatus.TERMINATED ||
              employeeStatusValue === EmploymentStatus.RETIRED
                ? effectiveDate
                : undefined,
          },
        });
      }

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "CLOSE",
          entityType: "EmploymentContract",
          entityId: contractId,
          description: `Closed employment contract for ${contract.employee.employeeNumber} — ${contract.employee.firstName} ${contract.employee.lastName}.`,
          oldValues: {
            status: contract.status,
            isCurrent: contract.isCurrent,
            endDate: contract.endDate,
            employmentStatus: contract.employee.employmentStatus,
          },
          newValues: {
            status: closureStatusValue,
            isCurrent: false,
            effectiveDate,
            terminationReason,
            documentReference,
            employeeStatus: updateEmployeeStatus
              ? employeeStatusValue
              : contract.employee.employmentStatus,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });

    // A Board member's term ended: alert the Asset Officer about held assets.
    await alertBoardAssetReturnsAfterChange(employeeId);

    revalidatePath("/contracts");
    revalidatePath("/people");
    revalidatePath(`/people/employees/${employeeId}`);
    revalidatePath(`/people/employees/${employeeId}/contracts`);
    revalidatePath(`/people/employees/${employeeId}/contracts/${contractId}`);
    revalidatePath("/");

    if (stayOnPage) {
      return { status: "success", message: "Contract closed." };
    }

    redirect(`/people/employees/${employeeId}/contracts/${contractId}`);
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") {
      throw error;
    }

    if (error instanceof Error && error.message === "CONTRACT_CONFLICT") {
      return {
        status: "conflict",
        message:
          "The contract changed while being closed. Refresh and try again.",
      };
    }

    console.error("Unable to close contract:", error);

    return {
      status: "error",
      message: "The employment contract could not be closed.",
    };
  }
}
