import { describe, expect, it } from "vitest";

import { cleanGettingStarted, gettingStarted } from "@/src/modules/hr/lib/getting-started";

const base = { today: "2027-01-20", hireDate: "2027-01-04", asked: false, saved: [] as string[], hasPhone: true, hasAddress: true, hasEmergencyContact: false, hasTd1: false, canAskForLeave: true };

describe("gettingStarted", () => {
  it("ticks a step from the record, or once it was opened", () => {
    const result = gettingStarted({ ...base, saved: ["payslip"] })!;
    expect(result.steps.filter((s) => s.done).map((s) => s.id)).toEqual(["details", "payslip"]);
    expect(result.done).toBe(2);
    expect(result.steps[2]!.label).toBe("Hand in your TD1 for 2027");
  });

  it("shows by itself only to someone new who has not finished or skipped it", () => {
    expect(gettingStarted({ ...base, hireDate: "2025-01-04" })).toBeNull();
    expect(gettingStarted({ ...base, saved: ["skip"] })).toBeNull();
    expect(gettingStarted({ ...base, hasEmergencyContact: true, hasTd1: true, saved: ["leave", "payslip"] })).toBeNull();
    expect(gettingStarted({ ...base, hireDate: "2027-02-01" })).not.toBeNull();
  });

  it("comes back from Guides, whatever the date", () => {
    expect(gettingStarted({ ...base, hireDate: "2025-01-04", saved: ["skip"], asked: true })?.steps).toHaveLength(5);
  });

  it("leaves leave out for someone who cannot ask for it", () => {
    expect(gettingStarted({ ...base, canAskForLeave: false })!.steps.some((s) => s.id === "leave")).toBe(false);
  });

  it("keeps only what it knows", () => {
    expect(cleanGettingStarted(["skip", "skip", "payslip", "constructor", "x"])).toEqual(["skip", "payslip"]);
  });
});
