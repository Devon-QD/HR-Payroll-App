"use server";

import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { refresh, revalidatePath } from "next/cache";

import { releaseFromHistory } from "@/src/modules/hr/services/renew-document";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { clearEmployeeFileAttachmentFields } from "@/src/modules/hr/lib/employee-file-attachment-fields";
import {
  EMPLOYEE_FILE_FROZEN_MESSAGE,
  isEmployeeFileFrozen,
} from "@/src/modules/hr/lib/employee-file-editable";
import {
  checklistItemShortLabel,
  EMPLOYEE_FILE_CHECKLIST_ITEM_TYPES,
  type EmployeeFileChecklistItemType,
} from "@/src/modules/hr/lib/employee-file-checklist";
import {
  readDeleteReason,
  type DeleteEntryKind,
} from "@/src/modules/hr/lib/employee-file-delete";
import { deleteEmployeeFileAttachment } from "@/src/modules/hr/lib/store-employee-file-attachment";

export type DeleteEntryState = { status: "idle" | "error" | "success"; message: string };

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * HR deletes one entry from an employee file: a qualification, credential
 * or licence, training record, or the file on a résumé / duty-form slot.
 * The entry leaves the file; earlier stored copies stay in storage for the
 * audit trail, as with every other employee-file delete. Audited with the
 * reason given.
 */
export async function deleteEmployeeFileEntry(
  _previous: DeleteEntryState,
  formData: FormData,
): Promise<DeleteEntryState> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) return { status: "error", message: actor.message };

  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { status: "error", message: deletion.message };
  const organizationId = await getSessionOrganizationId();

  const employeeId = text(formData, "employeeId");
  const kind = text(formData, "kind") as DeleteEntryKind;
  const id = text(formData, "id");
  const reason = readDeleteReason(text(formData, "reason"), text(formData, "reasonNote"));
  if (!reason.ok) return { status: "error", message: reason.message };

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, ...(organizationId ? { organizationId } : {}) },
    select: { id: true, organizationId: true, fileFrozenAt: true },
  });
  if (!employee) return { status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  if (isEmployeeFileFrozen(employee.fileFrozenAt)) {
    return { status: "error", message: EMPLOYEE_FILE_FROZEN_MESSAGE };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const audit = (entityType: string, entityId: string, what: string) => ({
    userId: actor.actor.userId,
    organizationId: employee.organizationId,
    moduleKey: "hr",
    action: "DELETE" as const,
    entityType,
    entityId,
    description: `Deleted ${what} from the employee file (${reason.label}).`,
    oldValues: { reason: reason.label },
    ...metadata,
  });

  let legacyKey: string | null = null;
  let deleted: string;

  try {
    if (kind === "qualification") {
      const row = await prisma.employeeQualificationDocument.findFirst({
        where: { id, employeeId },
        select: { id: true, title: true, storageKey: true, storedFileId: true },
      });
      if (!row) return { status: "error", message: "We couldn't find this qualification. It may have been deleted — refresh the page." };
      await prisma.$transaction(async (tx) => {
        await tx.employeeQualificationDocument.delete({ where: { id: row.id } });
        await recordAuditEvent(tx, audit("EmployeeQualificationDocument", row.id, `qualification “${row.title}”`));
      });
      legacyKey = row.storedFileId ? null : row.storageKey;
      deleted = row.title;
    } else if (kind === "credential") {
      const row = await prisma.employeeCredential.findFirst({
        where: { id, employeeId },
        select: { id: true, name: true, storageKey: true, storedFileId: true },
      });
      if (!row) return { status: "error", message: "We couldn't find this record. It may have been deleted — refresh the page." };
      await prisma.$transaction(async (tx) => {
        // A required-document slot pointing at it goes back to the copy it replaced, else to Missing.
        await releaseFromHistory(tx, "credential", row.id);
        await tx.employeeCredential.delete({ where: { id: row.id } });
        await recordAuditEvent(tx, audit("EmployeeCredential", row.id, `“${row.name}”`));
      });
      legacyKey = row.storedFileId ? null : row.storageKey;
      deleted = row.name;
    } else if (kind === "training") {
      const row = await prisma.employeeTrainingRecord.findFirst({
        where: { id, employeeId },
        select: { id: true, courseName: true, storageKey: true, storedFileId: true },
      });
      if (!row) return { status: "error", message: "We couldn't find this training record. It may have been deleted — refresh the page." };
      await prisma.$transaction(async (tx) => {
        await releaseFromHistory(tx, "training", row.id);
        await tx.employeeTrainingRecord.delete({ where: { id: row.id } });
        await recordAuditEvent(tx, audit("EmployeeTrainingRecord", row.id, `training “${row.courseName}”`));
      });
      legacyKey = row.storedFileId ? null : row.storageKey;
      deleted = row.courseName;
    } else if (kind === "request") {
      const row = await prisma.employeeFileUpdateRequest.findFirst({
        where: { id, employeeId },
        select: { id: true, title: true, storageKey: true, storedFileId: true },
      });
      if (!row) return { status: "error", message: "We couldn't find this request. It may have been deleted — refresh the page." };
      await prisma.$transaction(async (tx) => {
        await tx.employeeFileUpdateRequest.delete({ where: { id: row.id } });
        await recordAuditEvent(tx, audit("EmployeeFileUpdateRequest", row.id, `the sent-in request “${row.title}”`));
      });
      legacyKey = row.storedFileId ? null : row.storageKey;
      deleted = row.title;
    } else if (kind === "slotFile") {
      const itemType = id as EmployeeFileChecklistItemType;
      if (!EMPLOYEE_FILE_CHECKLIST_ITEM_TYPES.includes(itemType)) {
        return { status: "error", message: "Unknown document." };
      }
      const row = await prisma.employeeFileChecklistItem.findUnique({
        where: { employeeId_itemType: { employeeId, itemType } },
        select: { id: true, storageKey: true, storedFileId: true, fileName: true },
      });
      if (!row?.storageKey && !row?.storedFileId) {
        return { status: "error", message: "There is no file to delete." };
      }
      const label = checklistItemShortLabel(itemType);
      await prisma.$transaction(async (tx) => {
        await tx.employeeFileChecklistItem.update({
          where: { id: row.id },
          data: {
            ...clearEmployeeFileAttachmentFields(),
            // An uploaded signed form marked the duty form signed; without it, it is not.
            ...(itemType === "ASSUMPTION_OF_DUTY"
              ? { assumptionOfDutySignedAt: null, assumptionOfDutyConfirmedByUserId: null }
              : {}),
          },
        });
        await recordAuditEvent(tx, audit("EmployeeFileChecklistItem", row.id, `the ${label.toLowerCase()} file “${row.fileName ?? "file"}”`));
      });
      legacyKey = row.storedFileId ? null : row.storageKey;
      deleted = label;
    } else {
      return { status: "error", message: "Unknown entry." };
    }
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : "It couldn't be deleted. Please try again.",
    };
  }

  // Keep stored version families for the audit trail; only legacy
  // binaries that never had a stored-file record are removed.
  if (legacyKey) await deleteEmployeeFileAttachment(legacyKey);

  revalidatePath(`/people/employees/${employeeId}/documents`);
  revalidatePath(`/people/employees/${employeeId}`);
  revalidatePath("/me/documents");
  refresh();
  return { status: "success", message: `Deleted “${deleted}”.` };
}
