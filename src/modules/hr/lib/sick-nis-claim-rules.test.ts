import { describe, expect, it } from "vitest";

import { checkNisClaim, claimDays, claimDeadline, estimateNisClaim, overlapsAnother } from "@/src/modules/hr/lib/sick-nis-claim-rules";

const base = {
  status: "NOT_STARTED",
  coversFrom: "2027-03-01",
  coversTo: "2027-03-14",
  reference: null,
  submittedOn: null,
  decidedOn: null,
  confirmedAmount: null,
  caseFrom: "2027-03-01",
  caseTo: "2027-03-31",
};

describe("NIS sickness claims", () => {
  it("counts days and the deadline from the first sick day", () => {
    expect(claimDays("2027-03-01", "2027-03-14")).toBe(14);
    expect(claimDeadline("2027-03-01", 7)).toBe("2027-03-07");
  });

  it("estimates after the waiting days, only on the first claim, capped at the top band", () => {
    const first = estimateNisClaim({ monthlySalary: 5200, insurableCap: null, from: "2027-03-01", to: "2027-03-14", waitingDays: 3, benefitPercent: 60, firstClaim: true });
    // 5,200 × 12 ÷ 52 = 1,200 a week; 60% = 720; 720 ÷ 7 × 11 days.
    expect(first).toEqual({ amount: 1131.43, basis: "11 days after 3 waiting at 60% of 1,200.00 a week" });
    const later = estimateNisClaim({ monthlySalary: 5200, insurableCap: null, from: "2027-03-15", to: "2027-03-21", waitingDays: 3, benefitPercent: 60, firstClaim: false });
    expect(later?.amount).toBe(720);
    const capped = estimateNisClaim({ monthlySalary: 52000, insurableCap: 5200, from: "2027-03-15", to: "2027-03-21", waitingDays: 3, benefitPercent: 60, firstClaim: false });
    expect(capped?.amount).toBe(720);
    expect(estimateNisClaim({ monthlySalary: null, insurableCap: null, from: "2027-03-01", to: "2027-03-02", waitingDays: 3, benefitPercent: 60, firstClaim: true })).toBeNull();
  });

  it("keeps a claim to the case, with dates in order and a confirmed amount only once decided", () => {
    expect(checkNisClaim(base)).toMatchObject({ ok: true, claim: { status: "NOT_STARTED", confirmedAmount: null } });
    expect(checkNisClaim({ ...base, coversTo: "2027-04-02" })).toEqual({ ok: false, message: "The claim must cover days of this case only." });
    expect(checkNisClaim({ ...base, status: "SUBMITTED" })).toEqual({ ok: false, message: "Enter the day it was sent to NIS." });
    expect(checkNisClaim({ ...base, status: "APPROVED", submittedOn: "2027-03-05" })).toEqual({ ok: false, message: "Enter the day of NIS's decision." });
    expect(checkNisClaim({ ...base, status: "SUBMITTED", submittedOn: "2027-03-05", confirmedAmount: 500 })).toEqual({ ok: false, message: "Only an approved or paid claim has a confirmed amount." });
    expect(checkNisClaim({ ...base, status: "APPROVED", submittedOn: "2027-03-05", decidedOn: "2027-03-04" })).toEqual({ ok: false, message: "NIS can't decide before the claim was sent." });
    expect(checkNisClaim({ ...base, status: "APPROVED", submittedOn: "2027-03-05", decidedOn: "2027-03-20", confirmedAmount: 1000.005 })).toMatchObject({ ok: true, claim: { confirmedAmount: 1000.01 } });
  });

  it("refuses claims covering the same day twice", () => {
    expect(overlapsAnother({ coversFrom: "2027-03-10", coversTo: "2027-03-20" }, [{ coversFrom: "2027-03-01", coversTo: "2027-03-10" }])).toBe(true);
    expect(overlapsAnother({ coversFrom: "2027-03-11", coversTo: "2027-03-20" }, [{ coversFrom: "2027-03-01", coversTo: "2027-03-10" }])).toBe(false);
  });
});
