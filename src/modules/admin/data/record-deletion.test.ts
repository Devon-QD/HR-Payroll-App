import { beforeEach, describe, expect, it, vi } from "vitest";

const state: { row: { value: unknown; status: string } | null; org: string | null } = { row: null, org: "org" };

vi.mock("@/lib/prisma", () => ({
  prisma: {
    domainSetting: {
      findUnique: vi.fn(async () => state.row),
    },
  },
}));

vi.mock("@/src/modules/auth/lib/organization-scope", () => ({
  getSessionOrganizationId: vi.fn(async () => state.org),
}));

import {
  assertRecordDeletionAllowed,
  assertSessionRecordDeletionAllowed,
  isRecordDeletionAllowed,
} from "@/src/modules/admin/data/record-deletion";
import { RECORD_DELETION_OFF_MESSAGE } from "@/src/modules/admin/lib/record-deletion";

describe("record deletion switch", () => {
  beforeEach(() => {
    state.row = null;
    state.org = "org";
  });

  it("allows deleting when the setting was never saved", async () => {
    expect(await isRecordDeletionAllowed("org")).toBe(true);
    expect(await assertRecordDeletionAllowed("org")).toEqual({ ok: true });
  });

  it("allows deleting when the setting is switched on", async () => {
    state.row = { value: { enabled: true }, status: "ACTIVE" };
    expect(await assertRecordDeletionAllowed("org")).toEqual({ ok: true });
  });

  it("refuses with the plain message when switched off", async () => {
    state.row = { value: { enabled: false }, status: "ACTIVE" };
    expect(await isRecordDeletionAllowed("org")).toBe(false);
    expect(await assertRecordDeletionAllowed("org")).toEqual({ ok: false, message: RECORD_DELETION_OFF_MESSAGE });
    expect(RECORD_DELETION_OFF_MESSAGE).toContain("Settings → Security switches");
  });

  it("ignores a switched-off value that is no longer active", async () => {
    state.row = { value: { enabled: false }, status: "INACTIVE" };
    expect(await assertRecordDeletionAllowed("org")).toEqual({ ok: true });
  });

  it("refuses when there is no organisation", async () => {
    expect(await assertRecordDeletionAllowed(null)).toEqual({ ok: false, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." });
  });

  it("checks the signed-in person's organisation", async () => {
    state.row = { value: { enabled: false }, status: "ACTIVE" };
    expect(await assertSessionRecordDeletionAllowed()).toEqual({ ok: false, message: RECORD_DELETION_OFF_MESSAGE });
    state.row = null;
    expect(await assertSessionRecordDeletionAllowed()).toEqual({ ok: true });
    state.org = null;
    expect((await assertSessionRecordDeletionAllowed()).ok).toBe(false);
  });
});
