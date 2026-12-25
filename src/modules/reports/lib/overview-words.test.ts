import { describe, expect, it } from "vitest";

import { besideMoney, besideMonth, joinedAndLeft, openAtMonthEnd, shortMoney, usuallyWithin } from "./overview-words";

const day = (value: string) => new Date(`${value}T12:00:00Z`);

describe("overview words", () => {
  it("says who joined and left", () => {
    expect(joinedAndLeft(1, 0, "2026-12")).toBe("1 joined in December, nobody left.");
    expect(joinedAndLeft(0, 2, "2026-12")).toBe("Nobody joined in December, 2 left.");
  });
  it("compares with the month before", () => {
    expect([besideMonth(9, 12, "2026-11"), besideMonth(4.5, 4, "2026-11"), besideMonth(2, 2, "2026-11")]).toEqual(["3 fewer than November", "0.5 more than November", "Same as November"]);
    expect(besideMoney(178_200, 175_100, "November")).toBe("1.8% more than November, TTD.");
    expect(besideMoney(90, 100, "November")).toBe("10% less than November, TTD.");
    expect(besideMoney(100, 0, "November")).toBeNull();
  });
  it("shortens money", () => {
    expect([shortMoney(178_190), shortMoney(1_240_000), shortMoney(950)]).toEqual(["178.2K", "1.24M", "950"]);
  });
  it("counts what was open when the month ended", () => {
    const rows = [
      { from: day("2026-11-10"), to: null },
      { from: day("2026-11-10"), to: day("2026-11-20") },
      { from: day("2026-11-20"), to: day("2026-12-02") },
      { from: day("2026-12-01"), to: null },
    ];
    expect(openAtMonthEnd(rows, "2026-11")).toBe(2);
  });
  it("gives the usual time taken", () => {
    expect(usuallyWithin([])).toBeNull();
    expect(usuallyWithin([{ from: day("2026-12-01"), to: day("2026-12-01") }])).toBe("Usually within 1 day");
    expect(usuallyWithin([{ from: day("2026-12-01"), to: day("2026-12-03") }, { from: day("2026-12-01"), to: day("2026-12-20") }])).toBe("Usually within 2 days");
  });
});
