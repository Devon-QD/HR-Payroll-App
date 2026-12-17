import { describe, expect, it } from "vitest";

import {
  calculateProbationEndFromDays,
  calculateProbationEndFromMonths,
  calculateProbationEndFromPreset,
  formatProbationCountdown,
  inferProbationPreset,
  resolveProbationStatus,
  validateProbationEndDate,
} from "@/src/modules/hr/lib/contract-probation";

describe("contract probation helpers", () => {
  it("calculates month and day ends from start", () => {
    expect(calculateProbationEndFromMonths("2026-01-01", 6)).toBe("2026-07-01");
    expect(calculateProbationEndFromMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(calculateProbationEndFromDays("2026-01-01", 90)).toBe("2026-04-01");
    expect(calculateProbationEndFromPreset("2026-01-01", "3M")).toBe(
      "2026-04-01",
    );
  });

  it("infers presets and falls back to custom", () => {
    expect(inferProbationPreset("2026-01-01", null)).toBe("none");
    expect(inferProbationPreset("2026-01-01", "2026-07-01")).toBe("6M");
    expect(inferProbationPreset("2026-01-01", "2026-09-15")).toBe("custom");
  });

  it("validates probation against contract dates", () => {
    const start = new Date("2026-01-01T00:00:00.000Z");
    const end = new Date("2026-12-31T00:00:00.000Z");
    expect(
      validateProbationEndDate({
        probationEndDate: null,
        startDate: start,
        endDate: end,
      }),
    ).toBeNull();
    expect(
      validateProbationEndDate({
        probationEndDate: new Date("2025-12-01T00:00:00.000Z"),
        startDate: start,
        endDate: end,
      }),
    ).toMatch(/before the contract start/);
    expect(
      validateProbationEndDate({
        probationEndDate: new Date("2027-01-01T00:00:00.000Z"),
        startDate: start,
        endDate: end,
      }),
    ).toMatch(/after the contract end/);
  });

  it("resolves probation phase and countdown labels", () => {
    const today = new Date("2026-06-01T12:00:00.000Z");
    expect(resolveProbationStatus(null, today).phase).toBe("none");
    expect(resolveProbationStatus("2026-07-01", today)).toMatchObject({
      phase: "upcoming",
      daysUntilEnd: 30,
      label: "Probation ends in 30 days",
    });
    expect(resolveProbationStatus("2026-09-01", today).phase).toBe("active");
    expect(resolveProbationStatus("2026-05-01", today)).toMatchObject({
      phase: "ended",
      label: "Probation ended",
    });
    expect(formatProbationCountdown(0)).toBe("Ends today");
    expect(formatProbationCountdown(-2)).toBe("Ended 2 days ago");
  });

  it("uses the given warning window for upcoming, 30 days by default", () => {
    const today = new Date("2026-12-01T00:00:00.000Z");
    expect(resolveProbationStatus("2026-12-31", today).phase).toBe("upcoming");
    expect(resolveProbationStatus("2027-01-01", today).phase).toBe("active");
    expect(resolveProbationStatus("2027-01-01", today, false, 45)).toMatchObject({ phase: "upcoming", label: "Probation ends in 31 days" });
    expect(resolveProbationStatus("2026-12-31", today, false, 14)).toMatchObject({ phase: "active", label: "In probation" });
    expect(resolveProbationStatus("2026-11-30", today, false, 14).phase).toBe("ended");
    expect(resolveProbationStatus("2026-12-10", today, true, 14).phase).toBe("confirmed");
  });
});
