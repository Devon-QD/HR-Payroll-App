import { describe, expect, it } from "vitest";

import {
  figureChange,
  formatFigure,
  insightHeadlines,
  keyFigures,
  parseInsightPeriod,
  periodLabel,
  periodWindow,
  yearEarlier,
  type InsightFacts,
} from "@/src/modules/reports/lib/insights-story";

const months = ["2026-10", "2026-11", "2026-12"];

function facts(overrides: Partial<InsightFacts["people"]> = {}, gross: number[] | null = null): InsightFacts {
  return {
    months,
    people: {
      headcountNow: 40,
      headcountByMonth: [38, 39, 40],
      startersByMonth: [1, 1, 1],
      leaversByMonth: [0, 1, 0],
      turnoverPercent: 2.6,
      leaversInPeriod: 1,
      firstYearLeavers: 0,
      averageServiceYears: 4.2,
      ...overrides,
    },
    leave: { daysByMonth: [10, 30, 20] },
    payroll: gross ? { grossByMonth: gross, totalGross: gross.reduce((a, b) => a + b, 0) } : null,
    expenses: null,
  };
}

describe("insight periods", () => {
  it("reads the period choice, defaulting to the last 12 months", () => {
    expect(parseInsightPeriod("ytd")).toBe("ytd");
    expect(parseInsightPeriod("last-year")).toBe("last-year");
    expect(parseInsightPeriod("anything")).toBe("12m");
    expect(parseInsightPeriod(undefined)).toBe("12m");
  });

  it("works out where each period ends and how long it is", () => {
    expect(periodWindow("12m", "2026-12-18")).toMatchObject({ months: 12 });
    expect(periodWindow("12m", "2026-12-18").end.toISOString().slice(0, 10)).toBe("2026-12-18");
    expect(periodWindow("ytd", "2026-03-05").months).toBe(3);
    const lastYear = periodWindow("last-year", "2026-03-05");
    expect(lastYear.end.toISOString().slice(0, 10)).toBe("2025-12-31");
    expect(lastYear.months).toBe(12);
  });

  it("steps back a year, keeping 29 February inside February", () => {
    expect(yearEarlier(new Date("2028-02-29T12:00:00Z")).toISOString().slice(0, 10)).toBe("2027-02-28");
    expect(yearEarlier(new Date("2026-12-18T12:00:00Z")).toISOString().slice(0, 10)).toBe("2025-12-18");
  });

  it("names the months covered", () => {
    expect(periodLabel(["2026-01", "2026-02", "2026-03"])).toBe("Jan 2026 to Mar 2026");
    expect(periodLabel(["2026-01"])).toBe("Jan 2026");
  });
});

describe("key figures", () => {
  it("compares each figure with a year earlier, and leaves pay out when hidden", () => {
    const figures = keyFigures(facts(), facts({ headcountNow: 36, turnoverPercent: 5.1 }));
    const ids = figures.map((figure) => figure.id);
    expect(ids).toEqual(["headcount", "starters", "leavers", "turnover", "first-year", "service", "leave-per-person"]);
    const headcount = figures[0]!;
    expect(figureChange(headcount)).toMatchObject({ direction: "up", text: "+4", tone: "neutral" });
    const turnover = figures.find((figure) => figure.id === "turnover")!;
    expect(figureChange(turnover)).toMatchObject({ direction: "down", text: "−2.5 pts", tone: "good" });
    expect(keyFigures(facts({}, [100, 100, 0]), null).map((figure) => figure.id)).toContain("monthly-gross");
  });

  it("works out leave per person and the average month's pay", () => {
    const figures = keyFigures(facts({}, [1000, 3000, 0]), null);
    expect(figures.find((figure) => figure.id === "leave-per-person")!.value).toBe(1.5);
    expect(figures.find((figure) => figure.id === "monthly-gross")!.value).toBe(2000);
    expect(figures.find((figure) => figure.id === "first-year")!.value).toBe(0);
  });

  it("shows no change when there is no year-earlier figure", () => {
    const [headcount] = keyFigures(facts(), null);
    expect(figureChange(headcount!)).toBeNull();
    expect(formatFigure(null, "count")).toBe("—");
  });

  it("writes money changes as a percent and other figures by amount", () => {
    const [, , , , , , , gross] = keyFigures(facts({}, [1100, 0, 0]), facts({}, [1000, 0, 0]));
    expect(figureChange(gross!)).toMatchObject({ direction: "up", text: "+10%" });
    expect(formatFigure(1_250_000, "money")).toBe("$1.3M");
    expect(formatFigure(4.25, "years")).toBe("4.3 years");
    expect(formatFigure(8, "percent")).toBe("8.0%");
  });
});

describe("what stands out", () => {
  it("says at most three things, headcount first", () => {
    const lines = insightHeadlines(facts({}, [1100, 0, 0]), facts({ headcountNow: 36, turnoverPercent: 5.1 }, [1000, 0, 0]));
    expect(lines).toHaveLength(3);
    expect(lines[0]!.text).toBe("Headcount is 40, up 4 on a year earlier, with 3 starters and 1 leaver.");
    expect(lines[1]).toEqual({ text: "Turnover was 2.6%, down from 5.1%.", tone: "good" });
    expect(lines[2]!.text).toBe("Payroll cost $1,100, 10% more than a year earlier.");
  });

  it("flags when most leavers left in their first year", () => {
    const lines = insightHeadlines(facts({ leaversInPeriod: 4, firstYearLeavers: 3, turnoverPercent: 10 }), null);
    expect(lines[1]).toEqual({ text: "Turnover was 10.0%. 75% of leavers left within their first year.", tone: "bad" });
  });

  it("names the busiest leave month when pay is hidden, and says when nobody left", () => {
    const lines = insightHeadlines(facts({ leaversInPeriod: 0, leaversByMonth: [0, 0, 0] }), null);
    expect(lines[1]).toEqual({ text: "Nobody left in this period.", tone: "good" });
    expect(lines[2]!.text).toBe("Leave peaked in November 2026 at 30.0 days.");
  });
});

describe("payroll with nothing a year earlier", () => {
  it("does not call the whole amount an increase", () => {
    const lines = insightHeadlines(facts({}, [1000, 0, 0]), facts({}, [0, 0, 0]));
    expect(lines[2]!.text).toBe("Payroll cost $1,000 in gross pay; there was no posted pay a year earlier.");
  });
});
