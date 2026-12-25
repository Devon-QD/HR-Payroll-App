import { describe, expect, it } from "vitest";

import { parseReadinessView, readinessIssues, readinessNextStep, readinessState, shortReadinessIssue, sortByReadiness } from "./payroll-readiness-view";

const TD1 = "2026 tax profile has no TD1 recorded. PAYE is higher because no personal allowance is given.";
const row = (employeeId: string, isReady: boolean, blockingIssues: string[] = [], softWarnings: string[] = []) => ({ employeeId, isReady, blockingIssues, softWarnings });

describe("payroll readiness view", () => {
  it("puts who can't be paid first, then who has something to check", () => {
    const rows = [row("ready", true), row("check", true, [], [TD1]), row("blocked", false, ["NIS number missing"], [TD1])];
    expect(sortByReadiness(rows).map((r) => r.employeeId)).toEqual(["blocked", "check", "ready"]);
    expect(rows.map(readinessState)).toEqual(["ready", "check", "blocked"]);
  });

  it("shortens the TD1 notices and leaves the rest as written", () => {
    expect(shortReadinessIssue(TD1)).toBe("No 2026 TD1");
    expect(shortReadinessIssue("No 2026 tax profile / TD1 on file. 2026 PAYE is higher until a TD1 is recorded.")).toBe("No 2026 TD1");
    expect(shortReadinessIssue("Employee file incomplete (0 of 4).")).toBe("Employee file incomplete (0 of 4)");
  });

  it("lists what stops payment before warnings", () => {
    expect(readinessIssues(row("a", false, ["NIS number missing"], [TD1]))).toEqual(["NIS number missing", TD1]);
  });

  it("offers the step that fixes the first thing, and none when payroll can't", () => {
    expect(readinessNextStep(row("a", false, ["Account number missing"]))?.label).toBe("Fix bank details");
    expect(readinessNextStep(row("a", false, ["NIS number missing"]))?.label).toBe("Fix pay details");
    expect(readinessNextStep(row("a", true, [], ["Employee file incomplete (0 of 4).", TD1]), "2026-12-25")).toEqual({ label: "Record TD1", href: "/payroll/employees/a?year=2026#tax" });
    expect(readinessNextStep(row("a", true, [], ["Employee file incomplete (0 of 4)."]))).toBeNull();
    expect(readinessNextStep(row("a", true))).toBeNull();
  });

  it("reads the view from the address", () => {
    expect(["blocked", "check", "ready", "x", undefined].map((v) => parseReadinessView(v))).toEqual(["blocked", "check", "ready", "all", "all"]);
  });
});
