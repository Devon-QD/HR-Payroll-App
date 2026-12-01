import { describe, expect, it } from "vitest";

import { isHrManagedWorkforce } from "@/src/modules/hr/lib/hr-managed-workforce";
import { evaluatePayrollReadiness } from "@/src/modules/payroll/lib/payroll-readiness";
import {
  DEFAULT_WORKFORCE_STATUTORY_DEFAULTS,
  parseWorkforceStatutoryDefaults,
  statutoryDefaultMismatchWarnings,
  statutoryDefaultsForCategory,
} from "@/src/modules/payroll/lib/workforce-statutory-defaults";

describe("workforce statutory defaults", () => {
  it("defaults BOARD to PAYE only", () => {
    expect(
      statutoryDefaultsForCategory(DEFAULT_WORKFORCE_STATUTORY_DEFAULTS, "BOARD"),
    ).toEqual({
      exemptFromNis: true,
      exemptFromHealthSurcharge: true,
      exemptFromPaye: false,
    });
    expect(
      statutoryDefaultsForCategory(DEFAULT_WORKFORCE_STATUTORY_DEFAULTS, "EMPLOYEE"),
    ).toBeNull();
  });

  it("parses the configured setting and falls back when absent", () => {
    expect(parseWorkforceStatutoryDefaults(null)).toEqual(
      DEFAULT_WORKFORCE_STATUTORY_DEFAULTS,
    );
    expect(
      parseWorkforceStatutoryDefaults({
        BOARD: { exemptFromNis: true, exemptFromHealthSurcharge: false },
        NOT_A_CATEGORY: { exemptFromNis: true },
      }),
    ).toEqual({
      BOARD: {
        exemptFromNis: true,
        exemptFromHealthSurcharge: false,
        exemptFromPaye: false,
      },
    });
  });

  it("warns when a board profile is charged NIS or Health Surcharge", () => {
    const defaults = DEFAULT_WORKFORCE_STATUTORY_DEFAULTS.BOARD!;
    expect(
      statutoryDefaultMismatchWarnings({
        workforceCategory: "BOARD",
        defaults,
        profile: { exemptFromNis: false, exemptFromHealthSurcharge: false, exemptFromPaye: false },
      })[0],
    ).toMatch(/NIS and Health Surcharge/);
    expect(
      statutoryDefaultMismatchWarnings({
        workforceCategory: "BOARD",
        defaults,
        profile: { exemptFromNis: true, exemptFromHealthSurcharge: true, exemptFromPaye: false },
      }),
    ).toEqual([]);
  });

  it("surfaces the mismatch as a non-blocking readiness warning", () => {
    const result = evaluatePayrollReadiness({
      hasCurrentContract: true,
      baseSalary: 5000,
      nisNumber: null,
      birNumber: "123",
      paymentMethod: "CHEQUE",
      bankAccounts: [],
      exemptFromNis: true,
      exemptFromPaye: false,
      workforceCategory: "BOARD",
      exemptFromHealthSurcharge: false,
      categoryStatutoryDefaults: DEFAULT_WORKFORCE_STATUTORY_DEFAULTS.BOARD,
      hasProfile: true,
    });
    expect(result.isReady).toBe(true);
    expect(result.softWarnings?.join(" ")).toMatch(/Health Surcharge/);
  });
});

describe("HR-managed workforce", () => {
  it("excludes board members only", () => {
    expect(isHrManagedWorkforce("BOARD")).toBe(false);
    expect(isHrManagedWorkforce("EMPLOYEE")).toBe(true);
    expect(isHrManagedWorkforce("CONTRACTOR")).toBe(true);
    expect(isHrManagedWorkforce(null)).toBe(true);
  });
});
