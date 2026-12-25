import { describe, expect, it } from "vitest";

import type { PayRunChangeDigest } from "./pay-run-change-digest";
import { amountChange, payRunChangeRows } from "./pay-run-changes";
import { evaluateNetPayVariance } from "./pay-variance";

const digest: PayRunChangeDigest = {
  netVarianceCount: 0, netVarianceTotalDelta: 0, newPayeeCount: 0, softWarningEmployeeCount: 0, excludedCount: 0,
  categories: [
    { key: "overtime", label: "Overtime", employeeCount: 1, examples: [{ employeeId: "ot", employeeName: "Casey", detail: "Overtime · 500.00" }] },
    { key: "overrides", label: "Set by hand", employeeCount: 1, examples: [{ employeeId: "same", employeeName: "Sam", detail: "PAYE · Override" }] },
    { key: "readiness", label: "x", employeeCount: 1, examples: [{ employeeId: "quiet", employeeName: "Quinn", detail: "No TD1" }] },
    { key: "bonus", label: "x", employeeCount: 1, examples: [{ employeeId: "extra", employeeName: "Eve", detail: "Bonus · 10.00" }] },
  ],
};
const person = (employeeId: string, priorNet: number | null, currentNet: number) => evaluateNetPayVariance({ employeeId, employeeName: employeeId, priorNet, currentNet });

describe("payRunChangeRows", () => {
  const rows = payRunChangeRows([person("quiet", 100, 100), person("small", 5000, 5010), person("ot", 5000, 5450), person("new", null, 1200), person("same", 90, 90), person("cut", 9000, 7000)], digest);

  it("lists who needs a note first, biggest change first, and leaves out who is the same", () => {
    expect(rows.map((row) => row.employeeId)).toEqual(["cut", "new", "ot", "small", "extra", "same"]);
    expect(rows.filter((row) => row.needsNote).map((row) => row.employeeId)).toEqual(["cut", "new"]);
  });

  it("says why, once", () => {
    const why = Object.fromEntries(rows.map((row) => [row.employeeId, row.why]));
    expect(why).toEqual({ cut: "Check the payslip", new: "First pay here", ot: "Overtime · 500.00", small: "Small change", extra: "Bonus · 10.00", same: "PAYE · Override" });
  });

  it("has no last time for someone new", () => {
    expect(rows.find((row) => row.employeeId === "new")).toMatchObject({ before: null, now: 1200, difference: 1200 });
  });
});

it("amountChange works in whole cents", () => {
  expect([amountChange(155400, 154200), amountChange(0.3, 0.1 + 0.2), amountChange(100, 410)]).toEqual(["1,200.00 more", "Same", "310.00 less"]);
});
