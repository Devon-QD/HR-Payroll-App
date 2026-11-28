import { describe, expect, it } from "vitest";

import { LEAVE_CATEGORY_COLORS } from "@/src/modules/hr/lib/employee-employment-span";
import {
  resolveLeaveDisplayColour,
  resolveLeaveDisplayToken,
} from "@/src/modules/hr/lib/leave-display-colour";

describe("resolveLeaveDisplayColour", () => {
  it("uses the timeline category palette for VACATION/SICK/PERSONAL", () => {
    expect(
      resolveLeaveDisplayColour({
        leaveTypeCategory: "VACATION",
        leaveTypeColour: "#111111",
        leaveTypeName: "Vacation",
      }),
    ).toBe(LEAVE_CATEGORY_COLORS.vacation);
    expect(
      resolveLeaveDisplayColour({
        leaveTypeCategory: "SICK",
        leaveTypeColour: null,
        leaveTypeName: "Sick",
      }),
    ).toBe(LEAVE_CATEGORY_COLORS.sick);
    expect(
      resolveLeaveDisplayColour({
        leaveTypeCategory: "PERSONAL",
        leaveTypeColour: null,
        leaveTypeName: "Personal",
      }),
    ).toBe(LEAVE_CATEGORY_COLORS.personal);
  });

  it("uses type colour for OTHER when hex is valid", () => {
    expect(
      resolveLeaveDisplayColour({
        leaveTypeCategory: "OTHER",
        leaveTypeColour: "#336699",
        leaveTypeName: "Study",
        leaveTypeCode: "STUDY",
      }),
    ).toBe("#336699");
  });

  it("falls back to amber for OTHER without a valid type colour", () => {
    expect(
      resolveLeaveDisplayColour({
        leaveTypeCategory: "OTHER",
        leaveTypeColour: null,
        leaveTypeName: "Study",
      }),
    ).toBe(LEAVE_CATEGORY_COLORS.other);
  });

  it("infers category when DB category is missing", () => {
    expect(
      resolveLeaveDisplayToken({
        leaveTypeCode: "VAC",
        leaveTypeName: "Vacation Leave",
        leaveTypeColour: null,
      }),
    ).toBe("vacation");
  });
});
