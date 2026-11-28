import { describe, expect, it } from "vitest";

import {
  inferLeaveTypeCategory,
  isLeaveTypeCategory,
} from "@/src/modules/hr/lib/infer-leave-type-category";

describe("inferLeaveTypeCategory", () => {
  it("maps vacation, sick, personal, and other by code/name", () => {
    expect(inferLeaveTypeCategory("VACATION", "Vacation")).toBe("VACATION");
    expect(inferLeaveTypeCategory("AL", "Annual leave")).toBe("VACATION");
    expect(inferLeaveTypeCategory("VAC", "Vacation Leave")).toBe("VACATION");
    expect(inferLeaveTypeCategory("SICK", "Sick leave")).toBe("SICK");
    expect(
      inferLeaveTypeCategory("PERS", "Personal / compassionate"),
    ).toBe("PERSONAL");
    expect(inferLeaveTypeCategory("STUDY", "Study")).toBe("OTHER");
  });

  it("validates enum-like strings", () => {
    expect(isLeaveTypeCategory("VACATION")).toBe(true);
    expect(isLeaveTypeCategory("vacation")).toBe(false);
  });
});
