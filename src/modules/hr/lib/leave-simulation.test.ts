import { describe, expect, it } from "vitest";

import { readSimulation } from "./leave-simulation";

const read = (values: Record<string, string>) => readSimulation((key) => ({ subject: "PERSON", employeeId: "e", leaveTypeId: "t", startDate: "2027-03-01", endDate: "2027-03-05", ...values })[key] ?? "");

describe("reading a trial", () => {
  it("reads a person and a made-up one", () => {
    expect(read({})).toMatchObject({ subject: { kind: "PERSON", employeeId: "e" }, earlier: null, event: null, profileVersionId: null, hasDocument: false });
    expect(read({ subject: "MADE_UP", contractStart: "2026-01-01", monthlySalary: "5000", employmentType: "CONTRACT" })).toMatchObject({ subject: { kind: "MADE_UP", serviceFrom: "2026-01-01", contractEnd: null, monthlySalary: 5000 } });
  });

  it("says what is wrong", () => {
    const wrong: Record<string, string>[] = [
      { leaveTypeId: "" },
      { employeeId: "" },
      { endDate: "2027-02-28" },
      { startDate: "2027-02-30" },
      { endDate: "2030-01-01" },
      { earlierStart: "2027-02-01" },
      { earlierStart: "2027-02-01", earlierEnd: "2027-03-02" },
      { subject: "MADE_UP" },
      { subject: "MADE_UP", contractStart: "2026-01-01", contractEnd: "2025-01-01" },
      { subject: "MADE_UP", contractStart: "2026-01-01", serviceFrom: "2026-02-01" },
      { subject: "MADE_UP", contractStart: "2026-01-01", monthlySalary: "-1" },
      { subject: "MADE_UP", contractStart: "0001-01-01" },
    ];
    for (const values of wrong) expect(typeof read(values), JSON.stringify(values)).toBe("string");
  });
});
