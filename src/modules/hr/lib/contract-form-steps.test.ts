import { describe, expect, it } from "vitest";

import { contractSteps, stepForField } from "@/src/modules/hr/lib/contract-form-steps";

describe("contract form steps", () => {
  it("ends with a check, except when changing a contract", () => {
    expect(contractSteps(false).at(-1)).toBe("check");
    expect(contractSteps(true)).toEqual(["job", "pay", "leave"]);
  });

  it("finds the part for every refusal the server sends", () => {
    const where = Object.fromEntries(
      ["contractType", "changeType", "startDate", "endDate", "positionId", "jobTitle", "employmentModelCode", "contractNumber"].map((n) => [n, stepForField(n)]),
    );
    expect(new Set(Object.values(where))).toEqual(new Set(["job"]));
    for (const name of ["allowances", "allowance.0.amount", "baseSalary", "payBasis", "standardHoursPerDay", "gratuityEligible", "gratuityRate", "gratuityTaxRate", "currency", "noticePeriodDays", "fte", "probationEndDate"]) expect(stepForField(name), name).toBe("pay");
    for (const name of ["vacationLeaveDays", "sickLeaveDays", "leaveMilestoneCompletedYears", "leaveYear.1.personalDays"]) expect(stepForField(name), name).toBe("leave");
  });
});
