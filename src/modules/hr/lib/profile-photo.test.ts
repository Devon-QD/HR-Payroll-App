import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import sharp from "sharp";
import { afterAll, describe, expect, it, vi } from "vitest";

const tmp = await mkdtemp(path.join(os.tmpdir(), "photo-store-"));
vi.spyOn(process, "cwd").mockReturnValue(tmp);

const {
  getProfilePhotoVariant,
  profilePhotoMaxUploadBytes,
  pruneProfilePhotoVariants,
  resolveProfilePhotoAbsolutePath,
  storeProfilePhotoFile,
} = await import("./profile-photo");
const { profilePhotoSizedSrc, profilePhotoUrl } = await import("./profile-photo-shared");

afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("upload limit", () => {
  it("defaults to 10 MB and can be configured", () => {
    expect(profilePhotoMaxUploadBytes({})).toBe(10 * 1024 * 1024);
    expect(profilePhotoMaxUploadBytes({ PROFILE_PHOTO_MAX_UPLOAD_MB: "4" })).toBe(4 * 1024 * 1024);
    expect(profilePhotoMaxUploadBytes({ PROFILE_PHOTO_MAX_UPLOAD_MB: "9999" })).toBe(10 * 1024 * 1024);
    expect(profilePhotoMaxUploadBytes({ PROFILE_PHOTO_MAX_UPLOAD_MB: "abc" })).toBe(10 * 1024 * 1024);
  });
});

describe("photo URLs", () => {
  it("carry the version and an optional size", () => {
    expect(profilePhotoUrl("e 1", "f1")).toBe("/people/employees/e%201/photo?v=f1");
    expect(profilePhotoUrl("e1", "f1", 128)).toBe("/people/employees/e1/photo?v=f1&s=128");
    expect(profilePhotoSizedSrc("/people/employees/e1/photo?v=f1", 1024)).toBe(
      "/people/employees/e1/photo?v=f1&s=1024",
    );
    expect(profilePhotoSizedSrc("/people/employees/e1/photo?v=f1&s=64", 512)).toBe(
      "/people/employees/e1/photo?v=f1&s=512",
    );
    expect(profilePhotoSizedSrc("https://evil.example/x.png", 512)).toBe("https://evil.example/x.png");
  });
});

describe("storage", () => {
  it("refuses storage keys that leave the photo folder", () => {
    expect(() => resolveProfilePhotoAbsolutePath("profile-photo/../../etc/passwd")).toThrow();
    expect(() => resolveProfilePhotoAbsolutePath("/etc/passwd")).toThrow();
    expect(() => resolveProfilePhotoAbsolutePath("leave/x.jpg")).toThrow();
  });

  it("sanitises ids in folder names", async () => {
    const jpeg = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#888" } })
      .jpeg()
      .toBuffer();
    const stored = await storeProfilePhotoFile({
      organizationId: "../org",
      employeeId: "../../emp",
      file: new File([new Uint8Array(jpeg)], "../../evil.php", { type: "image/jpeg" }),
    });
    expect(stored.storageKey.startsWith("profile-photo/.._org/.._.._emp/")).toBe(true);
    expect(stored.storageKey).not.toContain("evil");
    expect(stored.storageKey.endsWith("-photo.jpg")).toBe(true);
  });

  it("caches resized copies on disk and prunes them on replace", async () => {
    const jpeg = await sharp({ create: { width: 600, height: 600, channels: 3, background: "#456" } })
      .jpeg()
      .toBuffer();
    const stored = await storeProfilePhotoFile({
      organizationId: "org",
      employeeId: "emp",
      file: new File([new Uint8Array(jpeg)], "p.jpg", { type: "image/jpeg" }),
    });
    const input = { organizationId: "org", employeeId: "emp", storageKey: stored.storageKey };

    // Concurrent requests share one render.
    const [a, b] = await Promise.all([
      getProfilePhotoVariant({ ...input, storedFileId: "f1", size: 128 }),
      getProfilePhotoVariant({ ...input, storedFileId: "f1", size: 128 }),
    ]);
    expect(a.equals(b)).toBe(true);
    await getProfilePhotoVariant({ ...input, storedFileId: "f1", size: 64 });
    await getProfilePhotoVariant({ ...input, storedFileId: "f2", size: 64 });

    const dir = resolveProfilePhotoAbsolutePath("profile-photo/org/emp/variants");
    expect((await readdir(dir)).sort()).toEqual(["f1-128.webp", "f1-64.webp", "f2-64.webp"]);

    await pruneProfilePhotoVariants({ organizationId: "org", employeeId: "emp", keepStoredFileId: "f2" });
    expect(await readdir(dir)).toEqual(["f2-64.webp"]);

    await pruneProfilePhotoVariants({ organizationId: "org", employeeId: "emp", keepStoredFileId: null });
    expect(await readdir(dir)).toEqual([]);
    // The stored photo itself is never touched by pruning.
    expect(await readdir(path.dirname(resolveProfilePhotoAbsolutePath(stored.storageKey)))).toContain(
      path.basename(stored.storageKey),
    );
  });
});
