import { describe, expect, it } from "vitest";

import {
  employeeLifecycleHref,
  resolveEmploymentStartDate,
} from "@/src/modules/hr/lib/employee-lifecycle-href";

describe("employeeLifecycleHref", () => {
  it("builds the hire / exit workspace path", () => {
    expect(employeeLifecycleHref("e1")).toBe(
      "/people/employees/e1/lifecycle",
    );
    expect(employeeLifecycleHref("e1", "offboarding")).toBe(
      "/people/employees/e1/lifecycle#offboarding",
    );
  });
});

describe("resolveEmploymentStartDate", () => {
  it("prefers contract start over hire date", () => {
    expect(
      resolveEmploymentStartDate({
        hireDate: "2026-01-01",
        contractStartDate: "2026-07-01",
      }),
    ).toBe("2026-07-01");
  });

  it("falls back to hire date when no contract start", () => {
    expect(
      resolveEmploymentStartDate({
        hireDate: "2026-01-01",
        contractStartDate: null,
      }),
    ).toBe("2026-01-01");
  });
});
