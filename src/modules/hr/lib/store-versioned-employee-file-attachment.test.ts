import { beforeEach, describe, expect, it, vi } from "vitest";

const createStoredFileRecord = vi.fn();
const storeEmployeeFileAttachment = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {},
}));

vi.mock("@/src/modules/hr/lib/create-stored-file-record", () => ({
  createStoredFileRecord: (...args: unknown[]) => createStoredFileRecord(...args),
}));

vi.mock("@/src/modules/hr/lib/store-employee-file-attachment", () => ({
  storeEmployeeFileAttachment: (...args: unknown[]) =>
    storeEmployeeFileAttachment(...args),
}));

import {
  ensureLegacyStoredFileRecord,
  storeVersionedEmployeeFileAttachment,
  versionedAttachmentUpdateData,
} from "./store-versioned-employee-file-attachment";

describe("storeVersionedEmployeeFileAttachment", () => {
  beforeEach(() => {
    createStoredFileRecord.mockReset();
    storeEmployeeFileAttachment.mockReset();
  });

  it("returns an existing storedFileId without creating a legacy row", async () => {
    await expect(
      ensureLegacyStoredFileRecord({
        organizationId: "org",
        storedFileId: "sf-1",
        storageKey: "legacy-key",
        fileName: "legacy.pdf",
      }),
    ).resolves.toBe("sf-1");
    expect(createStoredFileRecord).not.toHaveBeenCalled();
  });

  it("backfills a StoredFile for legacy denormalized attachments", async () => {
    createStoredFileRecord.mockResolvedValueOnce("sf-legacy");

    await expect(
      ensureLegacyStoredFileRecord({
        organizationId: "org",
        storedFileId: null,
        storageKey: "employee-file/x/credentials/1/a.pdf",
        fileName: "a.pdf",
        mimeType: "application/pdf",
        fileSize: 12,
        uploadedByUserId: "user-1",
      }),
    ).resolves.toBe("sf-legacy");

    expect(createStoredFileRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: "org",
        replacesFileId: null,
        uploadedByUserId: "user-1",
        meta: expect.objectContaining({
          storageKey: "employee-file/x/credentials/1/a.pdf",
          fileName: "a.pdf",
        }),
      }),
      expect.anything(),
    );
  });

  it("creates a new StoredFile linked via replacesFileId and keeps prior binary", async () => {
    createStoredFileRecord
      .mockResolvedValueOnce("sf-1")
      .mockResolvedValueOnce("sf-2");
    storeEmployeeFileAttachment.mockResolvedValueOnce({
      storageKey: "employee-file/x/credentials/1/b.pdf",
      fileName: "b.pdf",
      mimeType: "application/pdf",
      fileSize: 20,
    });

    const stored = await storeVersionedEmployeeFileAttachment({
      organizationId: "org",
      employee: {
        employeeNumber: "1",
        firstName: "Ada",
        lastName: "Lovelace",
      },
      recordType: "credentials",
      recordId: "cred-1",
      file: new File(["x"], "b.pdf", { type: "application/pdf" }),
      uploadedByUserId: "user-1",
      previousStoredFileId: null,
      previousStorageKey: "employee-file/x/credentials/1/a.pdf",
      previousFileName: "a.pdf",
      previousMimeType: "application/pdf",
      previousFileSize: 10,
    });

    expect(stored).toMatchObject({
      storedFileId: "sf-2",
      replacesFileId: "sf-1",
      fileName: "b.pdf",
    });
    expect(createStoredFileRecord).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ replacesFileId: "sf-1" }),
      expect.anything(),
    );
    expect(versionedAttachmentUpdateData(stored)).toMatchObject({
      storedFileId: "sf-2",
      storageKey: "employee-file/x/credentials/1/b.pdf",
      fileName: "b.pdf",
    });
  });
});
