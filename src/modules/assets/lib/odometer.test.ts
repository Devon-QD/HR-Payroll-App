import { describe, expect, it } from "vitest";

import { isDriven, kmText, parseKm, readingProblem, scheduleText, serviceDue } from "./odometer";

const today = "2026-12-29";

describe("odometer", () => {
  it("reads what people type", () => {
    expect(parseKm("48,200 km")).toBe(48200);
    expect(parseKm(" 48 200 ")).toBe(48200);
    expect(parseKm(0)).toBe(0);
    for (const bad of ["", "12.5", "-3", "about 100", "9999999", null]) expect(parseKm(bad)).toBeNull();
    expect(kmText(48200)).toBe("48,200 km");
  });

  it("is due by distance or by date, whichever comes first", () => {
    const later = "2027-06-01";
    expect(serviceDue(later, today, 50_000, 48_000)).toMatchObject({ state: "later", label: "Due in 2,000 km" });
    expect(serviceDue(later, today, 50_000, 49_500)).toMatchObject({ state: "soon", label: "Due in 500 km" });
    expect(serviceDue(later, today, 50_000, 50_000)).toMatchObject({ state: "soon", label: "Due now" });
    expect(serviceDue(later, today, 50_000, 50_120)).toMatchObject({ state: "overdue", label: "120 km overdue" });
    // The date has come first.
    expect(serviceDue("2026-12-28", today, 50_000, 20_000)).toMatchObject({ state: "overdue", label: "1 day overdue" });
    expect(serviceDue("2027-01-05", today, 50_000, 20_000)).toMatchObject({ state: "soon", label: "Due in 7 days" });
    // Without a reading, or without a distance, only the date counts.
    expect(serviceDue(later, today, 50_000, null).label).toMatch(/days$/);
    expect(serviceDue(later, today, null, 48_000).label).toMatch(/days$/);
  });

  it("only goes up", () => {
    const others = [{ id: "a", km: 40_000, on: "2026-11-01" }, { id: "b", km: 45_000, on: "2026-12-01" }];
    expect(readingProblem(46_000, today, others)).toBeNull();
    expect(readingProblem(45_000, today, others)).toBeNull();
    expect(readingProblem(44_000, today, others)).toContain("45,000 km");
    // Written up late: it fits between the two.
    expect(readingProblem(42_000, "2026-11-15", others)).toBeNull();
    expect(readingProblem(46_000, "2026-11-15", others)).toContain("on a later day");
  });

  it("says how often in one line", () => {
    expect(scheduleText(6, 5000)).toBe("Every 5,000 km or 6 months");
    expect(scheduleText(12, 10000)).toBe("Every 10,000 km or year");
    expect(scheduleText(6, null)).toBe("Every 6 months");
  });

  it("knows a vehicle by its category or its details", () => {
    expect(isDriven(["VEHICLES", "OTHER"], [])).toBe(true);
    expect(isDriven(["MOWERS"], ["odometer_km"])).toBe(true);
    expect(isDriven(["COMPUTER_EQUIPMENT"], ["ram_gb"])).toBe(false);
  });
});
