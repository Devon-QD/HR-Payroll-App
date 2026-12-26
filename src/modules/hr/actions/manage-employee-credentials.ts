"use server";

import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { releaseFromHistory } from "@/src/modules/hr/services/renew-document";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import {
  EMPLOYEE_FILE_FROZEN_MESSAGE,
  isEmployeeFileFrozen,
} from "@/src/modules/hr/lib/employee-file-editable";
import {
  storeVersionedEmployeeFileAttachment,
  versionedAttachmentUpdateData,
} from "@/src/modules/hr/lib/store-versioned-employee-file-attachment";
import { deleteEmployeeFileAttachment } from "@/src/modules/hr/lib/store-employee-file-attachment";

export type CredentialFormState = {
  status: "idle" | "error";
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

function checkboxValue(formData: FormData, key: string): boolean {
  const value = formData.get(key);
  return value === "on" || value === "true" || value === "1";
}

function revalidateCredentialPaths(employeeId: string) {
  revalidatePath(`/people/employees/${employeeId}/documents`);
  revalidatePath("/me/documents");
  revalidatePath("/me");
}

export async function createEmployeeCredential(
  _previousState: CredentialFormState,
  formData: FormData,
): Promise<CredentialFormState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const employeeId = textValue(formData, "employeeId");
  const name = textValue(formData, "name");
  const issuer = nullableText(formData, "issuer");
  const referenceNumber = nullableText(formData, "referenceNumber");
  const issueDate = parseDate(textValue(formData, "issueDate"));
  const expiryDate = parseDate(textValue(formData, "expiryDate"));
  const employeeVisible = checkboxValue(formData, "employeeVisible");

  const fieldErrors: Record<string, string> = {};

  if (name.length < 2) {
    fieldErrors.name = "Enter a credential name.";
  }

  if (issueDate && expiryDate && expiryDate < issueDate) {
    fieldErrors.expiryDate = "Expiry cannot be before the issue date.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      organizationId: true,
      firstName: true,
      lastName: true,
      employeeNumber: true,
      fileFrozenAt: true,
    },
  });

  if (!employee) {
    return { status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  }

  if (isEmployeeFileFrozen(employee.fileFrozenAt)) {
    return { status: "error", message: EMPLOYEE_FILE_FROZEN_MESSAGE };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const attachmentEntry = formData.get("attachment");
  const attachmentFile =
    attachmentEntry instanceof File && attachmentEntry.size > 0
      ? attachmentEntry
      : null;

  try {
    await prisma.$transaction(async (transaction) => {
      const created = await transaction.employeeCredential.create({
        data: {
          organizationId: employee.organizationId,
          employeeId: employee.id,
          name,
          issuer,
          referenceNumber,
          issueDate,
          expiryDate,
          employeeVisible,
          addedByUserId: actor.actor.userId,
        },
        select: { id: true },
      });

      if (attachmentFile) {
        const stored = await storeVersionedEmployeeFileAttachment(
          {
            organizationId: employee.organizationId,
            employee,
            recordType: "credentials",
            recordId: created.id,
            file: attachmentFile,
            uploadedByUserId: actor.actor.userId,
          },
          transaction,
        );

        await transaction.employeeCredential.update({
          where: { id: created.id },
          data: versionedAttachmentUpdateData(stored),
        });
      }

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "CREATE",
          entityType: "EmployeeCredential",
          entityId: created.id,
          description: `Added credential “${name}” for ${employee.firstName} ${employee.lastName}`,
          newValues: {
            name,
            expiryDate: expiryDate?.toISOString().slice(0, 10),
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });

      return created.id;
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "The licence or certificate couldn't be saved. Please try again.";
    return { status: "error", message };
  }

  revalidateCredentialPaths(employee.id);
  redirect(`/people/employees/${employee.id}/documents`);
}

export async function updateEmployeeCredential(
  _previousState: CredentialFormState,
  formData: FormData,
): Promise<CredentialFormState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const employeeId = textValue(formData, "employeeId");
  const credentialId = textValue(formData, "credentialId");
  const name = textValue(formData, "name");
  const issuer = nullableText(formData, "issuer");
  const referenceNumber = nullableText(formData, "referenceNumber");
  const issueDate = parseDate(textValue(formData, "issueDate"));
  const expiryDate = parseDate(textValue(formData, "expiryDate"));
  const employeeVisible = checkboxValue(formData, "employeeVisible");

  const fieldErrors: Record<string, string> = {};

  if (name.length < 2) {
    fieldErrors.name = "Enter a credential name.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const existing = await prisma.employeeCredential.findFirst({
    where: { id: credentialId, employeeId },
    select: {
      id: true,
      name: true,
      storageKey: true,
      fileName: true,
      mimeType: true,
      fileSize: true,
      storedFileId: true,
      organizationId: true,
      employee: {
        select: {
          employeeNumber: true,
          firstName: true,
          lastName: true,
          fileFrozenAt: true,
        },
      },
    },
  });

  if (!existing) {
    return { status: "error", message: "We couldn't find this licence or certificate. It may have been deleted — refresh the page." };
  }

  if (isEmployeeFileFrozen(existing.employee.fileFrozenAt)) {
    return { status: "error", message: EMPLOYEE_FILE_FROZEN_MESSAGE };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const attachmentEntry = formData.get("attachment");
  const attachmentFile =
    attachmentEntry instanceof File && attachmentEntry.size > 0
      ? attachmentEntry
      : null;

  try {
    await prisma.$transaction(async (transaction) => {
      await transaction.employeeCredential.update({
        where: { id: existing.id },
        data: {
          name,
          issuer,
          referenceNumber,
          issueDate,
          expiryDate,
          employeeVisible,
        },
      });

      if (attachmentFile) {
        const stored = await storeVersionedEmployeeFileAttachment(
          {
            organizationId: existing.organizationId,
            employee: existing.employee,
            recordType: "credentials",
            recordId: existing.id,
            file: attachmentFile,
            uploadedByUserId: actor.actor.userId,
            previousStoredFileId: existing.storedFileId,
            previousStorageKey: existing.storageKey,
            previousFileName: existing.fileName,
            previousMimeType: existing.mimeType,
            previousFileSize: existing.fileSize,
          },
          transaction,
        );

        await transaction.employeeCredential.update({
          where: { id: existing.id },
          data: versionedAttachmentUpdateData(stored),
        });
      }

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "UPDATE",
          entityType: "EmployeeCredential",
          entityId: existing.id,
          description: `Updated credential “${name}”`,
          oldValues: { name: existing.name },
          newValues: { name },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Your changes to the licence or certificate couldn't be saved. Please try again.";
    return { status: "error", message };
  }

  // Versioned uploads keep prior binaries; no delete of previous storage key.

  revalidateCredentialPaths(employeeId);
  redirect(`/people/employees/${employeeId}/documents`);
}

export async function deleteEmployeeCredential(
  formData: FormData,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return { ok: false, message: actor.message };
  }

  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { ok: false, message: deletion.message };

  const employeeId = textValue(formData, "employeeId");
  const credentialId = textValue(formData, "credentialId");

  const existing = await prisma.employeeCredential.findFirst({
    where: { id: credentialId, employeeId },
    select: {
      id: true,
      name: true,
      storageKey: true,
      storedFileId: true,
      employee: { select: { fileFrozenAt: true } },
    },
  });

  if (!existing) {
    return { ok: false, message: "We couldn't find this licence or certificate. It may have been deleted — refresh the page." };
  }

  if (isEmployeeFileFrozen(existing.employee.fileFrozenAt)) {
    return { ok: false, message: EMPLOYEE_FILE_FROZEN_MESSAGE };
  }

  const metadata = await getAuditRequestMetadata(formData);

  await prisma.$transaction(async (transaction) => {
    await releaseFromHistory(transaction, "credential", existing.id);
    await transaction.employeeCredential.delete({
      where: { id: existing.id },
    });

    await transaction.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "hr",
        action: "DELETE",
        entityType: "EmployeeCredential",
        entityId: existing.id,
        description: `Removed credential “${existing.name}”`,
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  });

  // Keep StoredFile version family for retention/audit. Only remove legacy
  // binaries that never received a StoredFile pointer.
  if (!existing.storedFileId && existing.storageKey) {
    await deleteEmployeeFileAttachment(existing.storageKey);
  }

  revalidateCredentialPaths(employeeId);
  return { ok: true };
}
