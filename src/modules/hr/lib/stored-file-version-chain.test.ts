import { beforeEach, describe, expect, it, vi } from "vitest";

const findUnique = vi.fn();
const findMany = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    storedFile: {
      findUnique: (...args: unknown[]) => findUnique(...args),
      findMany: (...args: unknown[]) => findMany(...args),
    },
  },
}));

import { getStoredFileVersionChain } from "./stored-file-version-chain";

describe("getStoredFileVersionChain", () => {
  beforeEach(() => {
    findUnique.mockReset();
    findMany.mockReset();
  });

  it("returns empty when no current id", async () => {
    await expect(getStoredFileVersionChain(null)).resolves.toEqual([]);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("orders versions oldest-first and marks current", async () => {
    const v1 = {
      id: "v1",
      fileName: "a.pdf",
      mimeType: "application/pdf",
      fileSize: 10,
      uploadedAt: new Date("2026-01-01T00:00:00.000Z"),
      archivedAt: null,
      legalHold: false,
      replacesFileId: null,
      uploadedBy: { firstName: "Ada", lastName: "Lovelace" },
    };
    const v2 = {
      id: "v2",
      fileName: "b.pdf",
      mimeType: "application/pdf",
      fileSize: 20,
      uploadedAt: new Date("2026-02-01T00:00:00.000Z"),
      archivedAt: null,
      legalHold: false,
      replacesFileId: "v1",
      uploadedBy: null,
    };

    findUnique
      .mockResolvedValueOnce(v2)
      .mockResolvedValueOnce(v1);
    findMany
      .mockResolvedValueOnce([v2])
      .mockResolvedValueOnce([]);

    const chain = await getStoredFileVersionChain("v2");

    expect(chain).toHaveLength(2);
    expect(chain[0]).toMatchObject({
      id: "v1",
      versionNumber: 1,
      isCurrent: false,
      uploadedByName: "Ada Lovelace",
      downloadAvailable: true,
    });
    expect(chain[1]).toMatchObject({
      id: "v2",
      versionNumber: 2,
      isCurrent: true,
      fileName: "b.pdf",
    });
  });
});
