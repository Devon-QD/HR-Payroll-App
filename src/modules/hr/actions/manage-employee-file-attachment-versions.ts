"use server";

import { refresh, revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import {
  EMPLOYEE_FILE_FROZEN_MESSAGE,
  isEmployeeFileFrozen,
} from "@/src/modules/hr/lib/employee-file-editable";
import { resolveRestorableStoredFileVersion } from "@/src/modules/hr/lib/restore-stored-file-pointer";

export type AttachmentVersionActionState = {
  status: "idle" | "error" | "success";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function revalidateEmployeeFilePaths(employeeId: string) {
  revalidatePath(`/people/employees/${employeeId}/documents`);
  revalidatePath(`/people/employees/${employeeId}`);
  revalidatePath("/me/documents");
  revalidatePath("/me");
  refresh();
}

async function requirePeopleManage() {
  const actor = await requireActor("people.manage");
  if (!actor.ok) {
    return { ok: false as const, message: actor.message };
  }
  return { ok: true as const, userId: actor.actor.userId };
}

export async function restoreEmployeeCredentialAttachmentVersion(
  _previousState: AttachmentVersionActionState,
  formData: FormData,
): Promise<AttachmentVersionActionState> {
  const access = await requirePeopleManage();
  if (!access.ok) {
    return { status: "error", message: access.message };
  }

  const employeeId = textValue(formData, "employeeId");
  const credentialId = textValue(formData, "credentialId");
  const storedFileId = textValue(formData, "storedFileId");

  if (!employeeId || !credentialId || !storedFileId) {
    return { status: "error", message: "Choose a document version to restore." };
  }

  const credential = await prisma.employeeCredential.findFirst({
    where: { id: credentialId, employeeId },
    select: {
      id: true,
      name: true,
      storedFileId: true,
      organizationId: true,
      employee: { select: { fileFrozenAt: true, employeeNumber: true } },
    },
  });

  if (!credential) {
    return { status: "error", message: "We couldn't find this credential. It may have been deleted — refresh the page." };
  }

  if (isEmployeeFileFrozen(credential.employee.fileFrozenAt)) {
    return { status: "error", message: EMPLOYEE_FILE_FROZEN_MESSAGE };
  }

  const resolved = await resolveRestorableStoredFileVersion({
    organizationId: credential.organizationId,
    currentStoredFileId: credential.storedFileId,
    targetStoredFileId: storedFileId,
  });

  if (!resolved.ok) {
    return { status: "error", message: resolved.message };
  }

  if (resolved.alreadyCurrent) {
    return { status: "success", message: "That version is already current." };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const previousStoredFileId = credential.storedFileId;

  await prisma.employeeCredential.update({
    where: { id: credential.id },
    data: resolved.fields,
  });

  await prisma.auditEvent.create({
    data: {
      userId: access.userId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "EmployeeCredential",
      entityId: credential.id,
      description: `Restored credential attachment version for ${credential.employee.employeeNumber}.`,
      oldValues: { storedFileId: previousStoredFileId },
      newValues: {
        storedFileId: resolved.fields.storedFileId,
        fileName: resolved.fields.fileName,
      },
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      clientHostName: metadata.clientHostName,
    },
  });

  revalidateEmployeeFilePaths(employeeId);
  return { status: "success", message: "Document version restored." };
}

export async function restoreEmployeeTrainingAttachmentVersion(
  _previousState: AttachmentVersionActionState,
  formData: FormData,
): Promise<AttachmentVersionActionState> {
  const access = await requirePeopleManage();
  if (!access.ok) {
    return { status: "error", message: access.message };
  }

  const employeeId = textValue(formData, "employeeId");
  const trainingId = textValue(formData, "trainingId");
  const storedFileId = textValue(formData, "storedFileId");

  if (!employeeId || !trainingId || !storedFileId) {
    return { status: "error", message: "Choose a document version to restore." };
  }

  const record = await prisma.employeeTrainingRecord.findFirst({
    where: { id: trainingId, employeeId },
    select: {
      id: true,
      courseName: true,
      storedFileId: true,
      organizationId: true,
      employee: { select: { fileFrozenAt: true, employeeNumber: true } },
    },
  });

  if (!record) {
    return { status: "error", message: "We couldn't find this training record. It may have been deleted — refresh the page." };
  }

  if (isEmployeeFileFrozen(record.employee.fileFrozenAt)) {
    return { status: "error", message: EMPLOYEE_FILE_FROZEN_MESSAGE };
  }

  const resolved = await resolveRestorableStoredFileVersion({
    organizationId: record.organizationId,
    currentStoredFileId: record.storedFileId,
    targetStoredFileId: storedFileId,
  });

  if (!resolved.ok) {
    return { status: "error", message: resolved.message };
  }

  if (resolved.alreadyCurrent) {
    return { status: "success", message: "That version is already current." };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const previousStoredFileId = record.storedFileId;

  await prisma.employeeTrainingRecord.update({
    where: { id: record.id },
    data: resolved.fields,
  });

  await prisma.auditEvent.create({
    data: {
      userId: access.userId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "EmployeeTrainingRecord",
      entityId: record.id,
      description: `Restored training attachment version for ${record.employee.employeeNumber}.`,
      oldValues: { storedFileId: previousStoredFileId },
      newValues: {
        storedFileId: resolved.fields.storedFileId,
        fileName: resolved.fields.fileName,
      },
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      clientHostName: metadata.clientHostName,
    },
  });

  revalidateEmployeeFilePaths(employeeId);
  return { status: "success", message: "Document version restored." };
}

export async function restoreEmployeeQualificationAttachmentVersion(
  _previousState: AttachmentVersionActionState,
  formData: FormData,
): Promise<AttachmentVersionActionState> {
  const access = await requirePeopleManage();
  if (!access.ok) {
    return { status: "error", message: access.message };
  }

  const employeeId = textValue(formData, "employeeId");
  const documentId = textValue(formData, "documentId");
  const storedFileId = textValue(formData, "storedFileId");

  if (!employeeId || !documentId || !storedFileId) {
    return { status: "error", message: "Choose a document version to restore." };
  }

  const document = await prisma.employeeQualificationDocument.findFirst({
    where: { id: documentId, employeeId },
    select: {
      id: true,
      title: true,
      storedFileId: true,
      organizationId: true,
      employee: { select: { fileFrozenAt: true, employeeNumber: true } },
    },
  });

  if (!document) {
    return { status: "error", message: "We couldn't find this qualification document. It may have been deleted — refresh the page." };
  }

  if (isEmployeeFileFrozen(document.employee.fileFrozenAt)) {
    return { status: "error", message: EMPLOYEE_FILE_FROZEN_MESSAGE };
  }

  const resolved = await resolveRestorableStoredFileVersion({
    organizationId: document.organizationId,
    currentStoredFileId: document.storedFileId,
    targetStoredFileId: storedFileId,
  });

  if (!resolved.ok) {
    return { status: "error", message: resolved.message };
  }

  if (resolved.alreadyCurrent) {
    return { status: "success", message: "That version is already current." };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const previousStoredFileId = document.storedFileId;

  await prisma.employeeQualificationDocument.update({
    where: { id: document.id },
    data: resolved.fields,
  });

  await prisma.auditEvent.create({
    data: {
      userId: access.userId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "EmployeeQualificationDocument",
      entityId: document.id,
      description: `Restored qualification attachment version for ${document.employee.employeeNumber}.`,
      oldValues: { storedFileId: previousStoredFileId },
      newValues: {
        storedFileId: resolved.fields.storedFileId,
        fileName: resolved.fields.fileName,
      },
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      clientHostName: metadata.clientHostName,
    },
  });

  revalidateEmployeeFilePaths(employeeId);
  return { status: "success", message: "Document version restored." };
}

export async function restoreChecklistDirectAttachmentVersion(
  _previousState: AttachmentVersionActionState,
  formData: FormData,
): Promise<AttachmentVersionActionState> {
  const access = await requirePeopleManage();
  if (!access.ok) {
    return { status: "error", message: access.message };
  }

  const employeeId = textValue(formData, "employeeId");
  const checklistItemId = textValue(formData, "checklistItemId");
  const storedFileId = textValue(formData, "storedFileId");

  if (!employeeId || !checklistItemId || !storedFileId) {
    return { status: "error", message: "Choose a document version to restore." };
  }

  const item = await prisma.employeeFileChecklistItem.findFirst({
    where: { id: checklistItemId, employeeId },
    select: {
      id: true,
      itemType: true,
      storedFileId: true,
      organizationId: true,
      employee: { select: { fileFrozenAt: true, employeeNumber: true } },
    },
  });

  if (!item) {
    return { status: "error", message: "We couldn't find this checklist item. It may have been deleted — refresh the page." };
  }

  if (isEmployeeFileFrozen(item.employee.fileFrozenAt)) {
    return { status: "error", message: EMPLOYEE_FILE_FROZEN_MESSAGE };
  }

  const resolved = await resolveRestorableStoredFileVersion({
    organizationId: item.organizationId,
    currentStoredFileId: item.storedFileId,
    targetStoredFileId: storedFileId,
  });

  if (!resolved.ok) {
    return { status: "error", message: resolved.message };
  }

  if (resolved.alreadyCurrent) {
    return { status: "success", message: "That version is already current." };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const previousStoredFileId = item.storedFileId;

  await prisma.employeeFileChecklistItem.update({
    where: { id: item.id },
    data: resolved.fields,
  });

  await prisma.auditEvent.create({
    data: {
      userId: access.userId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "EmployeeFileChecklistItem",
      entityId: item.id,
      description: `Restored checklist attachment version for ${item.employee.employeeNumber}.`,
      oldValues: { storedFileId: previousStoredFileId, itemType: item.itemType },
      newValues: {
        storedFileId: resolved.fields.storedFileId,
        fileName: resolved.fields.fileName,
      },
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      clientHostName: metadata.clientHostName,
    },
  });

  revalidateEmployeeFilePaths(employeeId);
  return { status: "success", message: "Document version restored." };
}
