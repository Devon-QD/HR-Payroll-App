import { describe, expect, it } from "vitest";

import { parseStatutoryWhatIfRequest } from "./statutory-what-if-request";
import { validateWhatIfPayeDraft } from "./statutory-what-if";

describe("parseStatutoryWhatIfRequest", () => {
  it("requires a pay period", () => {
    expect(parseStatutoryWhatIfRequest(null)).toBeNull();
    expect(parseStatutoryWhatIfRequest({ payrollPeriodId: " " })).toBeNull();
  });

  it("parses a draft from form strings, blank upper limit = open-ended", () => {
    const parsed = parseStatutoryWhatIfRequest({
      payrollPeriodId: "p1",
      paye: {
        personalAllowanceAnnual: "90,000",
        nisDeductiblePortion: "0.7",
        approvedDeductionCapAnnual: "60000",
        brackets: [
          { upToAmount: "1000000", ratePercent: "25" },
          { upToAmount: "", ratePercent: "30" },
        ],
      },
      nisVersionEffectiveFrom: "2027-01-04",
      healthConfigId: "",
    });
    expect(parsed).toEqual({
      payrollPeriodId: "p1",
      paye: {
        personalAllowanceAnnual: 90_000,
        nisDeductiblePortion: 0.7,
        approvedDeductionCapAnnual: 60_000,
        brackets: [
          { upToAmount: 1_000_000, ratePercent: 25 },
          { upToAmount: null, ratePercent: 30 },
        ],
      },
      nisVersionEffectiveFrom: "2027-01-04",
      healthConfigId: null,
    });
  });

  it("keeps junk numbers as NaN so validation rejects them", () => {
    const parsed = parseStatutoryWhatIfRequest({
      payrollPeriodId: "p1",
      paye: { personalAllowanceAnnual: "abc", nisDeductiblePortion: "", approvedDeductionCapAnnual: "1", brackets: [] },
      nisVersionEffectiveFrom: "not-a-date",
    });
    expect(parsed?.nisVersionEffectiveFrom).toBeNull();
    expect(validateWhatIfPayeDraft(parsed!.paye!).length).toBeGreaterThanOrEqual(3);
  });
});
