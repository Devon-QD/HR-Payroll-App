import { describe, expect, it } from "vitest";

import {
  attachmentFieldsFromStoredFile,
  clearEmployeeFileAttachmentFields,
} from "./employee-file-attachment-fields";

describe("employee-file-attachment-fields", () => {
  it("maps a StoredFile row onto denormalized attachment columns", () => {
    expect(
      attachmentFieldsFromStoredFile({
        id: "sf-2",
        storageKey: "employee-file/x/credentials/1/b.pdf",
        fileName: "b.pdf",
        mimeType: "application/pdf",
        fileSize: 42,
      }),
    ).toEqual({
      storedFileId: "sf-2",
      storageKey: "employee-file/x/credentials/1/b.pdf",
      fileName: "b.pdf",
      mimeType: "application/pdf",
      fileSize: 42,
    });
  });

  it("clears all attachment pointer fields", () => {
    expect(clearEmployeeFileAttachmentFields()).toEqual({
      storedFileId: null,
      storageKey: null,
      fileName: null,
      mimeType: null,
      fileSize: null,
    });
  });
});
