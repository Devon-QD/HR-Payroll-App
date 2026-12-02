import { describe, expect, it } from "vitest";

import { isEmptyDetail, spanBarModel } from "./detail";

describe("spanBarModel", () => {
  const today = new Date(Date.UTC(2026, 11, 2)); // 2 Dec 2026

  it("places probation and today on a fixed term", () => {
    const model = spanBarModel({
      start: "2026-07-01",
      end: "2029-06-30",
      probationEnd: "2027-01-01",
      today,
    });
    expect(model).not.toBeNull();
    expect(model!.probationPercent).toBeGreaterThan(16);
    expect(model!.probationPercent).toBeLessThan(17);
    // 154 of 1095 days.
    expect(model!.todayPercent).toBeCloseTo(14.06, 1);
  });

  it("draws nothing for open-ended terms", () => {
    expect(spanBarModel({ start: "2026-07-01", end: null, today })).toBeNull();
  });

  it("hides today outside the term", () => {
    expect(
      spanBarModel({ start: "2027-01-01", end: "2027-12-31", today })!.todayPercent,
    ).toBeNull();
  });

  it("ignores probation before the start", () => {
    expect(
      spanBarModel({ start: "2026-07-01", end: "2027-06-30", probationEnd: "2026-01-01", today })!
        .probationPercent,
    ).toBe(0);
  });
});

describe("isEmptyDetail", () => {
  it("treats blank strings and nullish values as empty", () => {
    expect(isEmptyDetail(null)).toBe(true);
    expect(isEmptyDetail(undefined)).toBe(true);
    expect(isEmptyDetail("  ")).toBe(true);
    expect(isEmptyDetail(false)).toBe(true);
    expect(isEmptyDetail("x")).toBe(false);
    expect(isEmptyDetail(0)).toBe(false);
  });
});
