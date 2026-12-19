"use server";

import { readFile } from "node:fs/promises";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { ConcurrentChangeError, assertClaimed } from "@/src/lib/db-concurrency";
import {
  employeeStorageFolderLabel,
  resolveStoredFileAbsolutePath,
  storeUploadedFile,
} from "@/src/lib/stored-file";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionContext } from "@/src/modules/auth/data/get-session-context";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  bothSignaturesComplete,
  canActivateContract,
  canApproveContract,
  canSignContract,
  canSubmitContract,
  statusAfterSignatureStarted,
} from "@/src/modules/hr/lib/contract-lifecycle";
import { createStoredFileRecord } from "@/src/modules/hr/lib/create-stored-file-record";
import { disposeContractStoredDocument } from "@/src/modules/hr/lib/dispose-contract-stored-document";
import { isStoredFileInVersionChain } from "@/src/modules/hr/lib/stored-file-version-chain";
import {
  CONTRACT_WORKFLOW_SETTING_CODE,
  parseContractWorkflowSettings,
} from "@/src/modules/hr/lib/contract-workflow-settings";
import { resolveEmployeeFileAttachmentAbsolutePath } from "@/src/modules/hr/lib/store-employee-file-attachment";
import { validateSignature } from "@/src/modules/signoff/lib/sign-off";
import { sha256Hex } from "@/src/modules/signoff/lib/store-policy-file";
import { activateEmploymentContractInTransaction } from "@/src/modules/hr/services/activate-employment-contract";
import { syncAssignedEmployeeAccessRoles } from "@/src/modules/hr/services/assign-employee-to-position";
import { revalidatePathsAfterContractActivate } from "@/src/modules/hr/lib/revalidate-after-contract-activate";
import { EMPLOYEE_FILE_FROZEN_MESSAGE } from "@/src/modules/hr/lib/employee-file-editable";
import {
  notifyContractActivated,
  notifyContractDecision,
  notifyContractPendingApproval,
  notifyContractReadyToActivate,
  notifyContractSignatureNeeded,
} from "@/src/modules/hr/services/notify-contract-lifecycle";

export type ContractLifecycleState = {
  status: "idle" | "error" | "success";
  message: string;
};

const CONTRACT_CHANGED_MESSAGE =
  "This contract was just updated by someone else. Refresh to see its current status.";

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function revalidateContractPaths(employeeId: string, contractId: string) {
  revalidatePathsAfterContractActivate(employeeId, contractId);
  revalidatePath("/contracts");
  revalidatePath("/me/contracts");
}

async function signerDisplayName(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { firstName: true, lastName: true },
  });
  return user ? `${user.firstName} ${user.lastName}` : "HR";
}

/** SHA-256 of the filed contract document, so the signature names the exact file. */
async function contractDocumentSha256(storageKey: string | null): Promise<string | null> {
  if (!storageKey) return null;
  try {
    const bytes = await readFile(resolveEmployeeFileAttachmentAbsolutePath(storageKey));
    return sha256Hex(bytes);
  } catch {
    return null;
  }
}

async function loadContractForLifecycle(contractId: string) {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return null;
  }

  return prisma.employmentContract.findFirst({
    where: {
      id: contractId,
      employee: { organizationId },
    },
    select: {
      id: true,
      employeeId: true,
      status: true,
      isCurrent: true,
      employeeSignedAt: true,
      orgSignedAt: true,
      approvedAt: true,
      documentStorageKey: true,
      employee: {
        select: {
          id: true,
          organizationId: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          preferredName: true,
          middleName: true,
          updatedAt: true,
          user: { select: { id: true } },
        },
      },
      approvalSteps: {
        orderBy: { stepNumber: "asc" },
        select: {
          id: true,
          stepNumber: true,
          status: true,
          approverUserId: true,
          approverPositionId: true,
        },
      },
    },
  });
}

