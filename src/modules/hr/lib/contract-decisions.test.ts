import { describe, expect, it } from "vitest";

import { contractMatches, contractsToDecide, decisionWhen, endsIn, probationText, type ContractDecisionFacts } from "./contract-decisions";

const contract = (over: Partial<ContractDecisionFacts>): ContractDecisionFacts => ({
  id: "c1",
  employeeId: "e1",
  employeeName: "Sam Reid",
  positionTitle: "Clerk",
  status: "ACTIVE",
  isCurrent: true,
  endDate: "2029-06-07",
  probationEndDate: null,
  daysUntilExpiry: 895,
  daysUntilProbationEnd: null,
  probationCategory: "NO_PROBATION",
  endSettled: false,
  ...over,
});

describe("contractsToDecide", () => {
  it("lists late probations first, then what ends soonest", () => {
    const rows = contractsToDecide([
      contract({ id: "a", endDate: "2027-01-14", daysUntilExpiry: 20 }),
      contract({ id: "b", probationEndDate: "2026-12-28", daysUntilProbationEnd: 3, probationCategory: "ENDING_SOON" }),
      contract({ id: "c", probationEndDate: "2026-12-18", daysUntilProbationEnd: -7, probationCategory: "ENDED" }),
    ]);
    expect(rows.map((row) => [row.key, row.when, row.action])).toEqual([
      ["probation-c", "7 days late", "Decide"],
      ["probation-b", "In 3 days", "Decide"],
      ["contract-a", "In 20 days", "Renew or let it end"],
    ]);
    expect(rows[0]!.href).toBe("/people/employees/e1/contracts/c/probation");
  });

  it("leaves out what is settled, far off, no longer current, or from before decisions were recorded", () => {
    expect(
      contractsToDecide([
        contract({ daysUntilExpiry: 20, endSettled: true }),
        contract({ daysUntilExpiry: 91 }),
        contract({ isCurrent: false, daysUntilExpiry: -5 }),
        contract({ probationEndDate: "2025-02-01", daysUntilProbationEnd: -690, probationCategory: "ENDED" }),
        contract({ probationEndDate: "2026-12-18", daysUntilProbationEnd: -7, probationCategory: "CONFIRMED" }),
      ]),
    ).toEqual([]);
  });

  it("asks both questions when one person has both", () => {
    const both = contract({ daysUntilExpiry: 30, endDate: "2027-01-24", probationEndDate: "2026-12-26", daysUntilProbationEnd: 1, probationCategory: "ENDING_SOON" });
    expect(contractsToDecide([both]).map((row) => row.when)).toEqual(["Tomorrow", "In 30 days"]);
  });
});

describe("words", () => {
  it("counts one day as a day", () => {
    expect([decisionWhen(-1), decisionWhen(0), decisionWhen(1), decisionWhen(2)]).toEqual(["1 day late", "Today", "Tomorrow", "In 2 days"]);
  });
  it("says months when an end is further off, and nothing after a year", () => {
    expect([endsIn(20), endsIn(157), endsIn(895), endsIn(-1), endsIn(null)]).toEqual(["In 20 days", "In 5 months", null, "Ended 1 day ago", null]);
  });
  it("marks only an undecided, ended probation as late", () => {
    expect(probationText({ probationCategory: "ENDED", probationEndDate: "2026-12-18" })).toEqual({ text: "Ended, not decided", late: true });
    expect(probationText({ probationCategory: "ENDED", probationEndDate: "2025-02-01" }).late).toBe(false);
    expect(probationText({ probationCategory: "LATER", probationEndDate: "2027-01-04" }).text).toMatch(/^Ends /);
  });
  it("finds a contract by name or number, in any order", () => {
    const row = { employeeName: "Sam Reid", contractNumber: "CON-0016", employeeNumber: "16" };
    expect(contractMatches(row, "reid sam")).toBe(true);
    expect(contractMatches(row, "con-0016")).toBe(true);
    expect(contractMatches(row, "jordan")).toBe(false);
  });
});
