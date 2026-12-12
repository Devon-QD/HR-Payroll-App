import { describe, expect, it } from "vitest";

import { resolveProbationStatus } from "./contract-probation";
import {
  extensionPresets,
  formatAuthority,
  isEndDue,
  validateProbationDecision,
  type ProbationDecisionInput,
} from "./probation-decision";

const TODAY = "2026-12-12";
const contract = { startDate: "2026-06-15", endDate: "2027-06-14", probationEndDate: "2026-12-15" };
const input = (overrides: Partial<ProbationDecisionInput>): ProbationDecisionInput => ({
  outcome: "CONFIRM",
  newProbationEndDate: "",
  lastWorkingDay: "",
  reason: "",
  authorityType: "",
  authorityNumber: "",
  authorityDate: "",
  registryRecordId: "",
  ...overrides,
});
const errors = (overrides: Partial<ProbationDecisionInput>) =>
  Object.keys(validateProbationDecision(input(overrides), contract, TODAY)).sort();

describe("probation decisions", () => {
  it("confirms with nothing else filled in", () => {
    expect(errors({})).toEqual([]);
    expect(errors({ outcome: "" })).toEqual(["outcome"]);
  });

  it("needs a later date, inside the contract, and a reason to extend", () => {
    expect(errors({ outcome: "EXTEND" })).toEqual(["newProbationEndDate", "reason"]);
    expect(errors({ outcome: "EXTEND", newProbationEndDate: "2026-12-15", reason: "x" })).toEqual(["newProbationEndDate"]);
    expect(errors({ outcome: "EXTEND", newProbationEndDate: "2027-06-15", reason: "x" })).toEqual(["newProbationEndDate"]);
    expect(errors({ outcome: "EXTEND", newProbationEndDate: "2027-03-15", reason: "x" })).toEqual([]);
  });

  it("needs a last working day inside the contract and a reason to end", () => {
    expect(errors({ outcome: "END" })).toEqual(["lastWorkingDay", "reason"]);
    expect(errors({ outcome: "END", lastWorkingDay: "2026-06-14", reason: "x" })).toEqual(["lastWorkingDay"]);
    expect(errors({ outcome: "END", lastWorkingDay: "2027-06-15", reason: "x" })).toEqual(["lastWorkingDay"]);
    expect(errors({ outcome: "END", lastWorkingDay: "2026-12-31", reason: "x" })).toEqual([]);
  });

  it("keeps the authority optional but complete", () => {
    expect(errors({ authorityNumber: "12/2026" })).toEqual(["authorityType"]);
    expect(errors({ authorityType: "BOARD" })).toEqual(["authorityNumber"]);
    expect(errors({ authorityType: "NOTE", authorityNumber: "12/2026", authorityDate: "2026-12-13" })).toEqual(["authorityDate"]);
    expect(errors({ authorityType: "NOTE", authorityNumber: "12/2026", authorityDate: "2026-12-10" })).toEqual([]);
    expect(formatAuthority({ authorityType: "BOARD", authorityNumber: "B-7" })).toBe("Board decision B-7");
    expect(formatAuthority({ authorityType: "OTHER", authorityNumber: "X" })).toBe("X");
    expect(formatAuthority({ authorityType: "NOTE", authorityNumber: null })).toBeNull();
  });

  it("offers only extensions that fit the contract", () => {
    expect(extensionPresets("2026-12-15", "2027-03-15").map((row) => row.months)).toEqual([1, 3]);
    expect(extensionPresets("2026-12-15", null).map((row) => row.months)).toEqual([1, 3, 6]);
  });

  it("closes only after the last working day", () => {
    expect(isEndDue(TODAY, TODAY)).toBe(false);
    expect(isEndDue("2026-12-11", TODAY)).toBe(true);
  });

  it("reads as confirmed once confirmed, whatever the date", () => {
    const today = new Date("2026-12-12T12:00:00Z");
    expect(resolveProbationStatus("2026-12-15", today, true)).toMatchObject({ phase: "confirmed", label: "Probation confirmed" });
    expect(resolveProbationStatus("2026-12-15", today).phase).toBe("upcoming");
    expect(resolveProbationStatus(null, today, true).phase).toBe("none");
  });
});
