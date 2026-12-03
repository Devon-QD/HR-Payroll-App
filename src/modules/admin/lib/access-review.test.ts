import { describe, expect, it } from "vitest";

import { isReviewDue, reviewUser, sortReviewRows } from "@/src/modules/admin/lib/access-review";

const now = new Date("2026-12-03T12:00:00Z");
const base = {
  id: "u1",
  name: "Ana",
  email: "ana@example.com",
  lastLoginAt: new Date("2026-12-01T12:00:00Z"),
  createdAt: new Date("2026-01-01T00:00:00Z"),
  mfaActive: true,
  employeeLeft: false,
  roles: [{ code: "EMPLOYEE", name: "Employee", effectiveUntil: null }],
  permissions: ["people.profile.view_own"],
};

describe("reviewUser", () => {
  it("raises nothing for an ordinary active employee", () => {
    expect(reviewUser(base, now)).toMatchObject({ privileged: false, flags: [] });
  });

  it("flags privileged access without two-step verification", () => {
    const row = reviewUser({ ...base, mfaActive: false, roles: [{ code: "HR_OFFICER", name: "HR officer", effectiveUntil: null }] }, now);
    expect(row.privileged).toBe(true);
    expect(row.flags).toEqual(["PRIVILEGED_WITHOUT_MFA"]);
  });

  it("flags stale, never-used and leaver accounts and expired roles", () => {
    expect(reviewUser({ ...base, lastLoginAt: new Date("2026-08-01T00:00:00Z") }, now).flags).toEqual(["NO_RECENT_SIGN_IN"]);
    expect(reviewUser({ ...base, lastLoginAt: null }, now).flags).toEqual(["NEVER_SIGNED_IN"]);
    expect(reviewUser({ ...base, lastLoginAt: null, createdAt: new Date("2026-11-20T00:00:00Z") }, now).flags).toEqual([]);
    expect(reviewUser({ ...base, employeeLeft: true }, now).flags).toEqual(["EMPLOYEE_LEFT"]);
    expect(
      reviewUser({ ...base, roles: [{ code: "LEAVE_APPROVER", name: "Leave approver", effectiveUntil: new Date("2026-11-30") }] }, now).flags,
    ).toEqual(["ROLE_EXPIRED"]);
  });

  it("puts flagged and privileged accounts first", () => {
    const rows = sortReviewRows([
      reviewUser({ ...base, id: "a", name: "Zed" }, now),
      reviewUser({ ...base, id: "b", name: "Bea", employeeLeft: true }, now),
      reviewUser({ ...base, id: "c", name: "Cal", roles: [{ code: "AUDITOR", name: "Auditor", effectiveUntil: null }] }, now),
    ]);
    expect(rows.map((row) => row.id)).toEqual(["b", "c", "a"]);
  });
});

describe("isReviewDue", () => {
  it("is due when never done or 90 days have passed", () => {
    expect(isReviewDue(null, now)).toBe(true);
    expect(isReviewDue(new Date("2026-09-04T12:00:00Z"), now)).toBe(true);
    expect(isReviewDue(new Date("2026-10-01T00:00:00Z"), now)).toBe(false);
  });
});
