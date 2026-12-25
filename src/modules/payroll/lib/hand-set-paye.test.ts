import { describe, expect, it } from "vitest";

import { HAND_SET_PAYE_ON_EXTRA, handSetPayeWarning, isHandSetPayeWarning } from "./hand-set-paye";

const paye = { monthlyPaye: 500, annualTax: 6000, payePaidYtdBefore: 4500, payePositionStatus: "NORMAL" };

describe("PAYE set by hand", () => {
  it("says nothing when it matches, is lower, or is only rounded", () => {
    for (const amount of [0, 400, 500, 501]) expect(handSetPayeWarning({ amount, paye, exempt: false })).toBeNull();
    expect(handSetPayeWarning({ amount: 900, paye: null, exempt: false })).toBeNull();
  });

  it("gives both amounts when it is more than the app works out", () => {
    const text = handSetPayeWarning({ amount: 1200, paye, exempt: false })!;
    expect(text).toBe("PAYE set by hand (1,200.00) is 700.00 more than the app works out (500.00).");
    expect(isHandSetPayeWarning(text)).toBe(true);
    // Both reach the pay run's problem list.
    expect(isHandSetPayeWarning(HAND_SET_PAYE_ON_EXTRA)).toBe(true);
  });

  it("says when the year's tax is passed, and when earlier pay is missing", () => {
    const text = handSetPayeWarning({ amount: 2000, paye: { ...paye, payePositionStatus: "PRIOR_EMPLOYMENT_DATA_REQUIRED" }, exempt: false });
    expect(text).toBe(
      "PAYE set by hand (2,000.00) is 1,500.00 more than the app works out (500.00). It brings PAYE this year to 6,500.00, above the year's tax of 6,000.00. Pay from earlier this year is not recorded, so the app's figure may be too low.",
    );
  });

  it("questions PAYE for somebody who does not pay it", () => {
    expect(handSetPayeWarning({ amount: 50, paye: null, exempt: true })).toContain("not paying PAYE");
    expect(handSetPayeWarning({ amount: 0, paye: null, exempt: true })).toBeNull();
  });
});
