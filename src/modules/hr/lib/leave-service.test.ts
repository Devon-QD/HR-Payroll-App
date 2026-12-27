import { describe, expect, it } from "vitest";

import { breakDaysBetween, continuesFrom, serviceStartOn, type ServiceFacts } from "./leave-service";
import { parseLeaveYearSettings } from "./leave-year";

const facts = (extra: Partial<ServiceFacts> = {}): ServiceFacts => ({
  serviceFrom: "UNBROKEN",
  serviceBreakDays: 0,
  hireDate: "2020-01-01",
  recognisedFrom: null,
  periods: [
    { start: "2020-01-01", end: "2022-12-31", changeType: "INITIAL" },
    { start: "2023-01-20", end: "2025-12-31", changeType: "RENEWAL" },
    { start: "2026-01-01", end: "2028-12-31", changeType: "RENEWAL" },
  ],
  ...extra,
});

describe("where service starts", () => {
  it("counts from the hire date unless HR chooses otherwise", () => {
    const settings = parseLeaveYearSettings({ basis: "CONTRACT_YEAR", partMonths: "BY_DAYS" });
    expect(settings).toMatchObject({ basis: "CONTRACT_YEAR", partMonths: "BY_DAYS", serviceFrom: "HIRE_DATE", serviceBreakDays: 0 });
    expect(serviceStartOn(facts({ serviceFrom: "HIRE_DATE" }), "2026-06-01")).toBe("2020-01-01");
  });

  it("goes back through contracts until a break that is too long", () => {
    expect(serviceStartOn(facts(), "2026-06-01")).toBe("2023-01-20");
    expect(serviceStartOn(facts({ serviceBreakDays: 18 }), "2026-06-01")).toBe("2023-01-20");
    expect(serviceStartOn(facts({ serviceBreakDays: 19 }), "2026-06-01")).toBe("2020-01-01");
  });

  it("looks only at contracts that had started by that day", () => {
    expect(serviceStartOn(facts(), "2021-06-01")).toBe("2020-01-01");
  });

  it("follows overlapping contracts and one inside another", () => {
    const periods = [
      { start: "2020-01-01", end: "2024-12-31" },
      { start: "2021-01-01", end: "2021-06-30" },
      { start: "2025-01-01", end: null },
    ];
    expect(serviceStartOn(facts({ periods }), "2026-01-01")).toBe("2020-01-01");
  });

  it("starts again with each contract, but not with an amendment or extension", () => {
    expect(serviceStartOn(facts({ serviceFrom: "CONTRACT" }), "2026-06-01")).toBe("2026-01-01");
    const periods = [
      { start: "2024-01-01", end: "2025-06-30", changeType: "RENEWAL" },
      { start: "2025-07-01", end: "2025-12-31", changeType: "AMENDMENT" },
      { start: "2026-01-01", end: null, changeType: "EXTENSION" },
    ];
    expect(serviceStartOn(facts({ serviceFrom: "CONTRACT", periods }), "2026-06-01")).toBe("2024-01-01");
  });

  it("does not guess service from a hire date long before the first contract on file", () => {
    const periods = [{ start: "2024-01-01", end: null }];
    expect(serviceStartOn(facts({ periods }), "2026-06-01")).toBe("2024-01-01");
    expect(serviceStartOn(facts({ periods, hireDate: "2023-12-20", serviceBreakDays: 30 }), "2026-06-01")).toBe("2023-12-20");
  });

  it("uses what HR recorded for the person before any rule", () => {
    for (const serviceFrom of ["HIRE_DATE", "UNBROKEN", "CONTRACT"] as const) {
      expect(serviceStartOn(facts({ serviceFrom, recognisedFrom: "2015-03-01" }), "2026-06-01")).toBe("2015-03-01");
    }
  });
});

describe("a renewal or a new period of employment", () => {
  it("counts the days with no contract between them", () => {
    expect(breakDaysBetween("2025-12-31", "2026-01-01")).toBe(0);
    expect(breakDaysBetween("2025-12-31", "2026-01-31")).toBe(30);
    expect(continuesFrom("2025-12-31", "2026-01-31", 30)).toBe(true);
    expect(continuesFrom("2025-12-31", "2026-02-01", 30)).toBe(false);
  });

  it("refuses a break setting that isn't whole days in range", () => {
    for (const serviceBreakDays of [-1, 1.5, 9999, "30"]) expect(parseLeaveYearSettings({ serviceBreakDays }).serviceBreakDays).toBe(0);
  });
});
