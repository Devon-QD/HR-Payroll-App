import { prisma } from "@/lib/prisma";
import {
  attachmentFieldsFromStoredFile,
  type EmployeeFileAttachmentFields,
} from "@/src/modules/hr/lib/employee-file-attachment-fields";
import { isStoredFileInVersionChain } from "@/src/modules/hr/lib/stored-file-version-chain";

export type RestoreStoredFilePointerResult =
  | { ok: true; fields: EmployeeFileAttachmentFields; alreadyCurrent: boolean }
  | { ok: false; message: string };

/**
 * Validate and load a prior StoredFile to re-point a current attachment pointer.
 * Does not mutate the replacesFileId chain or delete binaries.
 */
export async function resolveRestorableStoredFileVersion(input: {
  organizationId: string;
  currentStoredFileId: string | null | undefined;
  targetStoredFileId: string;
}): Promise<RestoreStoredFilePointerResult> {
  if (!input.currentStoredFileId) {
    return {
      ok: false,
      message: "This record has no versioned attachment to restore from.",
    };
  }

  if (input.currentStoredFileId === input.targetStoredFileId) {
    const current = await prisma.storedFile.findFirst({
      where: {
        id: input.currentStoredFileId,
        organizationId: input.organizationId,
      },
      select: {
        id: true,
        storageKey: true,
        fileName: true,
        mimeType: true,
        fileSize: true,
        archivedAt: true,
      },
    });

    if (!current || current.archivedAt) {
      return {
        ok: false,
        message: "That version is no longer available to restore.",
      };
    }

    return {
      ok: true,
      alreadyCurrent: true,
      fields: attachmentFieldsFromStoredFile(current),
    };
  }

  const inChain = await isStoredFileInVersionChain(
    input.currentStoredFileId,
    input.targetStoredFileId,
  );
  if (!inChain) {
    return {
      ok: false,
      message: "That file is not part of this attachment’s version history.",
    };
  }

  const prior = await prisma.storedFile.findFirst({
    where: {
      id: input.targetStoredFileId,
      organizationId: input.organizationId,
    },
    select: {
      id: true,
      storageKey: true,
      fileName: true,
      mimeType: true,
      fileSize: true,
      archivedAt: true,
      legalHold: true,
    },
  });

  if (!prior || prior.archivedAt) {
    return {
      ok: false,
      message: "That version is no longer available to restore.",
    };
  }

  return {
    ok: true,
    alreadyCurrent: false,
    fields: attachmentFieldsFromStoredFile(prior),
  };
}
