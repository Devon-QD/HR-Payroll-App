import type { Prisma } from "@/generated/prisma/client";

import {
  checklistCredentialDefaultName,
  checklistItemTypeForUpdateRequest,
  supportsCredentialUpload,
} from "@/src/modules/hr/lib/employee-file-checklist";

type TransactionClient = Prisma.TransactionClient;

export type FileUpdateRequestApplyInput = {
  organizationId: string;
  employeeId: string;
  requestType: string;
  title: string;
  note: string | null;
  fileName: string | null;
  storageKey: string | null;
  mimeType: string | null;
  fileSize: number | null;
};

export type FileUpdateRequestApplyResult = {
  applied: boolean;
  target: "credential" | "qualification" | "training" | null;
};

/**
 * Copy an approved Ask-HR upload onto the official employee file
 * (checklist credential, qualification, or training record).
 */
export async function applyApprovedFileUpdateRequest(
  transaction: TransactionClient,
  input: FileUpdateRequestApplyInput,
): Promise<FileUpdateRequestApplyResult> {
  if (!input.storageKey || !input.fileName) {
    return { applied: false, target: null };
  }

  const attachment = {
    fileName: input.fileName,
    storageKey: input.storageKey,
    mimeType: input.mimeType,
    fileSize: input.fileSize,
  };
  const itemType = checklistItemTypeForUpdateRequest(input.requestType);

  if (itemType && supportsCredentialUpload(itemType)) {
    const credentialName = checklistCredentialDefaultName(itemType);
    const existingChecklist =
      await transaction.employeeFileChecklistItem.findUnique({
        where: {
          employeeId_itemType: {
            employeeId: input.employeeId,
            itemType,
          },
        },
        select: { credentialId: true },
      });

    let credentialId = existingChecklist?.credentialId ?? null;

    if (credentialId) {
      const existing = await transaction.employeeCredential.findFirst({
        where: { id: credentialId, employeeId: input.employeeId },
        select: { id: true },
      });
      if (!existing) {
        credentialId = null;
      }
    }

    if (!credentialId) {
      const namedMatch = await transaction.employeeCredential.findFirst({
        where: { employeeId: input.employeeId, name: credentialName, renewedById: null },
        select: { id: true },
      });
      credentialId = namedMatch?.id ?? null;
    }

    if (!credentialId) {
      const created = await transaction.employeeCredential.create({
        data: {
          organizationId: input.organizationId,
          employeeId: input.employeeId,
          name: credentialName,
          employeeVisible: true,
          ...attachment,
        },
        select: { id: true },
      });
      credentialId = created.id;
    } else {
      await transaction.employeeCredential.update({
        where: { id: credentialId },
        data: attachment,
      });
    }

    await transaction.employeeFileChecklistItem.upsert({
      where: {
        employeeId_itemType: {
          employeeId: input.employeeId,
          itemType,
        },
      },
      create: {
        organizationId: input.organizationId,
        employeeId: input.employeeId,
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

    return { applied: true, target: "credential" };
  }

  if (itemType === "ACADEMIC_CERTIFICATES") {
    const created = await transaction.employeeQualificationDocument.create({
      data: {
        organizationId: input.organizationId,
        employeeId: input.employeeId,
        title: input.title,
        documentType: "OTHER",
        notes: input.note,
        employeeVisible: true,
        ...attachment,
      },
      select: { id: true },
    });

    await transaction.employeeFileChecklistItem.upsert({
      where: {
        employeeId_itemType: {
          employeeId: input.employeeId,
          itemType,
        },
      },
      create: {
        organizationId: input.organizationId,
        employeeId: input.employeeId,
        itemType,
        qualificationDocumentId: created.id,
        notApplicable: false,
        employeeVisible: true,
      },
      update: {
        qualificationDocumentId: created.id,
        notApplicable: false,
      },
    });

    return { applied: true, target: "qualification" };
  }

  if (input.requestType === "CREDENTIAL") {
    await transaction.employeeCredential.create({
      data: {
        organizationId: input.organizationId,
        employeeId: input.employeeId,
        name: input.title,
        employeeVisible: true,
        ...attachment,
      },
    });

    return { applied: true, target: "credential" };
  }

  if (input.requestType === "TRAINING") {
    await transaction.employeeTrainingRecord.create({
      data: {
        organizationId: input.organizationId,
        employeeId: input.employeeId,
        courseName: input.title,
        completedAt: new Date(),
        employeeVisible: true,
        ...attachment,
      },
    });

    return { applied: true, target: "training" };
  }

  return { applied: false, target: null };
}
