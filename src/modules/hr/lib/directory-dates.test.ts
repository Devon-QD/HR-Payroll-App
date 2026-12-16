import { describe, expect, it } from "vitest";

import { contractEnd, daysFrom, inDays, isNewHire } from "./directory-dates";

describe("directory dates", () => {
  it("counts whole days across month ends", () => {
    expect(daysFrom("2026-12-16", "2027-01-15")).toBe(30);
    expect(daysFrom("2026-12-16", "2026-12-16T23:00:00.000Z")).toBe(0);
    expect(daysFrom("2026-12-16", "2026-12-01")).toBe(-15);
  });

  it("marks hires from the last 30 days as new, not future starts", () => {
    expect(isNewHire("2026-12-16", "2026-12-16")).toBe(true);
    expect(isNewHire("2026-11-17", "2026-12-16")).toBe(true);
    expect(isNewHire("2026-11-16", "2026-12-16")).toBe(false);
    expect(isNewHire("2027-01-04", "2026-12-16")).toBe(false);
  });

  it("sorts a contract end into none, ended, soon or later", () => {
    expect(contractEnd(null, "2026-12-16")).toEqual({ kind: "none" });
    expect(contractEnd("2026-12-01T00:00:00.000Z", "2026-12-16")).toEqual({ kind: "ended", date: "2026-12-01" });
    expect(contractEnd("2027-03-16", "2026-12-16")).toEqual({ kind: "soon", date: "2027-03-16", days: 90 });
    expect(contractEnd("2027-03-17", "2026-12-16")).toEqual({ kind: "later", date: "2027-03-17", days: 91 });
  });

  it("words the distance", () => {
    expect(inDays(0)).toBe("today");
    expect(inDays(1)).toBe("tomorrow");
    expect(inDays(45)).toBe("in 45 days");
  });
});
