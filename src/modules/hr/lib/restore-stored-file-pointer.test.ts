import { beforeEach, describe, expect, it, vi } from "vitest";

const findFirst = vi.fn();
const isInChain = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    storedFile: {
      findFirst: (...args: unknown[]) => findFirst(...args),
    },
  },
}));

vi.mock("@/src/modules/hr/lib/stored-file-version-chain", () => ({
  isStoredFileInVersionChain: (...args: unknown[]) => isInChain(...args),
}));

import { resolveRestorableStoredFileVersion } from "./restore-stored-file-pointer";

describe("resolveRestorableStoredFileVersion", () => {
  beforeEach(() => {
    findFirst.mockReset();
    isInChain.mockReset();
  });

  it("rejects when there is no current pointer", async () => {
    await expect(
      resolveRestorableStoredFileVersion({
        organizationId: "org",
        currentStoredFileId: null,
        targetStoredFileId: "v1",
      }),
    ).resolves.toMatchObject({ ok: false });
  });

  it("marks already-current restores without rewriting history", async () => {
    findFirst.mockResolvedValueOnce({
      id: "v2",
      storageKey: "k2",
      fileName: "current.pdf",
      mimeType: "application/pdf",
      fileSize: 10,
      archivedAt: null,
    });

    const result = await resolveRestorableStoredFileVersion({
      organizationId: "org",
      currentStoredFileId: "v2",
      targetStoredFileId: "v2",
    });

    expect(result).toEqual({
      ok: true,
      alreadyCurrent: true,
      fields: {
        storedFileId: "v2",
        storageKey: "k2",
        fileName: "current.pdf",
        mimeType: "application/pdf",
        fileSize: 10,
      },
    });
    expect(isInChain).not.toHaveBeenCalled();
  });

  it("returns prior-version fields when the target is in the chain", async () => {
    isInChain.mockResolvedValueOnce(true);
    findFirst.mockResolvedValueOnce({
      id: "v1",
      storageKey: "k1",
      fileName: "prior.pdf",
      mimeType: "application/pdf",
      fileSize: 8,
      archivedAt: null,
      legalHold: false,
    });

    const result = await resolveRestorableStoredFileVersion({
      organizationId: "org",
      currentStoredFileId: "v2",
      targetStoredFileId: "v1",
    });

    expect(isInChain).toHaveBeenCalledWith("v2", "v1");
    expect(result).toEqual({
      ok: true,
      alreadyCurrent: false,
      fields: {
        storedFileId: "v1",
        storageKey: "k1",
        fileName: "prior.pdf",
        mimeType: "application/pdf",
        fileSize: 8,
      },
    });
  });

  it("rejects archived or out-of-chain targets", async () => {
    isInChain.mockResolvedValueOnce(false);
    await expect(
      resolveRestorableStoredFileVersion({
        organizationId: "org",
        currentStoredFileId: "v2",
        targetStoredFileId: "other",
      }),
    ).resolves.toMatchObject({ ok: false });

    isInChain.mockResolvedValueOnce(true);
    findFirst.mockResolvedValueOnce({
      id: "v1",
      storageKey: "k1",
      fileName: "prior.pdf",
      mimeType: "application/pdf",
      fileSize: 8,
      archivedAt: new Date("2026-03-01T00:00:00.000Z"),
      legalHold: true,
    });

    await expect(
      resolveRestorableStoredFileVersion({
        organizationId: "org",
        currentStoredFileId: "v2",
        targetStoredFileId: "v1",
      }),
    ).resolves.toMatchObject({ ok: false });
  });
});
