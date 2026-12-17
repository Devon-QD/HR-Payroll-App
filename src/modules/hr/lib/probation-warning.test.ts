import { describe, expect, it } from "vitest";

import { settingOwner } from "@/src/modules/admin/lib/setting-owners";
import {
  DEFAULT_PROBATION_WARNING_DAYS,
  describeProbationWindow,
  isProbationEndingSoon,
  MAX_PROBATION_WARNING_DAYS,
  parseProbationWarningDays,
  PROBATION_WARNING_SETTING_CODE,
  readProbationWarningDays,
} from "@/src/modules/hr/lib/probation-warning";

describe("probation warning window", () => {
  it("defaults to 30 days, today's behaviour", () => {
    expect(DEFAULT_PROBATION_WARNING_DAYS).toBe(30);
    expect(parseProbationWarningDays(undefined)).toBe(30);
    expect(parseProbationWarningDays(null)).toBe(30);
    expect(parseProbationWarningDays({})).toBe(30);
    expect(parseProbationWarningDays([45])).toBe(30);
  });

  it("reads a stored value and ignores one out of range", () => {
    expect(parseProbationWarningDays({ days: 45 })).toBe(45);
    expect(parseProbationWarningDays({ days: 1 })).toBe(1);
    expect(parseProbationWarningDays({ days: MAX_PROBATION_WARNING_DAYS })).toBe(MAX_PROBATION_WARNING_DAYS);
    expect(parseProbationWarningDays({ days: 0 })).toBe(30);
    expect(parseProbationWarningDays({ days: MAX_PROBATION_WARNING_DAYS + 1 })).toBe(30);
    expect(parseProbationWarningDays({ days: 14.5 })).toBe(30);
    expect(parseProbationWarningDays({ days: "45" })).toBe(30);
  });

  it("checks the form value", () => {
    expect(readProbationWarningDays(" 21 ")).toEqual({ ok: true, days: 21 });
    for (const bad of ["", "0", "-3", "2.5", "abc", String(MAX_PROBATION_WARNING_DAYS + 1)]) {
      expect(readProbationWarningDays(bad).ok, bad).toBe(false);
    }
  });

  it("counts overdue and the last day of the window as ending soon", () => {
    expect(isProbationEndingSoon(-5, 30)).toBe(true);
    expect(isProbationEndingSoon(30, 30)).toBe(true);
    expect(isProbationEndingSoon(31, 30)).toBe(false);
    expect(isProbationEndingSoon(31, 45)).toBe(true);
  });

  it("describes the window", () => {
    expect(describeProbationWindow(1)).toBe("1 day");
    expect(describeProbationWindow(30)).toBe("30 days");
  });

  it("is a camelCase code edited on the Employment setup page", () => {
    // Dotted lower-case codes are taken for permission codes by the grants test.
    expect(PROBATION_WARNING_SETTING_CODE).toMatch(/^[a-z]+\.[a-z]+[A-Z][A-Za-z]*$/);
    expect(settingOwner(PROBATION_WARNING_SETTING_CODE)?.href).toBe("/settings/employment");
  });
});
