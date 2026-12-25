import { describe, expect, it } from "vitest";

import { readinessGroups } from "./payroll-readiness-groups";

const TD1 = "2027 tax profile has no TD1 recorded. PAYE is higher because no personal allowance is given.";
const FILE = "Employee file incomplete (2 of 4).";
const row = (employeeId: string, blockingIssues: string[] = [], softWarnings: string[] = []) => ({
  employeeId, displayName: employeeId, isReady: blockingIssues.length === 0, blockingIssues, softWarnings,
});
const TODAY = "2026-12-25";
const shape = (groups: ReturnType<typeof readinessGroups>) => groups.map((group) => [group.key, group.entries.map((entry) => entry.row.employeeId)]);

describe("readinessGroups", () => {
  const rows = [row("ok"), row("both", [], [TD1, FILE]), row("td1", [], [TD1]), row("bank", ["Account number missing"], [TD1]), row("odd", [], ["Pay frequency not set."])];

  it("puts who can't be paid first, and someone with two things under both", () => {
    expect(shape(readinessGroups(rows, "all", TODAY))).toEqual([
      ["blocked", ["bank"]],
      ["td1-2027", ["both", "td1"]],
      ["other", ["odd"]],
      ["file", ["both"]],
      ["ready", ["ok"]],
    ]);
  });

  it("gives each its own button, and none where HR has to finish", () => {
    const by = new Map(readinessGroups(rows, "all", TODAY).map((group) => [group.key, group.entries[0]!]));
    expect(by.get("blocked")!.fix).toEqual({ label: "Fix bank details", href: "/payroll/employees/bank" });
    expect(by.get("blocked")!.issue).toBe("Account number missing · No 2027 TD1");
    expect(by.get("td1-2027")!.fix).toEqual({ label: "Record TD1", href: "/payroll/employees/both?year=2027#tax" });
    expect(by.get("file")!.fix).toBeNull();
    expect(by.get("file")!.issue).toBe("2 of 4 parts done");
  });

  it("keeps the years apart, and has no button for a year the form can't save", () => {
    const groups = readinessGroups([row("a", [], [TD1.replace("2027", "2025")]), row("b", [], [TD1])], "all", TODAY);
    expect(groups.map((group) => group.key)).toEqual(["td1-2025", "td1-2027"]);
    expect(groups[0]!.entries[0]!.fix).toBeNull();
  });

  it("shows only what was asked for", () => {
    expect(shape(readinessGroups(rows, "ready", TODAY))).toEqual([["ready", ["ok"]]]);
    expect(shape(readinessGroups(rows, "blocked", TODAY))).toEqual([["blocked", ["bank"]]]);
    expect(readinessGroups(rows, "check", TODAY).map((group) => group.key)).toEqual(["td1-2027", "other", "file"]);
  });

  it("loses nobody", () => {
    const found = new Set(readinessGroups(rows, "all", TODAY).flatMap((group) => group.entries.map((entry) => entry.row.employeeId)));
    expect(found.size).toBe(rows.length);
  });
});
