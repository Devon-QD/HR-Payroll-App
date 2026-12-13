import { describe, expect, it } from "vitest";

import {
  RESTORE_CHUNK_BYTES,
  chunkFits,
  isRestoreUploadId,
  looksLikeGpgBundle,
  restoreConfirmationMatches,
  restoreProgressLabel,
  restoreUploadFileName,
} from "./backup-restore";

describe("upload ids", () => {
  it("accepts only 32 lowercase hex characters", () => {
    expect(isRestoreUploadId("0123456789abcdef0123456789abcdef")).toBe(true);
    for (const bad of ["", "../x", "0123456789ABCDEF0123456789ABCDEF", "0123456789abcdef0123456789abcde", null, undefined]) {
      expect(isRestoreUploadId(bad as string)).toBe(false);
    }
  });
  it("builds the only file name the server helper accepts", () => {
    expect(restoreUploadFileName("0123456789abcdef0123456789abcdef")).toBe("0123456789abcdef0123456789abcdef.tar.gpg");
    expect(() => restoreUploadFileName("../../etc")).toThrow();
  });
});

describe("looksLikeGpgBundle", () => {
  it("recognises a GPG symmetric session-key packet", () => {
    expect(looksLikeGpgBundle(new Uint8Array([0x8c, 0x0d, 0x04, 0x09]))).toBe(true);
    expect(looksLikeGpgBundle(new Uint8Array([0xc3, 0x0d]))).toBe(true);
    expect(looksLikeGpgBundle(new Uint8Array([0x50, 0x4b]))).toBe(false); // zip
    expect(looksLikeGpgBundle(new Uint8Array([]))).toBe(false);
  });
});

describe("restoreConfirmationMatches", () => {
  it("ignores case and extra spaces but needs the whole name", () => {
    expect(restoreConfirmationMatches("  turhc   connect ", "TURHC Connect")).toBe(true);
    expect(restoreConfirmationMatches("TURHC", "TURHC Connect")).toBe(false);
    expect(restoreConfirmationMatches("", "")).toBe(false);
  });
});

describe("chunkFits", () => {
  it("only continues the file exactly, within the piece limit", () => {
    expect(chunkFits(0, 0, 10)).toBe(true);
    expect(chunkFits(10, 10, RESTORE_CHUNK_BYTES)).toBe(true);
    expect(chunkFits(5, 10, 10)).toBe(false);
    expect(chunkFits(10, 10, RESTORE_CHUNK_BYTES + 1)).toBe(false);
    expect(chunkFits(0, 0, 0)).toBe(false);
    expect(chunkFits(Number.NaN, 0, 10)).toBe(false);
  });
});

describe("restoreProgressLabel", () => {
  const base = { id: "r1", requestedAt: "2026-12-10T00:00:00.000Z", finishedAt: null, detail: null, stage: null, progress: null };
  it("explains each state in plain words", () => {
    expect(restoreProgressLabel({ ...base, status: "REQUESTED" })).toMatch(/within 5 minutes/);
    expect(restoreProgressLabel({ ...base, status: "RUNNING", detail: "Loading the backup." })).toBe("Loading the backup.");
    expect(restoreProgressLabel({ ...base, status: "FAILED" })).toMatch(/Nothing was changed/);
  });
});