export async function submitEmploymentContract(
  _previousState: ContractLifecycleState,
  formData: FormData,
): Promise<ContractLifecycleState> {
  const actor = await requireActor("contracts.manage", "people.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const contractId = textValue(formData, "contractId");
  const contract = await loadContractForLifecycle(contractId);

  if (!contract || !canSubmitContract(contract.status)) {
    return {
      status: "error",
      message: "Only draft contracts can be submitted for approval.",
    };
  }

  const workflowSetting = await prisma.domainSetting.findFirst({
    where: {
      organizationId: contract.employee.organizationId,
      settingCode: CONTRACT_WORKFLOW_SETTING_CODE,
    },
    select: { value: true },
  });
  const workflow = parseContractWorkflowSettings(workflowSetting?.value);
  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (transaction) => {
      const claimed = await transaction.employmentContract.updateMany({
        where: { id: contractId, status: contract.status },
        data:
          workflow.mode === "FINAL_APPROVER_POSITION" &&
          workflow.finalApproverPositionId
            ? { status: "PENDING_APPROVAL" }
            : {
                // Auto-approve (PEOPLE_MANAGE_AUTO) → APPROVED until first signature.
                status: "APPROVED",
                approvedAt: new Date(),
                approvedByUserId: actor.actor.userId,
              },
      });
      assertClaimed(claimed, CONTRACT_CHANGED_MESSAGE);

      if (
        workflow.mode === "FINAL_APPROVER_POSITION" &&
        workflow.finalApproverPositionId
      ) {
        await transaction.employmentContractApprovalStep.create({
          data: {
            contractId,
            stepNumber: 1,
            approverPositionId: workflow.finalApproverPositionId,
            status: "PENDING",
          },
        });
      }

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "SUBMIT",
          entityType: "EmploymentContract",
          entityId: contractId,
          description: `Submitted employment contract for ${contract.employee.employeeNumber}.`,
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });

    revalidateContractPaths(contract.employeeId, contractId);

    const employeePayload = {
      employeeNumber: contract.employee.employeeNumber,
      firstName: contract.employee.firstName,
      lastName: contract.employee.lastName,
      userId: contract.employee.user?.id ?? null,
    };

    if (
      workflow.mode === "FINAL_APPROVER_POSITION" &&
      workflow.finalApproverPositionId
    ) {
      await notifyContractPendingApproval({
        organizationId: contract.employee.organizationId,
        contractId,
        employeeId: contract.employeeId,
        employee: employeePayload,
        actorUserId: actor.actor.userId,
        approverPositionId: workflow.finalApproverPositionId,
      });
    } else {
      await notifyContractSignatureNeeded({
        organizationId: contract.employee.organizationId,
        contractId,
        employeeId: contract.employeeId,
        employee: employeePayload,
        missingParty: "both",
        actorUserId: actor.actor.userId,
      });
    }

    return { status: "success", message: "Contract submitted." };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ConcurrentChangeError) {
      return { status: "error", message: error.message };
    }
    console.error(error);
    return { status: "error", message: "The contract couldn't be sent for approval. Please try again." };
  }
}

