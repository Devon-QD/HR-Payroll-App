import { describe, expect, it } from "vitest";

import { forecastLeave, nextWorkday, type LeaveForecastData } from "@/src/modules/hr/lib/leave-forecast";

const balance = (over: Record<string, unknown> = {}) => ({
  id: "bal-vac",
  leaveTypeId: "type-vac",
  leaveTypeCategory: "VACATION",
  cycleStart: "2026-01-12T00:00:00.000Z",
  availableBalance: "10",
  requiresBalance: true,
  allowsNegativeBalance: false,
  ...over,
});

const data = (over: Partial<Record<keyof LeaveForecastData, unknown>> = {}) =>
  ({
    balances: [balance()],
    holidayDates: ["2026-12-25", "2026-12-26"],
    leaveYearWindows: [],
    leaveYears: [],
    vacationBalance: null,
    ...over,
  }) as unknown as LeaveForecastData;

describe("forecastLeave", () => {
  it("charges working days only, leaving weekends and holidays out", () => {
    // Mon 21 Dec to Sun 27 Dec 2026: Fri 25 and Sat 26 are holidays, Sat/Sun weekend.
    const f = forecastLeave(data(), "bal-vac", "2026-12-21", "2026-12-27");
    expect(f.workingDays).toBe(4);
    expect(f.chargeableDays.filter((d) => d.isPublicHoliday).map((d) => d.date)).toEqual(["2026-12-25", "2026-12-26"]);
    expect(f.balanceForecast).toEqual({ available: 10, after: 6, shortfall: false });
  });

  it("flags a shortfall unless the type allows a negative balance", () => {
    const short = forecastLeave(data({ balances: [balance({ availableBalance: "2" })] }), "bal-vac", "2026-12-21", "2026-12-24");
    expect(short.balanceForecast).toEqual({ available: 2, after: -2, shortfall: true });
    const allowed = forecastLeave(
      data({ balances: [balance({ availableBalance: "2", allowsNegativeBalance: true })] }),
      "bal-vac",
      "2026-12-21",
      "2026-12-24",
    );
    expect(allowed.balanceForecast?.shortfall).toBe(false);
  });

  it("forecasts no balance for leave that has none", () => {
    const f = forecastLeave(data({ balances: [balance({ requiresBalance: false, availableBalance: "0" })] }), "bal-vac", "2026-12-21", "2026-12-22");
    expect(f.workingDays).toBe(2);
    expect(f.balanceForecast).toBeNull();
  });

  it("uses a later year's own allowance when the dates fall in it", () => {
    const f = forecastLeave(
      data({
        leaveYearWindows: [
          { leaveTypeId: "type-vac", start: "2027-01-12", end: "2028-01-11", available: "15", allowance: "15", carriedIn: "0", label: "Year 2" },
        ],
      }),
      "bal-vac",
      "2027-02-01",
      "2027-02-05",
    );
    expect(f.requestYearIsLater).toBe(true);
    expect(f.availableForDates).toBe("15");
    expect(f.balanceForecast).toEqual({ available: 15, after: 10, shortfall: false });
  });

  it("gives nothing to forecast without dates or a type", () => {
    expect(forecastLeave(data(), "bal-vac", "", "").balanceForecast).toBeNull();
    expect(forecastLeave(data(), "missing", "2026-12-21", "2026-12-24").balanceForecast).toBeNull();
    expect(forecastLeave(data(), "bal-vac", "2026-12-24", "2026-12-21").workingDays).toBe(0);
  });
});

describe("nextWorkday", () => {
  it("is the next day in the week", () => expect(nextWorkday("2027-01-12", [])).toBe("2027-01-13"));
  it("passes over the weekend and public holidays", () => {
    expect(nextWorkday("2027-01-15", [])).toBe("2027-01-18");
    expect(nextWorkday("2026-12-24", ["2026-12-25", "2026-12-26"])).toBe("2026-12-28");
  });
  it("has no answer without a date", () => expect(nextWorkday("", [])).toBeNull());
});
