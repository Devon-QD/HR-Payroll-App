"use server";

import { refresh, revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { SELF_UPLOAD_CHECKLIST_ITEM_TYPES } from "@/src/modules/hr/lib/employee-file-delete";
import {
  type EmployeeFileChecklistItemType,
  EMPLOYEE_FILE_CHECKLIST_ITEM_TYPES,
  allowsNotApplicable,
  checklistCredentialDefaultName,
  supportsCredentialUpload,
  supportsDirectAttachment,
} from "@/src/modules/hr/lib/employee-file-checklist";
import {
  EMPLOYEE_FILE_FROZEN_MESSAGE,
  isEmployeeFileFrozen,
} from "@/src/modules/hr/lib/employee-file-editable";
import {
  storeVersionedEmployeeFileAttachment,
  versionedAttachmentUpdateData,
} from "@/src/modules/hr/lib/store-versioned-employee-file-attachment";

export type ChecklistActionState = {
  status: "idle" | "error" | "success";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function parseItemType(
  value: string,
): EmployeeFileChecklistItemType | null {
  return EMPLOYEE_FILE_CHECKLIST_ITEM_TYPES.includes(
    value as EmployeeFileChecklistItemType,
  )
    ? (value as EmployeeFileChecklistItemType)
    : null;
}

function revalidateChecklistPaths(employeeId: string) {
  revalidatePath(`/people/employees/${employeeId}/documents`);
  revalidatePath(`/people/employees/${employeeId}`);
  revalidatePath("/me/documents");
  revalidatePath("/me");
  refresh();
}

/**
 * `allowIntakeSubmit`: also accept `people.intake.submit` (Intake Clerk,
 * role catalogue §2.4) — only for non-destructive submissions such as a new
 * document version. Waiving, signing off, restoring and deleting stay
 * `people.manage` only (intake cannot finalise or delete).
 */
async function requireManageEmployee(
  employeeId: string,
  options: { allowIntakeSubmit?: boolean } = {},
) {
  const actor = options.allowIntakeSubmit
    ? await requireActor("people.manage", "people.intake.submit")
    : await requireActor("people.manage");

  if (!actor.ok) {
    return { ok: false as const, message: actor.message };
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
    return { ok: false as const, message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  }

  if (isEmployeeFileFrozen(employee.fileFrozenAt)) {
    return { ok: false as const, message: EMPLOYEE_FILE_FROZEN_MESSAGE };
  }

  return { ok: true as const, userId: actor.actor.userId, employee };
}

/**
 * The employee uploading to one of their own ID slots. Allowed only while
 * the slot is empty or holds a copy they added themselves.
 */
async function requireSelfIdUpload(
  employeeId: string,
  itemType: EmployeeFileChecklistItemType,
) {
  if (!SELF_UPLOAD_CHECKLIST_ITEM_TYPES.includes(itemType)) return null;
  const capabilities = await requireAuthenticatedCapabilities();
  if (
    !capabilities.employeeId ||
    capabilities.employeeId !== employeeId ||
    !capabilities.can("people.profile.view_own")
  ) {
    return null;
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
  if (!employee) return { ok: false as const, message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  if (isEmployeeFileFrozen(employee.fileFrozenAt)) {
    return { ok: false as const, message: EMPLOYEE_FILE_FROZEN_MESSAGE };
  }
  const slot = await prisma.employeeFileChecklistItem.findUnique({
    where: { employeeId_itemType: { employeeId, itemType } },
    select: { credential: { select: { addedByUserId: true } } },
  });
  if (slot?.credential && slot.credential.addedByUserId !== capabilities.userId) {
    return {
      ok: false as const,
      message: "HR has already filed this. Ask HR to change it.",
    };
  }
  return { ok: true as const, userId: capabilities.userId, employee, self: true };
}

async function upsertChecklistRow(input: {
  organizationId: string;
  employeeId: string;
  itemType: EmployeeFileChecklistItemType;
  data: Record<string, unknown>;
}) {
  return prisma.employeeFileChecklistItem.upsert({
    where: {
      employeeId_itemType: {
        employeeId: input.employeeId,
        itemType: input.itemType,
      },
    },
    create: {
      organizationId: input.organizationId,
      employeeId: input.employeeId,
      itemType: input.itemType,
      ...input.data,
    },
    update: input.data,
    select: { id: true },
  });
}

export async function setChecklistItemNotApplicable(
  _previousState: ChecklistActionState,
  formData: FormData,
): Promise<ChecklistActionState> {
  const employeeId = textValue(formData, "employeeId");
  const itemType = parseItemType(textValue(formData, "itemType"));
  const notApplicable = textValue(formData, "notApplicable") === "1";

  if (!employeeId || !itemType) {
    return { status: "error", message: "Something went wrong opening this checklist item. Refresh the page and try again." };
  }

  if (!allowsNotApplicable(itemType)) {
    return {
      status: "error",
      message: "This checklist item cannot be marked not applicable.",
    };
  }

  const access = await requireManageEmployee(employeeId);
  if (!access.ok) {
    return { status: "error", message: access.message };
  }

  await getAuditRequestMetadata(formData);

  await upsertChecklistRow({
    organizationId: access.employee.organizationId,
    employeeId: access.employee.id,
    itemType,
    data: {
      notApplicable,
      ...(notApplicable
        ? {
            assumptionOfDutySignedAt: null,
            assumptionOfDutyConfirmedByUserId: null,
          }
        : {}),
    },
  });

  revalidateChecklistPaths(employeeId);
  return {
    status: "success",
    message: notApplicable
      ? "Marked not applicable."
      : "Marked applicable again.",
  };
}

export async function markAssumptionOfDutySigned(
  _previousState: ChecklistActionState,
  formData: FormData,
): Promise<ChecklistActionState> {
  const employeeId = textValue(formData, "employeeId");
  const clear = textValue(formData, "clear") === "1";

  if (!employeeId) {
    return { status: "error", message: "Something went wrong opening this employee's record. Refresh the page and try again." };
  }

  const access = await requireManageEmployee(employeeId);
  if (!access.ok) {
    return { status: "error", message: access.message };
  }

  await getAuditRequestMetadata(formData);

  await upsertChecklistRow({
    organizationId: access.employee.organizationId,
    employeeId: access.employee.id,
    itemType: "ASSUMPTION_OF_DUTY",
    data: clear
      ? {
          assumptionOfDutySignedAt: null,
          assumptionOfDutyConfirmedByUserId: null,
          notApplicable: false,
        }
      : {
          assumptionOfDutySignedAt: new Date(),
          assumptionOfDutyConfirmedByUserId: access.userId,
          notApplicable: false,
        },
  });

  revalidateChecklistPaths(employeeId);
  return {
    status: "success",
    message: clear
      ? "Cleared assumption of duty confirmation."
      : "Marked assumption of duty as signed.",
  };
}

export async function uploadChecklistCredentialDocument(
  _previousState: ChecklistActionState,
  formData: FormData,
): Promise<ChecklistActionState> {
  const employeeId = textValue(formData, "employeeId");
  const itemType = parseItemType(textValue(formData, "itemType"));
  const attachmentEntry = formData.get("attachment");
  const attachmentFile =
    attachmentEntry instanceof File && attachmentEntry.size > 0
      ? attachmentEntry
      : null;

  if (!employeeId || !itemType) {
    return { status: "error", message: "Something went wrong opening this checklist item. Refresh the page and try again." };
  }

  if (!supportsCredentialUpload(itemType)) {
    return {
      status: "error",
      message: "This item does not support credential uploads.",
    };
  }

  if (!attachmentFile) {
    return { status: "error", message: "Choose a file to upload." };
  }

  const access =
    (await requireSelfIdUpload(employeeId, itemType)) ??
    (await requireManageEmployee(employeeId, { allowIntakeSubmit: true }));
  if (!access.ok) {
    return { status: "error", message: access.message };
  }

  await getAuditRequestMetadata(formData);
  const credentialName = checklistCredentialDefaultName(itemType);

  try {
    await prisma.$transaction(async (transaction) => {
      const existingChecklist =
        await transaction.employeeFileChecklistItem.findUnique({
          where: {
            employeeId_itemType: {
              employeeId: access.employee.id,
              itemType,
            },
          },
          select: { credentialId: true },
        });

      let credentialId = existingChecklist?.credentialId ?? null;
      let previousStoredFileId: string | null = null;
      let previousStorageKey: string | null = null;
      let previousFileName: string | null = null;
      let previousMimeType: string | null = null;
      let previousFileSize: number | null = null;

      if (credentialId) {
        const existing = await transaction.employeeCredential.findFirst({
          where: { id: credentialId, employeeId: access.employee.id },
          select: {
            id: true,
            storageKey: true,
            fileName: true,
            mimeType: true,
            fileSize: true,
            storedFileId: true,
          },
        });
        if (!existing) {
          credentialId = null;
        } else {
          previousStoredFileId = existing.storedFileId;
          previousStorageKey = existing.storageKey;
          previousFileName = existing.fileName;
          previousMimeType = existing.mimeType;
          previousFileSize = existing.fileSize;
        }
      }

      if (!credentialId) {
        const namedMatch = await transaction.employeeCredential.findFirst({
          where: {
            employeeId: access.employee.id,
            name: credentialName,
            renewedById: null,
          },
          select: {
            id: true,
            storageKey: true,
            fileName: true,
            mimeType: true,
            fileSize: true,
            storedFileId: true,
          },
        });
        if (namedMatch) {
          credentialId = namedMatch.id;
          previousStoredFileId = namedMatch.storedFileId;
          previousStorageKey = namedMatch.storageKey;
          previousFileName = namedMatch.fileName;
          previousMimeType = namedMatch.mimeType;
          previousFileSize = namedMatch.fileSize;
        }
      }

      if (!credentialId) {
        const created = await transaction.employeeCredential.create({
          data: {
            organizationId: access.employee.organizationId,
            employeeId: access.employee.id,
            name: credentialName,
            employeeVisible: true,
            addedByUserId: access.userId,
          },
          select: { id: true },
        });
        credentialId = created.id;
      }

      const stored = await storeVersionedEmployeeFileAttachment(
        {
          organizationId: access.employee.organizationId,
          employee: access.employee,
          recordType: "credentials",
          recordId: credentialId,
          file: attachmentFile,
          uploadedByUserId: access.userId,
          previousStoredFileId,
          previousStorageKey,
          previousFileName,
          previousMimeType,
          previousFileSize,
        },
        transaction,
      );

      await transaction.employeeCredential.update({
        where: { id: credentialId },
        data: versionedAttachmentUpdateData(stored),
      });

      await transaction.employeeFileChecklistItem.upsert({
        where: {
          employeeId_itemType: {
            employeeId: access.employee.id,
            itemType,
          },
        },
        create: {
          organizationId: access.employee.organizationId,
          employeeId: access.employee.id,
          itemType,
          credentialId,
          notApplicable: false,
          employeeVisible: true,
        },
        update: {
          credentialId,
          notApplicable: false,
        },
      });
    });
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error ? error.message : "The document couldn't be uploaded. Please try again.",
    };
  }

  revalidateChecklistPaths(employeeId);
  return { status: "success", message: "Document uploaded." };
}

export async function uploadChecklistDirectAttachment(
  _previousState: ChecklistActionState,
  formData: FormData,
): Promise<ChecklistActionState> {
  const employeeId = textValue(formData, "employeeId");
  const itemType = parseItemType(textValue(formData, "itemType"));
  const attachmentEntry = formData.get("attachment");
  const attachmentFile =
    attachmentEntry instanceof File && attachmentEntry.size > 0
      ? attachmentEntry
      : null;

  if (!employeeId || !itemType) {
    return { status: "error", message: "Something went wrong opening this checklist item. Refresh the page and try again." };
  }

  if (!supportsDirectAttachment(itemType)) {
    return {
      status: "error",
      message: "Direct upload is only available for assumption of duty forms and résumés.",
    };
  }

  if (!attachmentFile) {
    return { status: "error", message: "Choose a file to upload." };
  }

  const access = await requireManageEmployee(employeeId);
  if (!access.ok) {
    return { status: "error", message: access.message };
  }

  await getAuditRequestMetadata(formData);

  try {
    const row = await upsertChecklistRow({
      organizationId: access.employee.organizationId,
      employeeId: access.employee.id,
      itemType,
      data: {
        notApplicable: false,
      },
    });

    const previous = await prisma.employeeFileChecklistItem.findUnique({
      where: { id: row.id },
      select: {
        storageKey: true,
        fileName: true,
        mimeType: true,
        fileSize: true,
        storedFileId: true,
      },
    });

    const stored = await storeVersionedEmployeeFileAttachment({
      organizationId: access.employee.organizationId,
      employee: access.employee,
      recordType: "checklist",
      recordId: row.id,
      file: attachmentFile,
      uploadedByUserId: access.userId,
      previousStoredFileId: previous?.storedFileId,
      previousStorageKey: previous?.storageKey,
      previousFileName: previous?.fileName,
      previousMimeType: previous?.mimeType,
      previousFileSize: previous?.fileSize,
    });

    await prisma.employeeFileChecklistItem.update({
      where: { id: row.id },
      data: {
        ...versionedAttachmentUpdateData(stored),
        ...(itemType === "ASSUMPTION_OF_DUTY"
          ? {
              assumptionOfDutySignedAt: new Date(),
              assumptionOfDutyConfirmedByUserId: access.userId,
            }
          : {}),
      },
    });
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error ? error.message : "The document couldn't be uploaded. Please try again.",
    };
  }

  revalidateChecklistPaths(employeeId);
  return {
    status: "success",
    message:
      itemType === "RESUME" ? "Résumé uploaded." : "Signed form uploaded.",
  };
}