export async function decideEmploymentContract(
  _previousState: ContractLifecycleState,
  formData: FormData,
): Promise<ContractLifecycleState> {
  const actor = await requireActor("contracts.manage", "people.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const contractId = textValue(formData, "contractId");
  const decision = textValue(formData, "decision");
  const comment = textValue(formData, "comment") || null;
  const contract = await loadContractForLifecycle(contractId);

  if (!contract || !canApproveContract(contract.status)) {
    return {
      status: "error",
      message: "This contract is not awaiting approval.",
    };
  }

  if (decision !== "APPROVE" && decision !== "REJECT") {
    return { status: "error", message: "Select approve or reject." };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const pendingStep = contract.approvalSteps.find((s) => s.status === "PENDING");

  try {
    await prisma.$transaction(async (transaction) => {
      const claimed = await transaction.employmentContract.updateMany({
        where: { id: contractId, status: contract.status },
        data:
          decision === "REJECT"
            ? { status: "DRAFT" }
            : {
                status: "APPROVED",
                approvedAt: new Date(),
                approvedByUserId: actor.actor.userId,
              },
      });
      assertClaimed(claimed, CONTRACT_CHANGED_MESSAGE);

      if (pendingStep) {
        await transaction.employmentContractApprovalStep.update({
          where: { id: pendingStep.id },
          data: {
            status: decision === "APPROVE" ? "APPROVED" : "REJECTED",
            approverUserId: actor.actor.userId,
            decidedAt: new Date(),
            decisionComment: comment,
          },
        });
      }

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: decision === "APPROVE" ? "APPROVE" : "REJECT",
          entityType: "EmploymentContract",
          entityId: contractId,
          description: `${decision === "APPROVE" ? "Approved" : "Rejected"} employment contract for ${contract.employee.employeeNumber}.`,
          newValues: { decision, comment },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });

    revalidateContractPaths(contract.employeeId, contractId);

    const employeePayload = {
      employeeNumber: contract.employee.employeeNumber,
      firstName: contract.employee.firstName,
      lastName: contract.employee.lastName,
      userId: contract.employee.user?.id ?? null,
    };

    await notifyContractDecision({
      organizationId: contract.employee.organizationId,
      contractId,
      employeeId: contract.employeeId,
      employee: employeePayload,
      decision: decision as "APPROVE" | "REJECT",
      actorUserId: actor.actor.userId,
    });

    if (decision === "APPROVE") {
      await notifyContractSignatureNeeded({
        organizationId: contract.employee.organizationId,
        contractId,
        employeeId: contract.employeeId,
        employee: employeePayload,
        missingParty: "both",
        actorUserId: actor.actor.userId,
      });
    }

    return {
      status: "success",
      message:
        decision === "APPROVE" ? "Contract approved." : "Contract returned to draft.",
    };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ConcurrentChangeError) {
      return { status: "error", message: error.message };
    }
    console.error(error);
    return { status: "error", message: "Your decision couldn't be saved. Please try again." };
  }
}

export async function signEmploymentContract(
  _previousState: ContractLifecycleState,
  formData: FormData,
): Promise<ContractLifecycleState> {
  const party = textValue(formData, "party"); // employee | org
  const contractId = textValue(formData, "contractId");
  const session = await getSessionContext();

  if (!session.user?.isActive) {
    return { status: "error", message: "You must be signed in." };
  }

  const contract = await loadContractForLifecycle(contractId);

  if (!contract || !canSignContract(contract.status)) {
    return {
      status: "error",
      message: "This contract is not awaiting signature.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  if (party === "employee") {
    const isSelf =
      contract.employee.user?.id === session.user.id ||
      session.user.employeeId === contract.employeeId;

    if (!isSelf) {
      const actor = await requireActor("contracts.manage", "people.manage");
      if (!actor.ok) {
        return {
          status: "error",
          message: "Only the employee (or HR) can record employee acceptance.",
        };
      }
    }

    if (contract.employeeSignedAt) {
      return { status: "error", message: "Employee has already accepted." };
    }

    // The employee signs by ticking the agreement and typing their name; HR
    // recording it for them (a paper signature) is kept as "on behalf".
    let signedName: string;
    if (isSelf) {
      signedName = textValue(formData, "signedName").replace(/\s+/g, " ");
      const problem = validateSignature({
        agreed: formData.get("agree") === "on",
        typedName: signedName,
        person: contract.employee,
      });
      if (problem) {
        return { status: "error", message: problem };
      }
    } else {
      signedName = await signerDisplayName(session.user.id);
    }
    const documentSha256 = await contractDocumentSha256(contract.documentStorageKey);

    const signed = await prisma.$transaction(async (transaction) => {
      const claimed = await transaction.employmentContract.updateMany({
        where: { id: contractId, employeeSignedAt: null },
        data: {
          employeeSignedAt: new Date(),
          status: statusAfterSignatureStarted(contract.status),
          signedDate: new Date(),
        },
      });
      if (claimed.count === 0) {
        return false;
      }

      await transaction.employmentContractSignature.create({
        data: {
          contractId,
          party: "EMPLOYEE",
          userId: session.user!.id,
          signedName,
          onBehalf: !isSelf,
          documentSha256,
          ipAddress: metadata.ipAddress ?? null,
          userAgent: metadata.userAgent ?? null,
        },
      });

      await transaction.auditEvent.create({
        data: {
          userId: session.user!.id,
          moduleKey: "hr",
          action: "SIGN",
          entityType: "EmploymentContract",
          entityId: contractId,
          description: `Employee accepted employment contract for ${contract.employee.employeeNumber}.`,
          newValues: { party: "employee" },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
      return true;
    });
    if (!signed) {
      return { status: "error", message: "Employee has already accepted." };
    }
  } else if (party === "org") {
    const actor = await requireActor("contracts.manage", "people.manage");
    if (!actor.ok) {
      return { status: "error", message: actor.message };
    }

    if (contract.orgSignedAt) {
      return {
        status: "error",
        message: "Organization has already signed.",
      };
    }

    const signedName = textValue(formData, "signedName").replace(/\s+/g, " ");
    const signer = await prisma.user.findUnique({
      where: { id: actor.actor.userId },
      select: { firstName: true, lastName: true },
    });
    const problem = validateSignature({
      agreed: formData.get("agree") === "on",
      typedName: signedName,
      person: signer ?? { firstName: "", lastName: "" },
    });
    if (problem) {
      return { status: "error", message: problem };
    }
    const documentSha256 = await contractDocumentSha256(contract.documentStorageKey);

    const signed = await prisma.$transaction(async (transaction) => {
      const claimed = await transaction.employmentContract.updateMany({
        where: { id: contractId, orgSignedAt: null },
        data: {
          orgSignedAt: new Date(),
          status: statusAfterSignatureStarted(contract.status),
        },
      });
      if (claimed.count === 0) {
        return false;
      }

      await transaction.employmentContractSignature.create({
        data: {
          contractId,
          party: "ORGANIZATION",
          userId: actor.actor.userId,
          signedName,
          documentSha256,
          ipAddress: metadata.ipAddress ?? null,
          userAgent: metadata.userAgent ?? null,
        },
      });

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "SIGN",
          entityType: "EmploymentContract",
          entityId: contractId,
          description: `Organization signed employment contract for ${contract.employee.employeeNumber}.`,
          newValues: { party: "org" },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
      return true;
    });
    if (!signed) {
      return { status: "error", message: "Organization has already signed." };
    }
  } else {
    return { status: "error", message: "Choose whether this is for an employee or for the whole organisation." };
  }

  revalidateContractPaths(contract.employeeId, contractId);

  const refreshed = await prisma.employmentContract.findUnique({
    where: { id: contractId },
    select: {
      employeeSignedAt: true,
      orgSignedAt: true,
    },
  });
  const employeePayload = {
    employeeNumber: contract.employee.employeeNumber,
    firstName: contract.employee.firstName,
    lastName: contract.employee.lastName,
    userId: contract.employee.user?.id ?? null,
  };
  const actorUserId = session.user.id;

  const workflowSetting = await prisma.domainSetting.findFirst({
    where: {
      organizationId: contract.employee.organizationId,
      settingCode: CONTRACT_WORKFLOW_SETTING_CODE,
    },
    select: { value: true },
  });
  const workflow = parseContractWorkflowSettings(workflowSetting?.value);

  if (
    refreshed &&
    bothSignaturesComplete({
      employeeSignedAt: refreshed.employeeSignedAt,
      orgSignedAt: refreshed.orgSignedAt,
      requireDualSignature: workflow.requireDualSignature,
    })
  ) {
    await notifyContractReadyToActivate({
      organizationId: contract.employee.organizationId,
      contractId,
      employeeId: contract.employeeId,
      employee: employeePayload,
      actorUserId,
    });
  } else if (refreshed) {
    const missingParty = !refreshed.employeeSignedAt
      ? "employee"
      : !refreshed.orgSignedAt
        ? "org"
        : "both";
    await notifyContractSignatureNeeded({
      organizationId: contract.employee.organizationId,
      contractId,
      employeeId: contract.employeeId,
      employee: employeePayload,
      missingParty,
      actorUserId,
    });
  }

  return { status: "success", message: "Signature recorded." };
}

export async function activateEmploymentContract(
  _previousState: ContractLifecycleState,
  formData: FormData,
): Promise<ContractLifecycleState> {
  const actor = await requireActor("contracts.manage", "people.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const contractId = textValue(formData, "contractId");
  const contract = await loadContractForLifecycle(contractId);

  if (!contract || !canActivateContract(contract.status)) {
    return {
      status: "error",
      message: "This contract cannot be activated in its current status.",
    };
  }

  const workflowSetting = await prisma.domainSetting.findFirst({
    where: {
      organizationId: contract.employee.organizationId,
      settingCode: CONTRACT_WORKFLOW_SETTING_CODE,
    },
    select: { value: true },
  });
  const workflow = parseContractWorkflowSettings(workflowSetting?.value);

  if (
    contract.status !== "DRAFT" &&
    !bothSignaturesComplete({
      employeeSignedAt: contract.employeeSignedAt,
      orgSignedAt: contract.orgSignedAt,
      requireDualSignature: workflow.requireDualSignature,
    })
  ) {
    return {
      status: "error",
      message: workflow.requireDualSignature
        ? "Both employee and organization must accept before activation."
        : "A signature is required before activation.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    const result = await prisma.$transaction(
      async (transaction) =>
        activateEmploymentContractInTransaction(
          {
            contractId,
            employeeId: contract.employeeId,
            organizationId: contract.employee.organizationId,
            actorUserId: actor.actor.userId,
            audit: metadata,
            employeeUpdatedAt: contract.employee.updatedAt.toISOString(),
            applyAssignment: true,
          },
          transaction,
        ),
      { timeout: 20_000 },
    );

    if (result.needsAccessRoleSync) {
      try {
        await syncAssignedEmployeeAccessRoles(contract.employeeId);
      } catch (syncError) {
        console.error("Access-role sync failed after activate:", syncError);
      }
    }

    revalidateContractPaths(contract.employeeId, contractId);
    // Payroll roster / readiness / payslip covered by revalidateContractPaths

    if (result.historical) {
      return {
        status: "success",
        message:
          "Historical contract recorded as expired. It did not become the current contract or create leave balances.",
      };
    }

    if (result.scheduled) {
      return {
        status: "success",
        message:
          "Contract scheduled. It becomes current on its start date; the in-force period and salary stay on the current term until then.",
      };
    }

    let payrollMessage = "";
    try {
      const { syncPayrollReadinessAfterContractActivate } = await import(
        "@/src/modules/hr/services/sync-payroll-readiness-after-activate"
      );
      const payrollSync = await syncPayrollReadinessAfterContractActivate({
        employeeId: contract.employeeId,
        organizationId: contract.employee.organizationId,
        actorUserId: actor.actor.userId,
        contractId,
      });

      if (payrollSync.payrollTaskCompleted) {
        payrollMessage = " Payroll readiness onboarding task completed.";
      } else if (!payrollSync.payrollReady) {
        payrollMessage =
          " Payroll setup still needs attention — check your notifications.";
      }
    } catch (payrollError) {
      console.error(
        "Payroll readiness sync failed after activate:",
        payrollError,
      );
    }

    await notifyContractActivated({
      contractId,
      employeeId: contract.employeeId,
      employee: {
        employeeNumber: contract.employee.employeeNumber,
        firstName: contract.employee.firstName,
        lastName: contract.employee.lastName,
        userId: contract.employee.user?.id ?? null,
      },
      actorUserId: actor.actor.userId,
    });

    return {
      status: "success",
      message: `Contract activated.${payrollMessage}`,
    };
  } catch (error) {
    unstable_rethrow(error);
    console.error(error);

    if (
      error instanceof Error &&
      error.message.startsWith("CONTRACT_PERIOD_OVERLAP:")
    ) {
      const label = error.message.slice("CONTRACT_PERIOD_OVERLAP:".length);
      return {
        status: "error",
        message: `This period overlaps contract ${label}. Activate a non-overlapping term, or amend the existing contract in place.`,
      };
    }

    return { status: "error", message: "The contract couldn't be made active. Please try again." };
  }
}

export async function uploadEmploymentContractDocument(
  _previousState: ContractLifecycleState,
  formData: FormData,
): Promise<ContractLifecycleState> {
  const actor = await requireActor("contracts.manage", "people.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const contractId = textValue(formData, "contractId");
  const file = formData.get("document");

  if (!(file instanceof File) || file.size <= 0) {
    return { status: "error", message: "Choose a PDF or document to upload." };
  }

  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const contract = await prisma.employmentContract.findFirst({
    where: { id: contractId, employee: { organizationId } },
    select: {
      id: true,
      employeeId: true,
      documentStorageKey: true,
      storedFileId: true,
      employee: {
        select: {
          organizationId: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          fileFrozenAt: true,
        },
      },
    },
  });

  if (!contract) {
    return { status: "error", message: "We couldn't find this contract. It may have been deleted — refresh the page." };
  }

  if (contract.employee.fileFrozenAt) {
    return {
      status: "error",
      message: EMPLOYEE_FILE_FROZEN_MESSAGE,
    };
  }

  const previousStorageKey = contract.documentStorageKey;
  const previousStoredFileId = contract.storedFileId;
  const metadata = await getAuditRequestMetadata(formData);
  const employeeFolder = employeeStorageFolderLabel(contract.employee);
  const storageKey = `employee-file/${employeeFolder}/contracts/${contractId}-${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80)}`;

  try {
    const stored = await storeUploadedFile({
      storageKey,
      file,
      resolveAbsolutePath: (key) =>
        resolveStoredFileAbsolutePath(key, "employee-file"),
    });

    const storedFileId = await createStoredFileRecord({
      organizationId: contract.employee.organizationId,
      meta: stored,
      uploadedByUserId: actor.actor.userId,
      replacesFileId: previousStoredFileId,
    });

    await prisma.employmentContract.update({
      where: { id: contractId },
      data: {
        documentStorageKey: stored.storageKey,
        documentFileName: stored.fileName,
        documentMimeType: stored.mimeType,
        documentSize: stored.fileSize,
        storedFileId,
      },
    });

    await prisma.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "hr",
        action: "UPLOAD",
        entityType: "EmploymentContract",
        entityId: contractId,
        description: `Uploaded contract document for ${contract.employee.employeeNumber}.`,
        newValues: {
          fileName: stored.fileName,
          storageKey: stored.storageKey,
          storedFileId,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });

    // Keep prior StoredFile rows for version history. Only dispose legacy
    // documents that never had a StoredFile record.
    if (
      !previousStoredFileId &&
      previousStorageKey &&
      previousStorageKey !== stored.storageKey
    ) {
      try {
        await disposeContractStoredDocument({
          storedFileId: null,
          storageKey: previousStorageKey,
        });
      } catch (cleanupError) {
        console.error(
          "Failed to clean up previous legacy contract document:",
          cleanupError,
        );
      }
    }

    revalidateContractPaths(contract.employeeId, contractId);
    return { status: "success", message: "Document uploaded." };
  } catch (error) {
    console.error(error);
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "The contract document couldn't be uploaded. Please try again.",
    };
  }
}

/**
 * Re-point the contract's current document at a prior StoredFile in its
 * version family. Does not delete binaries or rewrite the replacesFileId chain.
 */
export async function restoreEmploymentContractDocumentVersion(
  _previousState: ContractLifecycleState,
  formData: FormData,
): Promise<ContractLifecycleState> {
  const actor = await requireActor("contracts.manage", "people.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const contractId = textValue(formData, "contractId");
  const storedFileId = textValue(formData, "storedFileId");

  if (!contractId || !storedFileId) {
    return { status: "error", message: "Choose a document version to restore." };
  }

  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return {
      status: "error",
      message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.",
    };
  }

  const contract = await prisma.employmentContract.findFirst({
    where: { id: contractId, employee: { organizationId } },
    select: {
      id: true,
      employeeId: true,
      storedFileId: true,
      employee: {
        select: {
          employeeNumber: true,
          fileFrozenAt: true,
        },
      },
    },
  });

  if (!contract) {
    return { status: "error", message: "We couldn't find this contract. It may have been deleted — refresh the page." };
  }

  if (contract.employee.fileFrozenAt) {
    return {
      status: "error",
      message: EMPLOYEE_FILE_FROZEN_MESSAGE,
    };
  }

  if (!contract.storedFileId) {
    return {
      status: "error",
      message: "This contract has no versioned document to restore from.",
    };
  }

  if (contract.storedFileId === storedFileId) {
    return { status: "success", message: "That version is already current." };
  }

  const inChain = await isStoredFileInVersionChain(
    contract.storedFileId,
    storedFileId,
  );
  if (!inChain) {
    return {
      status: "error",
      message: "That file is not part of this contract’s document history.",
    };
  }

  const prior = await prisma.storedFile.findFirst({
    where: { id: storedFileId, organizationId },
    select: {
      id: true,
      storageKey: true,
      fileName: true,
      mimeType: true,
      fileSize: true,
      archivedAt: true,
    },
  });

  if (!prior || prior.archivedAt) {
    return {
      status: "error",
      message: "That version is no longer available to restore.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const previousStoredFileId = contract.storedFileId;

  await prisma.employmentContract.update({
    where: { id: contractId },
    data: {
      documentStorageKey: prior.storageKey,
      documentFileName: prior.fileName,
      documentMimeType: prior.mimeType,
      documentSize: prior.fileSize,
      storedFileId: prior.id,
    },
  });

  await prisma.auditEvent.create({
    data: {
      userId: actor.actor.userId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "EmploymentContract",
      entityId: contractId,
      description: `Restored contract document version for ${contract.employee.employeeNumber}.`,
      oldValues: { storedFileId: previousStoredFileId },
      newValues: {
        storedFileId: prior.id,
        fileName: prior.fileName,
        storageKey: prior.storageKey,
      },
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      clientHostName: metadata.clientHostName,
    },
  });

  revalidateContractPaths(contract.employeeId, contractId);
  return { status: "success", message: "Document version restored." };
}
