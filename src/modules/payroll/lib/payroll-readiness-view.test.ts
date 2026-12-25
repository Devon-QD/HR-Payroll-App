import { describe, expect, it } from "vitest";

import { parseReadinessView, readinessState, shortReadinessIssue } from "./payroll-readiness-view";

const TD1 = "2026 tax profile has no TD1 recorded. PAYE is higher because no personal allowance is given.";
const row = (employeeId: string, isReady: boolean, blockingIssues: string[] = [], softWarnings: string[] = []) => ({ employeeId, isReady, blockingIssues, softWarnings });

describe("payroll readiness view", () => {
  it("puts each person in one of the three", () => {
    const rows = [row("ready", true), row("check", true, [], [TD1]), row("blocked", false, ["NIS number missing"], [TD1])];
    expect(rows.map(readinessState)).toEqual(["ready", "check", "blocked"]);
  });

  it("shortens the TD1 and file notices and leaves the rest as written", () => {
    expect(shortReadinessIssue(TD1)).toBe("No 2026 TD1");
    expect(shortReadinessIssue("No 2026 tax profile / TD1 on file. 2026 PAYE is higher until a TD1 is recorded.")).toBe("No 2026 TD1");
    expect(shortReadinessIssue("Employee file incomplete (0 of 4).")).toBe("Employee file 0 of 4");
  });

  it("reads the view from the address", () => {
    expect(["blocked", "check", "ready", "x", undefined].map((v) => parseReadinessView(v))).toEqual(["blocked", "check", "ready", "all", "all"]);
  });
});
