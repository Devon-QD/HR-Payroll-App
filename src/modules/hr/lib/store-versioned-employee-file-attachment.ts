import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type {
  EmployeeStorageIdentity,
  StoredFileMeta,
} from "@/src/lib/stored-file";
import { createStoredFileRecord } from "@/src/modules/hr/lib/create-stored-file-record";
import { attachmentFieldsFromStoredFile } from "@/src/modules/hr/lib/employee-file-attachment-fields";
import { storeEmployeeFileAttachment } from "@/src/modules/hr/lib/store-employee-file-attachment";

type DbClient = Prisma.TransactionClient | typeof prisma;

export type VersionedEmployeeFileAttachment = StoredFileMeta & {
  storedFileId: string;
  replacesFileId: string | null;
};

/**
 * When a denormalized attachment exists without a StoredFile row, create one so
 * the next upload can link `replacesFileId` and keep the prior binary.
 */
export async function ensureLegacyStoredFileRecord(
  input: {
    organizationId: string;
    storedFileId: string | null | undefined;
    storageKey: string | null | undefined;
    fileName: string | null | undefined;
    mimeType?: string | null;
    fileSize?: number | null;
    uploadedByUserId?: string | null;
  },
  client: DbClient = prisma,
): Promise<string | null> {
  if (input.storedFileId) {
    return input.storedFileId;
  }

  if (!input.storageKey || !input.fileName) {
    return null;
  }

  return createStoredFileRecord(
    {
      organizationId: input.organizationId,
      meta: {
        storageKey: input.storageKey,
        fileName: input.fileName,
        mimeType: input.mimeType ?? null,
        fileSize: input.fileSize ?? 0,
      },
      uploadedByUserId: input.uploadedByUserId ?? null,
      replacesFileId: null,
    },
    client,
  );
}

/**
 * Store a new employee-file binary and StoredFile row linked into the version chain.
 * Callers must update their current pointer; prior binaries are not deleted.
 */
export async function storeVersionedEmployeeFileAttachment(
  input: {
    organizationId: string;
    employee: EmployeeStorageIdentity;
    recordType: "credentials" | "training" | "qualifications" | "checklist";
    recordId: string;
    file: File;
    uploadedByUserId: string | null;
    previousStoredFileId?: string | null;
    previousStorageKey?: string | null;
    previousFileName?: string | null;
    previousMimeType?: string | null;
    previousFileSize?: number | null;
  },
  client: DbClient = prisma,
): Promise<VersionedEmployeeFileAttachment> {
  const replacesFileId = await ensureLegacyStoredFileRecord(
    {
      organizationId: input.organizationId,
      storedFileId: input.previousStoredFileId,
      storageKey: input.previousStorageKey,
      fileName: input.previousFileName,
      mimeType: input.previousMimeType,
      fileSize: input.previousFileSize,
      uploadedByUserId: input.uploadedByUserId,
    },
    client,
  );

  const meta = await storeEmployeeFileAttachment({
    employee: input.employee,
    recordType: input.recordType,
    recordId: input.recordId,
    file: input.file,
  });

  const storedFileId = await createStoredFileRecord(
    {
      organizationId: input.organizationId,
      meta,
      uploadedByUserId: input.uploadedByUserId,
      replacesFileId,
    },
    client,
  );

  return {
    ...meta,
    storedFileId,
    replacesFileId,
  };
}

export function versionedAttachmentUpdateData(
  stored: VersionedEmployeeFileAttachment,
) {
  return attachmentFieldsFromStoredFile({
    id: stored.storedFileId,
    storageKey: stored.storageKey,
    fileName: stored.fileName,
    mimeType: stored.mimeType,
    fileSize: stored.fileSize,
  });
}
