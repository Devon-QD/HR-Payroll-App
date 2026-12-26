"use server";

import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { refresh, revalidatePath } from "next/cache";

import { releaseFromHistory } from "@/src/modules/hr/services/renew-document";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import {
  EMPLOYEE_FILE_FROZEN_MESSAGE,
  isEmployeeFileFrozen,
} from "@/src/modules/hr/lib/employee-file-editable";
import { deleteEmployeeFileAttachment } from "@/src/modules/hr/lib/store-employee-file-attachment";
import {
  storeVersionedEmployeeFileAttachment,
  versionedAttachmentUpdateData,
} from "@/src/modules/hr/lib/store-versioned-employee-file-attachment";

export type MyFileActionState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
};

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function date(formData: FormData, key: string): Date | null {
  const value = text(formData, key);
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** The signed-in employee's own file, if it can be changed. */
async function requireOwnFile() {
  const actor = await requireActor("people.profile.view_own");
  if (!actor.ok) return { ok: false as const, message: actor.message };
  const capabilities = actor.actor;
  if (!capabilities.employeeId) {
    return { ok: false as const, message: "You don't have an employee file yet. Ask HR to set one up for you." };
  }
  const employee = await prisma.employee.findUnique({
    where: { id: capabilities.employeeId },
    select: {
      id: true,
      organizationId: true,
      firstName: true,
      lastName: true,
      employeeNumber: true,
      fileFrozenAt: true,
    },
  });
  if (!employee) return { ok: false as const, message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  if (isEmployeeFileFrozen(employee.fileFrozenAt)) {
    return { ok: false as const, message: EMPLOYEE_FILE_FROZEN_MESSAGE };
  }
  return { ok: true as const, userId: capabilities.userId, employee };
}

function revalidateOwnFile(employeeId: string) {
  revalidatePath("/me/documents");
  revalidatePath("/me");
  revalidatePath(`/people/employees/${employeeId}/documents`);
  refresh();
}

/** An employee adds a credential or licence, with its copy, straight to their file. */
export async function addMyCredential(
  _previous: MyFileActionState,
  formData: FormData,
): Promise<MyFileActionState> {
  const access = await requireOwnFile();
  if (!access.ok) return { status: "error", message: access.message };
  const { employee, userId } = access;

  const name = text(formData, "name").slice(0, 160);
  const issuer = text(formData, "issuer").slice(0, 160) || null;
  const referenceNumber = text(formData, "referenceNumber").slice(0, 80) || null;
  const issueDate = date(formData, "issueDate");
  const expiryDate = date(formData, "expiryDate");
  const entry = formData.get("attachment");
  const file = entry instanceof File && entry.size > 0 ? entry : null;

  const fieldErrors: Record<string, string> = {};
  if (name.length < 2) fieldErrors.name = "Enter what it is, e.g. Driver's permit.";
  if (issueDate && expiryDate && expiryDate < issueDate) {
    fieldErrors.expiryDate = "Expiry cannot be before the issue date.";
  }
  if (!file) fieldErrors.attachment = "Attach a copy.";
  if (Object.keys(fieldErrors).length > 0) {
    return { status: "error", message: "Check the details.", fieldErrors };
  }

  const metadata = await getAuditRequestMetadata(formData);
  try {
    await prisma.$transaction(async (tx) => {
      const created = await tx.employeeCredential.create({
        data: {
          organizationId: employee.organizationId,
          employeeId: employee.id,
          name,
          issuer,
          referenceNumber,
          issueDate,
          expiryDate,
          employeeVisible: true,
          addedByUserId: userId,
        },
        select: { id: true },
      });
      const stored = await storeVersionedEmployeeFileAttachment(
        {
          organizationId: employee.organizationId,
          employee,
          recordType: "credentials",
          recordId: created.id,
          file: file!,
          uploadedByUserId: userId,
        },
        tx,
      );
      await tx.employeeCredential.update({
        where: { id: created.id },
        data: versionedAttachmentUpdateData(stored),
      });
      await recordAuditEvent(tx, {
        userId,
        organizationId: employee.organizationId,
        moduleKey: "hr",
        action: "CREATE",
        entityType: "EmployeeCredential",
        entityId: created.id,
        description: `${employee.firstName} ${employee.lastName} added “${name}” to their own file.`,
        newValues: { name, expiryDate: expiryDate?.toISOString().slice(0, 10) ?? null },
        ...metadata,
      });
    });
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : "It couldn't be saved. Please try again.",
    };
  }

  revalidateOwnFile(employee.id);
  return { status: "success", message: `Added “${name}” to your file.` };
}

/**
 * An employee deletes something they put on their own file: a credential
 * or ID copy they added, or a request they sent to HR. What HR filed stays.
 */
export async function deleteMyFileEntry(
  _previous: MyFileActionState,
  formData: FormData,
): Promise<MyFileActionState> {
  const access = await requireOwnFile();
  if (!access.ok) return { status: "error", message: access.message };

  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { status: "error", message: deletion.message };
  const { employee, userId } = access;
  const kind = text(formData, "kind");
  const id = text(formData, "id");
  const metadata = await getAuditRequestMetadata(formData);

  let legacyKey: string | null = null;
  let deleted: string;

  if (kind === "credential") {
    const row = await prisma.employeeCredential.findFirst({
      where: { id, employeeId: employee.id },
      select: { id: true, name: true, addedByUserId: true, storageKey: true, storedFileId: true },
    });
    if (!row) return { status: "error", message: "Not found." };
    if (row.addedByUserId !== userId) {
      return { status: "error", message: "HR filed this. Ask HR to remove it." };
    }
    await prisma.$transaction(async (tx) => {
      await releaseFromHistory(tx, "credential", row.id);
      await tx.employeeCredential.delete({ where: { id: row.id } });
      await recordAuditEvent(tx, {
        userId,
        organizationId: employee.organizationId,
        moduleKey: "hr",
        action: "DELETE",
        entityType: "EmployeeCredential",
        entityId: row.id,
        description: `${employee.firstName} ${employee.lastName} deleted “${row.name}” from their own file.`,
        ...metadata,
      });
    });
    legacyKey = row.storedFileId ? null : row.storageKey;
    deleted = row.name;
  } else if (kind === "request") {
    const row = await prisma.employeeFileUpdateRequest.findFirst({
      where: { id, employeeId: employee.id, requestedByUserId: userId },
      select: { id: true, title: true, storageKey: true, storedFileId: true },
    });
    if (!row) return { status: "error", message: "We couldn't find this request. It may have been deleted — refresh the page." };
    await prisma.$transaction(async (tx) => {
      await tx.employeeFileUpdateRequest.delete({ where: { id: row.id } });
      await recordAuditEvent(tx, {
        userId,
        organizationId: employee.organizationId,
        moduleKey: "hr",
        action: "DELETE",
        entityType: "EmployeeFileUpdateRequest",
        entityId: row.id,
        description: `${employee.firstName} ${employee.lastName} deleted their request “${row.title}”.`,
        ...metadata,
      });
    });
    legacyKey = row.storedFileId ? null : row.storageKey;
    deleted = row.title;
  } else {
    return { status: "error", message: "Unknown entry." };
  }

  // Stored copies stay for the audit trail; only legacy loose files go.
  if (legacyKey) await deleteEmployeeFileAttachment(legacyKey);
  revalidateOwnFile(employee.id);
  return { status: "success", message: `Deleted “${deleted}”.` };
}
