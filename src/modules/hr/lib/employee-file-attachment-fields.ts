/**
 * Denormalized attachment columns kept in sync with the current StoredFile pointer.
 */
export type EmployeeFileAttachmentFields = {
  storedFileId: string;
  storageKey: string;
  fileName: string;
  mimeType: string | null;
  fileSize: number | null;
};

export function attachmentFieldsFromStoredFile(file: {
  id: string;
  storageKey: string;
  fileName: string;
  mimeType: string | null;
  fileSize: number | null;
}): EmployeeFileAttachmentFields {
  return {
    storedFileId: file.id,
    storageKey: file.storageKey,
    fileName: file.fileName,
    mimeType: file.mimeType,
    fileSize: file.fileSize,
  };
}

export function clearEmployeeFileAttachmentFields(): {
  storedFileId: null;
  storageKey: null;
  fileName: null;
  mimeType: null;
  fileSize: null;
} {
  return {
    storedFileId: null,
    storageKey: null,
    fileName: null,
    mimeType: null,
    fileSize: null,
  };
}
