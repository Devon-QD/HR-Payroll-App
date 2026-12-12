import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { overrideSteps } from "@/src/modules/payroll/data/get-statutory-overrides";

const at = new Date("2026-12-01T10:00:00Z");

describe("overrideSteps", () => {
  it("names the requester and the approver", () => {
    expect(overrideSteps({ status: "APPROVED", requestedByUserId: "a", approvedByUserId: "b", approvedAt: at }).map((s) => [s.action, s.userId])).toEqual([
      ["Requested", "a"],
      ["Approved", "b"],
    ]);
  });

  it("does not show the app's own overrides as someone approving their own request", () => {
    expect(overrideSteps({ status: "APPROVED", requestedByUserId: "a", approvedByUserId: "a", approvedAt: at })).toEqual([
      { action: "Filled in by the app after a change", userId: "a", at },
    ]);
  });
});
