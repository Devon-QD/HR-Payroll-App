import { describe, expect, it } from "vitest";

import { canRemove, canWrite, readableVisibilities, validateCommentBody } from "@/src/modules/admin/lib/record-comments";

const viewer = (codes: string[], employeeId: string | null = null, userId = "u1") => ({
  userId,
  employeeId,
  can: (code: string) => codes.includes(code),
});

describe("record comments", () => {
  it("lets HR read and write both kinds on an employee record", () => {
    const hr = viewer(["people.manage"]);
    expect(readableVisibilities("EMPLOYEE", "e1", hr)).toEqual(["INTERNAL", "EMPLOYEE"]);
    expect(canWrite("EMPLOYEE", "e1", "INTERNAL", hr)).toBe(true);
  });

  it("lets the employee see and reply to the shared thread only", () => {
    const self = viewer(["people.profile.view_own"], "e1");
    expect(readableVisibilities("EMPLOYEE", "e1", self)).toEqual(["EMPLOYEE"]);
    expect(canWrite("EMPLOYEE", "e1", "EMPLOYEE", self)).toBe(true);
    expect(canWrite("EMPLOYEE", "e1", "INTERNAL", self)).toBe(false);
    expect(readableVisibilities("EMPLOYEE", "e2", self)).toEqual([]);
  });

  it("keeps directory-only viewers out of employee notes", () => {
    expect(readableVisibilities("EMPLOYEE", "e1", viewer(["people.directory.view"]))).toEqual([]);
  });

  it("lets the assets team read, and asset managers write", () => {
    expect(readableVisibilities("ASSET", "a1", viewer(["assets.view"]))).toEqual(["INTERNAL"]);
    expect(canWrite("ASSET", "a1", "INTERNAL", viewer(["assets.view"]))).toBe(false);
    expect(canWrite("ASSET", "a1", "INTERNAL", viewer(["assets.manage"]))).toBe(true);
    expect(canWrite("ASSET", "a1", "EMPLOYEE", viewer(["assets.manage"]))).toBe(false);
  });

  it("lets authors and managers remove, once", () => {
    const comment = { entity: "EMPLOYEE" as const, authorUserId: "u1", deletedAt: null };
    expect(canRemove(comment, viewer([], "e1", "u1"))).toBe(true);
    expect(canRemove(comment, viewer([], "e2", "u2"))).toBe(false);
    expect(canRemove(comment, viewer(["people.manage"], null, "u3"))).toBe(true);
    expect(canRemove({ ...comment, deletedAt: new Date() }, viewer(["people.manage"]))).toBe(false);
  });

  it("checks the body", () => {
    expect(validateCommentBody("  hi \r\n")).toEqual({ ok: true, value: "hi" });
    expect(validateCommentBody("   ").ok).toBe(false);
    expect(validateCommentBody("x".repeat(4001)).ok).toBe(false);
  });
});
