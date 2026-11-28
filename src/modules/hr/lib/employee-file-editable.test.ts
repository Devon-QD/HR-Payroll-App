import { describe, expect, it } from "vitest";

import {
  EMPLOYEE_FILE_FROZEN_MESSAGE,
  isEmployeeFileFrozen,
} from "./employee-file-editable";

describe("isEmployeeFileFrozen", () => {
  it("treats null/undefined as editable", () => {
    expect(isEmployeeFileFrozen(null)).toBe(false);
    expect(isEmployeeFileFrozen(undefined)).toBe(false);
  });

  it("treats any freeze timestamp as frozen", () => {
    expect(isEmployeeFileFrozen(new Date("2026-01-01T00:00:00.000Z"))).toBe(
      true,
    );
    expect(isEmployeeFileFrozen("2026-01-01T00:00:00.000Z")).toBe(true);
  });

  it("exposes a stable offboarding freeze message", () => {
    expect(EMPLOYEE_FILE_FROZEN_MESSAGE).toMatch(/frozen/i);
  });
});
