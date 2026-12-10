import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Security tests for GET /people/employees/[id]/photo: who can fetch which
 * photo, what comes back, and how it may be cached.
 */

const tmp = await mkdtemp(path.join(os.tmpdir(), "photo-route-"));
vi.spyOn(process, "cwd").mockReturnValue(tmp);

type Photo = {
  organizationId: string;
  employeeId: string;
  storedFileId: string;
  storedFile: { storageKey: string; mimeType: string };
};

const state: {
  user: { isActive: boolean; organizationId: string } | null;
  caps: { employeeId: string | null; permissions: string[] } | null;
  photos: Photo[];
} = { user: null, caps: null, photos: [] };

vi.mock("@/lib/prisma", () => ({
  prisma: {
    employeeProfilePhoto: {
      findFirst: vi.fn(async ({ where }: { where: { employeeId: string; organizationId: string } }) =>
        state.photos.find(
          (p) => p.employeeId === where.employeeId && p.organizationId === where.organizationId,
        ) ?? null,
      ),
    },
    domainSetting: { findUnique: vi.fn(async () => null) },
  },
}));
vi.mock("@/src/modules/auth/data/get-current-user", () => ({
  getCurrentUser: vi.fn(async () => state.user),
}));
vi.mock("@/src/modules/auth/data/get-user-capabilities", () => ({
  getUserCapabilities: vi.fn(async () =>
    state.caps
      ? {
          employeeId: state.caps.employeeId,
          can: (p: string) => state.caps!.permissions.includes(p),
        }
      : null,
  ),
}));

const { GET } = await import("@/app/people/employees/[id]/photo/route");
const { storeProfilePhotoFile } = await import("@/src/modules/hr/lib/profile-photo");

async function call(id: string, query = "", headers: Record<string, string> = {}) {
  return GET(new Request(`http://app.test/people/employees/${id}/photo${query}`, { headers }), {
    params: Promise.resolve({ id }),
  });
}

beforeAll(async () => {
  const jpeg = await sharp({
    create: { width: 800, height: 800, channels: 3, background: "#806040" },
  })
    .withExif({ IFD0: { Make: "PhoneCo" } })
    .jpeg()
    .toBuffer();
  const stored = await storeProfilePhotoFile({
    organizationId: "org-a",
    employeeId: "emp-1",
    file: new File([new Uint8Array(jpeg)], "p.jpg", { type: "image/jpeg" }),
  });
  state.photos = [
    {
      organizationId: "org-a",
      employeeId: "emp-1",
      storedFileId: "file-1",
      storedFile: { storageKey: stored.storageKey, mimeType: "image/jpeg" },
    },
  ];
});

afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

beforeEach(() => {
  state.user = { isActive: true, organizationId: "org-a" };
  state.caps = { employeeId: "emp-9", permissions: ["people.directory.view"] };
});

describe("photo route access", () => {
  it("serves a re-encoded, metadata-free WebP to an authorised viewer", async () => {
    const response = await call("emp-1", "?v=file-1&s=128");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    const bytes = Buffer.from(await response.arrayBuffer());
    const meta = await sharp(bytes).metadata();
    expect(meta.width).toBe(128);
    expect(meta.exif).toBeUndefined();
    expect(bytes.includes(Buffer.from("PhoneCo"))).toBe(false);
  });

  it("is private-cache only, short-lived, sandboxed and same-origin", async () => {
    const response = await call("emp-1", "?v=file-1&s=64");
    const cache = response.headers.get("cache-control") ?? "";
    expect(cache).toContain("private");
    expect(cache).not.toContain("public");
    expect(cache).toMatch(/max-age=300/);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(response.headers.get("etag")).toBe('"file-1-64"');
  });

  it("answers 304 for a matching ETag (after re-checking access)", async () => {
    const response = await call("emp-1", "?v=file-1&s=64", { "if-none-match": '"file-1-64"' });
    expect(response.status).toBe(304);
    state.caps = { employeeId: "emp-9", permissions: [] };
    const revoked = await call("emp-1", "?v=file-1&s=64", { "if-none-match": '"file-1-64"' });
    expect(revoked.status).toBe(404);
  });

  it("does not let an old version URL be cached as the new photo", async () => {
    const response = await call("emp-1", "?v=old-file&s=64");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
  });

  it("returns the same 404 for signed-out, inactive, unauthorised and other-organisation requests", async () => {
    state.user = null;
    expect((await call("emp-1")).status).toBe(404);

    state.user = { isActive: false, organizationId: "org-a" };
    expect((await call("emp-1")).status).toBe(404);

    state.user = { isActive: true, organizationId: "org-a" };
    state.caps = { employeeId: "emp-2", permissions: ["people.profile.view_own"] };
    expect((await call("emp-1")).status).toBe(404);

    // Directory access in another organisation can't reach org-a's photo.
    state.user = { isActive: true, organizationId: "org-b" };
    state.caps = { employeeId: "emp-9", permissions: ["people.directory.view"] };
    const other = await call("emp-1");
    expect(other.status).toBe(404);
    expect(other.headers.get("cache-control")).toContain("no-store");
  });

  it("lets an employee see their own photo without directory access", async () => {
    state.caps = { employeeId: "emp-1", permissions: [] };
    expect((await call("emp-1", "?s=256")).status).toBe(200);
  });

  it("rejects unknown sizes and odd ids", async () => {
    expect((await call("emp-1", "?s=4000")).status).toBe(400);
    expect((await call("emp-1", "?s=../../etc")).status).toBe(400);
    expect((await call("../../etc/passwd")).status).toBe(404);
    expect((await call("x".repeat(200))).status).toBe(404);
  });

  it("answers 404 without logging for a missing file, and logs a broken file once", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.caps = { employeeId: "emp-9", permissions: ["people.directory.view"] };
    state.photos.push(
      {
        organizationId: "org-a",
        employeeId: "emp-gone",
        storedFileId: "file-gone",
        storedFile: { storageKey: "profile-photo/org-a/emp-gone/1-photo.jpg", mimeType: "image/jpeg" },
      },
      {
        organizationId: "org-a",
        employeeId: "emp-broken",
        storedFileId: "file-broken",
        storedFile: { storageKey: "profile-photo/org-a/emp-broken/1-employee", mimeType: "image/jpeg" },
      },
    );
    const brokenDir = path.join(tmp, "uploads/profile-photo/org-a/emp-broken");
    await mkdir(brokenDir, { recursive: true });
    await writeFile(path.join(brokenDir, "1-employee"), "placeholder, not an image");

    for (let i = 0; i < 3; i++) {
      expect((await call("emp-gone", "?s=64")).status).toBe(404);
    }
    expect(errors).not.toHaveBeenCalled();

    for (let i = 0; i < 3; i++) {
      expect((await call("emp-broken", "?s=64")).status).toBe(404);
    }
    expect(errors).toHaveBeenCalledTimes(1);
    expect(String(errors.mock.calls[0][0])).toContain("file-broken");
    errors.mockRestore();
  });
});
