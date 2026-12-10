import { describe, expect, it } from "vitest";

import { easterSunday, holidaysInYear, parseHolidayLine, presetMatch, ttPublicHolidays } from "./tt-public-holidays";

describe("easterSunday", () => {
  it("matches known Easter dates", () => {
    expect(easterSunday(2024)).toBe("2024-03-31");
    expect(easterSunday(2025)).toBe("2025-04-20");
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
  });
});

describe("ttPublicHolidays", () => {
  it("works out Easter-based holidays for 2027", () => {
    const byKey = Object.fromEntries(ttPublicHolidays(2027).map((h) => [h.key, h]));
    expect(byKey["good-friday"].date).toBe("2027-03-26");
    expect(byKey["easter-monday"].date).toBe("2027-03-29");
    expect(byKey["corpus-christi"].date).toBe("2027-05-27");
  });

  it("moves a Sunday holiday to the next free weekday", () => {
    const byKey = Object.fromEntries(ttPublicHolidays(2027).map((h) => [h.key, h]));
    // 1 Aug 2027 is a Sunday.
    expect(byKey.emancipation.date).toBe("2027-08-02");
    expect(byKey.emancipation.note).toMatch(/Sun/);
    // 30 May 2027 is a Sunday.
    expect(byKey["indian-arrival"].date).toBe("2027-05-31");
  });

  it("skips past Boxing Day when Christmas is a Sunday", () => {
    const byKey = Object.fromEntries(ttPublicHolidays(2022).map((h) => [h.key, h]));
    expect(byKey.christmas.date).toBe("2022-12-27");
    expect(byKey.boxing.date).toBe("2022-12-26");
  });

  it("leaves moon-dated holidays for HR to fill in, after the dated ones", () => {
    const list = ttPublicHolidays(2027);
    const moon = list.filter((h) => h.needsDate).map((h) => h.key);
    expect(moon).toEqual(["eid", "divali"]);
    expect(list.slice(-2).every((h) => h.needsDate && h.date === "")).toBe(true);
    expect(list).toHaveLength(14);
  });
});

describe("holidaysInYear and presetMatch", () => {
  const records = [
    { id: "a", holidayDate: "2026-12-25", name: "Christmas", isRecurring: true },
    { id: "b", holidayDate: "2027-01-01", name: "New Year's Day", isRecurring: false },
    { id: "c", holidayDate: "2026-01-01", name: "Old", isRecurring: false },
  ];

  it("brings recurring holidays into the year and keeps dated ones in theirs", () => {
    expect(holidaysInYear(records, 2027).map((h) => [h.id, h.date])).toEqual([
      ["b", "2027-01-01"],
      ["a", "2027-12-25"],
    ]);
  });

  it("matches by name (any apostrophe) or by date", () => {
    const existing = holidaysInYear(records, 2027);
    const preset = Object.fromEntries(ttPublicHolidays(2027).map((h) => [h.key, h]));
    expect(presetMatch(preset["new-year"], existing)?.id).toBe("b");
    expect(presetMatch(preset.christmas, existing)?.id).toBe("a");
    expect(presetMatch(preset.labour, existing)).toBeNull();
    expect(presetMatch(preset.divali, existing)).toBeNull();
  });
});

describe("parseHolidayLine", () => {
  it("reads ISO and day-first dates", () => {
    expect(parseHolidayLine("2027-02-08 Carnival Monday")).toEqual({ date: "2027-02-08", name: "Carnival Monday" });
    expect(parseHolidayLine("8/2/2027, Carnival Monday")).toEqual({ date: "2027-02-08", name: "Carnival Monday" });
    expect(parseHolidayLine("   ")).toBeNull();
  });

  it("flags bad lines", () => {
    expect(parseHolidayLine("Carnival Monday")).toHaveProperty("error");
    expect(parseHolidayLine("2027-02-30 Nope")).toHaveProperty("error");
  });
});
