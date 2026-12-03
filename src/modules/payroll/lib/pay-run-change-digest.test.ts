import { describe, expect, it } from "vitest";

import {
  buildPayRunChangeDigest,
  payRunChangeDigestHasSignal,
} from "./pay-run-change-digest";

describe("buildPayRunChangeDigest", () => {
  it("lists a PAYE that started even when net pay barely moved", () => {
    const amounts = { paye: 0, nis: 450, healthSurcharge: 41.6 };
    const digest = buildPayRunChangeDigest({
      excludedCount: 0,
      varianceFlags: [],
      slips: [
        {
          employeeId: "e21",
          employeeName: "Employee 21",
          isExcluded: false,
          payrollWarnings: [],
          lineItems: [],
          statutory: { prior: amounts, current: { ...amounts, paye: 37.19 } },
        },
        {
          employeeId: "e22",
          employeeName: "Employee 22",
          isExcluded: false,
          payrollWarnings: [],
          lineItems: [],
          statutory: { prior: amounts, current: amounts },
        },
      ],
    });
    const statutory = digest.categories.find((category) => category.key === "statutory");
    expect(statutory?.employeeCount).toBe(1);
    expect(statutory?.examples).toEqual([
      { employeeId: "e21", employeeName: "Employee 21", detail: "PAYE started: $0.00 → $37.19" },
    ]);
    expect(payRunChangeDigestHasSignal(digest)).toBe(true);
  });

  it("aggregates OT/bonus lines, leave, overrides, and soft warnings", () => {
    const digest = buildPayRunChangeDigest({
      excludedCount: 1,
      varianceFlags: [
        {
          employeeId: "e1",
          employeeName: "Ada Lovelace",
          priorNet: 5000,
          currentNet: 6200,
          deltaNet: 1200,
          reason: "ABSOLUTE",
          requiresExplanation: true,
        },
        {
          employeeId: "e2",
          employeeName: "New Hire",
          priorNet: 0,
          currentNet: 4000,
          deltaNet: 4000,
          reason: "NEW",
          requiresExplanation: true,
        },
      ],
      slips: [
        {
          employeeId: "e1",
          employeeName: "Ada Lovelace",
          isExcluded: false,
          payrollWarnings: ["BIR number missing."],
          lineItems: [
            {
              code: "OVERTIME",
              label: "Overtime",
              amount: "800.00",
            },
            {
              code: "BONUS",
              label: "Performance bonus",
              amount: "500.00",
            },
          ],
          snapshot: {
            version: 2,
            payslip: {
              employee: {
                id: "e1",
                employeeNumber: "E1",
                displayName: "Ada Lovelace",
                nisNumber: null,
                birNumber: null,
              },
              period: {
                label: "Jul 2026",
                asOf: "2026-07-31",
                payFrequency: "MONTHLY",
                paymentMethod: "BANK",
              },
              currency: "TTD",
              earnings: [],
              baseSalary: 5000,
              allowancesTotal: 0,
              grossPay: 6300,
              monthlyTaxableEarnings: 6300,
              deductions: [
                {
                  label: "Unpaid leave — Sick",
                  amount: 200,
                },
                {
                  label: "PAYE",
                  amount: 100,
                  detail: "Override · board direction",
                },
              ],
              totalDeductions: 300,
              netPay: 6000,
              employerContributions: [],
              bankDistribution: null,
              nis: null,
              paye: null,
              health: null,
              readiness: { isReady: true, blockingIssues: [] },
              warnings: [],
              notes: [],
            },
            meta: {
              organizationName: "Acme Ltd",
              jobTitle: "Engineer",
              departmentName: "Engineering",
            },
            statutory: {
              payeConfigId: null,
              payeVersionLabel: null,
              payeEffectiveFrom: null,
              healthConfigId: null,
              healthVersionLabel: null,
              healthEffectiveFrom: null,
              nisVersionLabel: null,
              nisEffectiveFrom: null,
              nisClassCount: 0,
              priorEmployment: {
                taxableIncomeYtd: 10000,
                payeDeductedYtd: 500,
                recordCount: 1,
                allVerified: false,
              },
            },
          },
        },
        {
          employeeId: "e3",
          employeeName: "Excluded",
          isExcluded: true,
          payrollWarnings: ["Should ignore"],
          lineItems: [{ code: "BONUS", label: "Bonus", amount: "99" }],
        },
      ],
    });

    expect(digest.netVarianceCount).toBe(2);
    expect(digest.netVarianceTotalDelta).toBe(5200);
    expect(digest.newPayeeCount).toBe(1);
    expect(digest.excludedCount).toBe(1);
    expect(digest.softWarningEmployeeCount).toBe(1);

    const keys = digest.categories.map((c) => c.key);
    expect(keys).toContain("leave");
    expect(keys).toContain("overtime");
    expect(keys).toContain("bonus");
    expect(keys).toContain("overrides");
    expect(keys).toContain("readiness");
    expect(keys).toContain("prior_employment");
    expect(payRunChangeDigestHasSignal(digest)).toBe(true);
  });

  it("returns empty signal when nothing notable", () => {
    const digest = buildPayRunChangeDigest({
      excludedCount: 0,
      varianceFlags: [],
      slips: [
        {
          employeeId: "e1",
          employeeName: "Steady",
          isExcluded: false,
          payrollWarnings: [],
          lineItems: [],
        },
      ],
    });
    expect(payRunChangeDigestHasSignal(digest)).toBe(false);
  });
});
