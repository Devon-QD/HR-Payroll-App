import { describe, expect, it } from "vitest";

import { cleanMonths, filesInOrder, listNames, parseCelebrations, readThanks, workAnniversary } from "@/src/lib/celebrations";

it("the organisation switch is on until it is turned off", () => {
  expect(parseCelebrations(null)).toBe(true);
  expect(parseCelebrations({ enabled: true })).toBe(true);
  expect(parseCelebrations({ enabled: false })).toBe(false);
});

describe("work anniversary", () => {
  it("shows on the day and six days after, never in the first year", () => {
    expect(workAnniversary("2023-03-10", "2027-03-09")).toBeNull();
    expect(workAnniversary("2023-03-10", "2027-03-10")).toEqual({ years: 4, date: "2027-03-10" });
    expect(workAnniversary("2023-03-10", "2027-03-16")?.years).toBe(4);
    expect(workAnniversary("2023-03-10", "2027-03-17")).toBeNull();
    expect(workAnniversary("2027-03-10", "2027-03-10")).toBeNull();
  });
  it("copes with new year and 29 February", () => {
    expect(workAnniversary("2020-12-30", "2027-01-02")).toEqual({ years: 6, date: "2026-12-30" });
    expect(workAnniversary("2024-02-29", "2027-02-28")).toEqual({ years: 3, date: "2027-02-28" });
  });
});

describe("clean months", () => {
  const month = (periodKey: string, finished = true, runKind = "REGULAR") => ({ key: `${periodKey}:TTD`, finished, runs: [{ runKind, period: { periodKey } }] });
  it("counts back from the newest finished month until a correction or a gap", () => {
    expect(cleanMonths([month("2027-03", false), month("2027-02"), month("2027-01"), month("2026-12"), month("2026-11", true, "CORRECTION"), month("2026-10")])).toBe(3);
    expect(cleanMonths([month("2027-02", true, "CORRECTION"), month("2027-01")])).toBe(0);
    expect(cleanMonths([month("2027-02"), month("2026-12")])).toBe(1);
    expect(cleanMonths([])).toBe(0);
  });
});

it("gives no file figure for a handful of people", () => {
  expect(filesInOrder(3, 4)).toBeNull();
  expect(filesInOrder(18, 20)).toBe("18 of 20 employee files are complete");
  expect(filesInOrder(5, 5)).toBe("All 5 employee files are complete");
});

it("reads a thank-you", () => {
  expect(readThanks("  ").ok).toBe(false);
  expect(readThanks("x".repeat(301)).ok).toBe(false);
  expect(readThanks(" Thanks for covering. ")).toEqual({ ok: true, message: "Thanks for covering." });
  expect(listNames(["Payroll", "ICT", "HR"])).toBe("Payroll, ICT and HR");
});
