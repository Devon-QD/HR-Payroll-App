import { describe, expect, it } from "vitest";

import {
  CALENDAR_ART_SLOTS,
  calendarArtSlotLabel,
  calendarArtUrl,
  holidayArtKey,
  isCalendarArtSlot,
  monthSlot,
  parseCalendarArtIndex,
} from "@/src/modules/appearance/lib/calendar-art";
import { ttPublicHolidays } from "@/src/modules/hr/lib/tt-public-holidays";

describe("holidayArtKey", () => {
  it("gives every Trinidad and Tobago public holiday its own picture", () => {
    for (const holiday of ttPublicHolidays(2027)) {
      expect(holidayArtKey(holiday.name), holiday.name).toBe(holiday.key);
    }
  });

  it("matches the usual other spellings HR types", () => {
    expect(holidayArtKey("Carnival Monday (office closed)")).toBe("carnival");
    expect(holidayArtKey("Diwali")).toBe("divali");
    expect(holidayArtKey("Eid ul Fitr")).toBe("eid");
    expect(holidayArtKey("Christmas Eve")).toBe("christmas");
    expect(holidayArtKey("New Year's Day")).toBe("new-year");
  });

  it("uses the general picture for any other day off", () => {
    expect(holidayArtKey("Staff retreat")).toBe("other");
  });
});

describe("parseCalendarArtIndex", () => {
  it("shows pictures by default, with nothing uploaded", () => {
    expect(parseCalendarArtIndex(undefined)).toEqual({ version: 0, show: true, uploads: {} });
  });

  it("keeps known slots and drops anything else", () => {
    const index = parseCalendarArtIndex({ version: 4, show: false, uploads: { "month-12": 3, nonsense: 2, quiet: "x" } });
    expect(index).toEqual({ version: 4, show: false, uploads: { "month-12": 3 } });
  });
});

describe("slots", () => {
  it("has 12 months, 16 holiday pictures and nobody away", () => {
    expect(CALENDAR_ART_SLOTS).toHaveLength(29);
    expect(new Set(CALENDAR_ART_SLOTS).size).toBe(29);
    expect(isCalendarArtSlot("holiday-divali")).toBe(true);
    expect(isCalendarArtSlot("holiday-nope")).toBe(false);
  });

  it("labels and finds months", () => {
    expect(monthSlot(12)).toBe("month-12");
    expect(calendarArtSlotLabel("month-02")).toBe("February");
    expect(calendarArtSlotLabel("holiday-eid")).toBe("Eid-ul-Fitr");
    expect(calendarArtSlotLabel("quiet")).toBe("Nobody away");
  });

  it("points at an upload only when there is one", () => {
    const index = parseCalendarArtIndex({ uploads: { "month-01": 7 } });
    expect(calendarArtUrl(index, "month-01")).toBe("/calendar-art?slot=month-01&v=7");
    expect(calendarArtUrl(index, "month-02")).toBeNull();
  });
});
