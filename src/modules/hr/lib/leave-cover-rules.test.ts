import { describe, expect, it } from "vitest";

import { canChangeLeaveCover } from "./leave-cover-rules";

const base = {
  status: "APPROVED",
  endDate: "2026-12-18",
  today: "2026-12-10",
  isOwner: false,
  canManageLeave: false,
  isOnRoute: false,
};

describe("canChangeLeaveCover", () => {
  it("lets the person on leave, HR or someone on the route change it", () => {
    expect(canChangeLeaveCover({ ...base, isOwner: true })).toBe(true);
    expect(canChangeLeaveCover({ ...base, canManageLeave: true })).toBe(true);
    expect(canChangeLeaveCover({ ...base, isOnRoute: true })).toBe(true);
    expect(canChangeLeaveCover(base)).toBe(false);
  });

  it("stays open while waiting for approval and on the last day", () => {
    expect(canChangeLeaveCover({ ...base, isOwner: true, status: "PENDING_APPROVAL" })).toBe(true);
    expect(canChangeLeaveCover({ ...base, isOwner: true, endDate: "2026-12-10" })).toBe(true);
  });

  it("closes once the leave is over or the request is closed", () => {
    expect(canChangeLeaveCover({ ...base, isOwner: true, endDate: "2026-12-09" })).toBe(false);
    for (const status of ["REJECTED", "CANCELLED", "WITHDRAWN", "RETURNED", "DRAFT"]) {
      expect(canChangeLeaveCover({ ...base, canManageLeave: true, status })).toBe(false);
    }
  });
});
