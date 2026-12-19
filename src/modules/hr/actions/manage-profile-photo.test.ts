import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Upload / replace / remove: permissions, file checks, atomic replace. */

const tmp = await mkdtemp(path.join(os.tmpdir(), "photo-action-"));
vi.spyOn(process, "cwd").mockReturnValue(tmp);

const state = {
  actorOrg: "org-a",
  permissions: ["people.manage"] as string[],
  employee: null as null | {
    id: string;
    organizationId: string;
    employeeNumber: string;
    workforceCategory: string;
    profilePhoto: { id: string; storedFileId: string } | null;
  },
  limited: false,
  txFails: false,
  audits: [] as Array<{ action: string; newValues?: Record<string, unknown> }>,
  upserts: 0,
  deletes: 0,
};

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/src/lib/audit-request-metadata", () => ({
  getAuditRequestMetadata: vi.fn(async () => ({ ipAddress: "127.0.0.1", userAgent: "test" })),
}));
vi.mock("@/src/modules/auth/data/get-user-capabilities", () => ({
  requireActor: vi.fn(async () => ({
    ok: true,
    actor: {
      userId: "u-1",
      employeeId: "emp-self",
      can: (p: string) => state.permissions.includes(p),
    },
  })),
}));
vi.mock("@/src/modules/auth/services/auth-rate-limit", () => ({
  isRateLimited: vi.fn(async () => state.limited),
  recordRateLimitHit: vi.fn(async () => undefined),
}));

const tx = {
  storedFile: { create: vi.fn(async () => ({ id: "file-new" })) },
  employeeProfilePhoto: {
    upsert: vi.fn(async () => {
      state.upserts++;
      if (state.txFails) throw new Error("db down");
    }),
  },
  auditEvent: {
    create: vi.fn(async ({ data }: { data: { action: string; newValues?: Record<string, unknown> } }) => {
      state.audits.push(data);
    }),
  },
};

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn(async () => ({ organizationId: state.actorOrg })) },
    employee: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; organizationId: string } }) =>
        state.employee &&
        state.employee.id === where.id &&
        state.employee.organizationId === where.organizationId
          ? state.employee
          : null,
      ),
    },
    domainSetting: { findUnique: vi.fn(async () => null) },
    employeeProfilePhoto: {
      delete: vi.fn(() => {
        state.deletes++;
        return Promise.resolve();
      }),
    },
    auditEvent: {
      create: vi.fn(({ data }: { data: { action: string } }) => {
        state.audits.push(data);
        return Promise.resolve();
      }),
    },
    $transaction: vi.fn(async (arg: unknown) =>
      typeof arg === "function" ? (arg as (t: typeof tx) => Promise<unknown>)(tx) : Promise.all(arg as unknown[]),
    ),
  },
}));

const { removeProfilePhoto, uploadProfilePhoto } = await import("./manage-profile-photo");

const idle = { status: "idle" as const, message: "" };

async function form(file: File | null, employeeId = "emp-1") {
  const data = new FormData();
  data.set("employeeId", employeeId);
  if (file) data.set("photo", file);
  data.set("background", "light-grey");
  return data;
}

async function jpeg(size = 600) {
  const bytes = await sharp({ create: { width: size, height: size, channels: 3, background: "#777" } })
    .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "10/1 39/1 0/1" } })
    .jpeg()
    .toBuffer();
  return new File([new Uint8Array(bytes)], "me.jpg", { type: "image/jpeg" });
}

async function photoFiles(): Promise<string[]> {
  try {
    return await readdir(path.join(tmp, "uploads/profile-photo/org-a/emp-1"));
  } catch {
    return [];
  }
}

afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

beforeEach(async () => {
  await rm(path.join(tmp, "uploads"), { recursive: true, force: true });
  state.actorOrg = "org-a";
  state.permissions = ["people.manage"];
  state.employee = {
    id: "emp-1",
    organizationId: "org-a",
    employeeNumber: "E1",
    workforceCategory: "STAFF",
    profilePhoto: { id: "pp-1", storedFileId: "file-old" },
  };
  state.limited = false;
  state.txFails = false;
  state.audits = [];
  state.upserts = 0;
  state.deletes = 0;
});

describe("uploadProfilePhoto", () => {
  it("saves a clean copy, links it and audits the replace", async () => {
    const result = await uploadProfilePhoto(idle, await form(await jpeg()));
    expect(result).toEqual({ status: "success", message: "Photo saved." });
    expect(state.upserts).toBe(1);
    expect(state.audits[0].action).toBe("EMPLOYEE_PHOTO_REPLACED");
    expect(state.audits[0].newValues).toMatchObject({ background: "light-grey", width: 600 });

    const [file] = await photoFiles();
    const meta = await sharp(path.join(tmp, "uploads/profile-photo/org-a/emp-1", file)).metadata();
    expect(meta.exif).toBeUndefined();
  });

  it("refuses employees in another organisation as not found", async () => {
    state.actorOrg = "org-b";
    const result = await uploadProfilePhoto(idle, await form(await jpeg()));
    expect(result).toEqual({ status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." });
    expect(state.upserts).toBe(0);
  });

  it("refuses people without permission (backend check)", async () => {
    state.permissions = ["people.directory.view"];
    const result = await uploadProfilePhoto(idle, await form(await jpeg()));
    expect(result.message).toBe("You can't change this photo.");
    expect(state.upserts).toBe(0);
  });

  it("rejects disguised and broken files without touching the current photo", async () => {
    const html = new File(["<html><script>alert(1)</script></html>"], "x.jpg", { type: "image/jpeg" });
    const result = await uploadProfilePhoto(idle, await form(html));
    expect(result.status).toBe("error");
    expect(state.upserts).toBe(0);
    expect(await photoFiles()).toEqual([]);

    const exe = new File([Buffer.from("MZ\x90\x00\x03\x00\x00\x00")], "x.png", { type: "image/png" });
    expect((await uploadProfilePhoto(idle, await form(exe))).status).toBe("error");
  });

  it("enforces the upload size limit", async () => {
    const huge = new File([new Uint8Array(11 * 1024 * 1024)], "big.jpg", { type: "image/jpeg" });
    const result = await uploadProfilePhoto(idle, await form(huge));
    expect(result.message).toMatch(/10 MB or smaller/);
  });

  it("is rate limited", async () => {
    state.limited = true;
    const result = await uploadProfilePhoto(idle, await form(await jpeg()));
    expect(result.message).toMatch(/Too many photo changes/);
  });

  it("removes the new file again when saving the link fails", async () => {
    state.txFails = true;
    const result = await uploadProfilePhoto(idle, await form(await jpeg()));
    expect(result).toEqual({ status: "error", message: "The photo couldn't be saved. Please try again." });
    expect((await photoFiles()).filter((name) => name.endsWith(".jpg"))).toEqual([]);
  });
});

describe("removeProfilePhoto", () => {
  it("removes the link and audits it", async () => {
    const result = await removeProfilePhoto(idle, await form(null));
    expect(result.status).toBe("success");
    expect(state.deletes).toBe(1);
    expect(state.audits[0].action).toBe("EMPLOYEE_PHOTO_REMOVED");
  });

  it("refuses without permission", async () => {
    state.permissions = [];
    const result = await removeProfilePhoto(idle, await form(null));
    expect(result.status).toBe("error");
    expect(state.deletes).toBe(0);
  });
});
