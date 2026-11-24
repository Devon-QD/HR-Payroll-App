import { describe, expect, it } from "vitest";

/**
 * Mirrors the same-day seat gate in assignEmployeeToPosition: a new seat that
 * starts on the same UTC day as the current assignment updates in place.
 */
function mustRejectAssignmentStart(input: {
  currentStartDate: string;
  newStartDate: string;
}): boolean {
  const sameUtcDay =
    input.currentStartDate.slice(0, 10) === input.newStartDate.slice(0, 10);
  if (sameUtcDay) {
    return false;
  }
  return input.newStartDate <= input.currentStartDate;
}

describe("assignment start date gate", () => {
  it("allows a same-day seat update (Jaden-style mid-month contract)", () => {
    expect(
      mustRejectAssignmentStart({
        currentStartDate: "2026-10-01",
        newStartDate: "2026-10-01",
      }),
    ).toBe(false);
  });

  it("allows a later start date", () => {
    expect(
      mustRejectAssignmentStart({
        currentStartDate: "2026-10-01",
        newStartDate: "2026-10-26",
      }),
    ).toBe(false);
  });

  it("rejects a start date before the current assignment", () => {
    expect(
      mustRejectAssignmentStart({
        currentStartDate: "2026-10-01",
        newStartDate: "2026-09-15",
      }),
    ).toBe(true);
  });
});
