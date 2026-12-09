import { describe, expect, it } from "vitest";

import { buildMonthlyPeriodBounds } from "@/src/modules/payroll/lib/pay-period";
import {
  formatSuspensionRange,
  isSuspensionCurrentOrUpcoming,
  isSuspensionExclusionReason,
  parseSuspensionInput,
  suspensionAppliesToPeriod,
  suspensionExclusionReason,
  suspensionsByEmployeeForPeriod,
} from "@/src/modules/payroll/lib/payroll-suspension";

function period(key: string) {
  const bounds = buildMonthlyPeriodBounds(key);
  if (!bounds) throw new Error(`bad period ${key}`);
  return { periodStart: bounds.periodStart, periodEnd: bounds.periodEnd };
}

function parsed(from: string, to = "", reason = "Unpaid leave") {
  const result = parseSuspensionInput({ fromMonth: from, toMonth: to, reason });
  if (!result.ok) throw new Error(result.message);
  return { ...result, endedAt: null };
}

describe("parseSuspensionInput", () => {
  it("covers whole months from the first to the last day", () => {
    const result = parsed("2027-01", "2027-03");
    expect(result.startsOn.toISOString().slice(0, 10)).toBe("2027-01-01");
    expect(result.endsOn?.toISOString().slice(0, 10)).toBe("2027-03-31");
  });

  it("allows an open-ended suspension", () => {
    expect(parsed("2027-02").endsOn).toBeNull();
  });

  it("rejects a last month before the first", () => {
    const result = parseSuspensionInput({
      fromMonth: "2027-03",
      toMonth: "2027-01",
      reason: "x",
    });
    expect(result).toMatchObject({ ok: false, field: "toMonth" });
  });

  it("requires a reason and valid months", () => {
    expect(
      parseSuspensionInput({ fromMonth: "2027-01", toMonth: "", reason: "  " }),
    ).toMatchObject({ ok: false, field: "reason" });
    expect(
      parseSuspensionInput({ fromMonth: "2027-13", toMonth: "", reason: "x" }),
    ).toMatchObject({ ok: false, field: "fromMonth" });
    expect(
      parseSuspensionInput({ fromMonth: "2027-01", toMonth: "nope", reason: "x" }),
    ).toMatchObject({ ok: false, field: "toMonth" });
  });
});

describe("suspensionAppliesToPeriod", () => {
  const janToMar = parsed("2027-01", "2027-03");

  it("applies to every month in the range, inclusive", () => {
    expect(suspensionAppliesToPeriod(janToMar, period("2027-01"))).toBe(true);
    expect(suspensionAppliesToPeriod(janToMar, period("2027-02"))).toBe(true);
    expect(suspensionAppliesToPeriod(janToMar, period("2027-03"))).toBe(true);
  });

  it("does not apply to the months either side", () => {
    expect(suspensionAppliesToPeriod(janToMar, period("2026-12"))).toBe(false);
    expect(suspensionAppliesToPeriod(janToMar, period("2027-04"))).toBe(false);
  });

  it("open-ended applies to every later month", () => {
    const open = parsed("2027-01");
    expect(suspensionAppliesToPeriod(open, period("2026-12"))).toBe(false);
    expect(suspensionAppliesToPeriod(open, period("2029-06"))).toBe(true);
  });

  it("an ended suspension never applies", () => {
    expect(
      suspensionAppliesToPeriod(
        { ...janToMar, endedAt: new Date() },
        period("2027-02"),
      ),
    ).toBe(false);
  });
});

describe("suspensionsByEmployeeForPeriod", () => {
  it("maps only employees suspended in that month", () => {
    const rows = [
      { employeeId: "a", ...parsed("2027-01", "2027-01", "Leave A") },
      { employeeId: "b", ...parsed("2027-02", "2027-02", "Leave B") },
      { employeeId: "c", ...parsed("2026-06"), endedAt: new Date() },
    ];
    const map = suspensionsByEmployeeForPeriod(rows, period("2027-01"));
    expect([...map.keys()]).toEqual(["a"]);
    expect(map.get("a")?.reason).toBe("Leave A");
  });
});

describe("exclusion reason", () => {
  it("is recognisable so resume undoes only its own exclusions", () => {
    const reason = suspensionExclusionReason(" Unpaid leave ");
    expect(reason).toBe("Payroll suspended: Unpaid leave");
    expect(isSuspensionExclusionReason(reason)).toBe(true);
    expect(isSuspensionExclusionReason("Left the company")).toBe(false);
    expect(isSuspensionExclusionReason(null)).toBe(false);
  });
});

describe("formatSuspensionRange / isSuspensionCurrentOrUpcoming", () => {
  it("labels single, ranged and open-ended suspensions", () => {
    expect(formatSuspensionRange(parsed("2027-01", "2027-01"))).toMatch(/Jan 2027$/);
    expect(formatSuspensionRange(parsed("2027-01", "2027-03"))).toMatch(/Jan 2027 – Mar 2027/);
    expect(formatSuspensionRange(parsed("2027-01"))).toMatch(/until resumed/);
  });

  it("is open until its last month has passed", () => {
    const jan = parsed("2027-01", "2027-01");
    expect(isSuspensionCurrentOrUpcoming(jan, new Date(Date.UTC(2027, 0, 20)))).toBe(true);
    expect(isSuspensionCurrentOrUpcoming(jan, new Date(Date.UTC(2027, 1, 1)))).toBe(false);
    expect(isSuspensionCurrentOrUpcoming({ ...jan, endedAt: new Date() })).toBe(false);
  });
});
