import { describe, expect, it } from "vitest";

import {
  financialYearLabel,
  localDateIn,
  nextPeriodStart,
  parsePattern,
  periodKeyFor,
  previewScheme,
  renderReference,
  scopeKeyFor,
  validateScheme,
  type SchemeConfig,
} from "./numbering-format";

const base: SchemeConfig = {
  pattern: "{PREFIX}/{YYYY}/{SEQ}",
  prefix: "EC",
  orgCode: null,
  suffix: null,
  padding: 3,
  resetPolicy: "CALENDAR_YEAR",
  fyStartMonth: 10,
  fyStartDay: 1,
  fyFormat: "YYYY/YYYY",
  scope: "ORGANISATION",
  startValue: 1,
};
const d = (year: number, month: number, day: number) => ({ year, month, day });

describe("parsePattern", () => {
  it("splits tokens and literal text", () => {
    const parsed = parsePattern("{ORG}-{PREFIX}-{YYYY}-{SEQ}");
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect([...parsed.tokens]).toEqual(["ORG", "PREFIX", "YYYY", "SEQ"]);
  });
  it("accepts lower-case token names", () => {
    expect(parsePattern("{prefix}/{seq}").ok).toBe(true);
  });
  it.each([
    ["{NOPE}/{SEQ}", "not a recognised"],
    ["{SEQ}/{SEQ}", "more than once"],
    ["{PREFIX/{SEQ}", "not a recognised"],
    ["{PREFIX}/{SEQ", "without a closing"],
    ["PREFIX}/{SEQ}", "without a matching"],
    ["{PREFIX};{SEQ}", "Fixed text"],
    ["{PREFIX}/${SEQ}", "Fixed text"],
    ["", "Enter a numbering pattern"],
  ])("rejects %s", (pattern, message) => {
    const parsed = parsePattern(pattern);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain(message);
  });
});

describe("renderReference: illustrative formats", () => {
  it.each([
    [{ pattern: "{PREFIX}/{YYYY}/{SEQ}", prefix: "EC" }, 1, "EC/2026/001"],
    [{ pattern: "{PREFIX}/{DEPT}/{YYYY}/{SEQ}", prefix: "EC" }, 1, "EC/HR/2026/001"],
    [{ pattern: "{ORG}/{PREFIX}/{YYYY}/{SEQ}", prefix: "BN", orgCode: "TURHC" }, 25, "TURHC/BN/2026/025"],
    [{ pattern: "{DEPT}/{PREFIX}/{YYYY}/{SEQ}", prefix: "BN", padding: 4 }, 42, "HR/BN/2026/0042"],
    [{ pattern: "{PREFIX}/{SEQ}", prefix: "BN", padding: 6, resetPolicy: "CONTINUOUS" as const }, 148, "BN/000148"],
    [{ pattern: "{PREFIX}-{YY}-{SEQ}", prefix: "EC" }, 1, "EC-26-001"],
    [{ pattern: "{DEPT}/{PREFIX}/{FY}/{SEQ}", prefix: "BN", resetPolicy: "FINANCIAL_YEAR" as const }, 1, "HR/BN/2026/2027/001"],
    [{ pattern: "ADMIN/MEMO/{YYYY}/{SEQ}", prefix: null }, 1, "ADMIN/MEMO/2026/001"],
  ])("%o + %d → %s", (overrides, value, expected) => {
    expect(
      renderReference({ ...base, ...overrides }, value, {
        date: d(2026, 11, 15),
        departmentCode: "HR",
      }),
    ).toBe(expected);
  });

  it("pads to the minimum but never truncates", () => {
    const config = { ...base, padding: 3 };
    expect(renderReference(config, 7, { date: d(2026, 1, 1) })).toBe("EC/2026/007");
    expect(renderReference(config, 1234, { date: d(2026, 1, 1) })).toBe("EC/2026/1234");
    expect(renderReference({ ...config, padding: 1 }, 7, { date: d(2026, 1, 1) })).toBe("EC/2026/7");
  });

  it("refuses a department token without a department code", () => {
    expect(() =>
      renderReference({ ...base, pattern: "{DEPT}/{SEQ}" }, 1, { date: d(2026, 1, 1) }),
    ).toThrow(/department/);
  });

  it("includes type and division codes", () => {
    expect(
      renderReference({ ...base, pattern: "{DIV}/{TYPE}/{MM}/{SEQ}" }, 3, {
        date: d(2026, 3, 9),
        typeCode: "SEC",
        divisionCode: "FIN",
      }),
    ).toBe("FIN/SEC/03/003");
  });
});

describe("financial years", () => {
  const fy = { fyStartMonth: 10, fyStartDay: 1 };
  it.each([
    ["YYYY/YYYY", "2026/2027"],
    ["YYYY-YYYY", "2026-2027"],
    ["FYYYYY", "FY2027"],
    ["YY/YY", "26/27"],
  ] as const)("%s → %s", (fyFormat, label) => {
    expect(financialYearLabel(2026, { ...fy, fyFormat })).toBe(label);
  });
  it("a January-start financial year is the calendar year", () => {
    expect(financialYearLabel(2026, { fyStartMonth: 1, fyStartDay: 1, fyFormat: "YYYY/YYYY" })).toBe("2026");
  });
  it("assigns dates either side of the boundary", () => {
    const config = { ...base, resetPolicy: "FINANCIAL_YEAR" as const };
    expect(periodKeyFor(d(2026, 9, 30), config)).toBe("FY2025-1001");
    expect(periodKeyFor(d(2026, 10, 1), config)).toBe("FY2026-1001");
  });
});

describe("periodKeyFor", () => {
  it("continuous numbering never changes period", () => {
    const config = { ...base, resetPolicy: "CONTINUOUS" as const };
    expect(periodKeyFor(d(2026, 12, 31), config)).toBe("ALL");
    expect(periodKeyFor(d(2027, 1, 1), config)).toBe("ALL");
  });
  it("calendar-year reset", () => {
    expect(periodKeyFor(d(2026, 12, 31), base)).toBe("Y2026");
    expect(periodKeyFor(d(2027, 1, 1), base)).toBe("Y2027");
  });
  it("monthly reset", () => {
    const config = { ...base, resetPolicy: "MONTHLY" as const };
    expect(periodKeyFor(d(2026, 1, 31), config)).toBe("M2026-01");
    expect(periodKeyFor(d(2026, 2, 1), config)).toBe("M2026-02");
  });
  it("moving the financial-year start opens a different counter", () => {
    const a = { ...base, resetPolicy: "FINANCIAL_YEAR" as const, fyStartMonth: 10 };
    const b = { ...a, fyStartMonth: 4 };
    expect(periodKeyFor(d(2026, 11, 1), a)).not.toBe(periodKeyFor(d(2026, 11, 1), b));
  });
});

describe("localDateIn (organisation time zone)", () => {
  it("uses Port of Spain (UTC−4), not UTC, at the year boundary", () => {
    // 2027-01-01 02:00 UTC is still 31 December 2026 in Trinidad and Tobago.
    expect(localDateIn(new Date("2027-01-01T02:00:00Z"), "America/Port_of_Spain")).toEqual(d(2026, 12, 31));
    expect(localDateIn(new Date("2027-01-01T04:00:00Z"), "America/Port_of_Spain")).toEqual(d(2027, 1, 1));
  });
});

describe("nextPeriodStart", () => {
  it.each([
    ["CALENDAR_YEAR", d(2026, 6, 1), d(2027, 1, 1)],
    ["MONTHLY", d(2026, 12, 5), d(2027, 1, 1)],
    ["MONTHLY", d(2026, 6, 5), d(2026, 7, 1)],
    ["FINANCIAL_YEAR", d(2026, 6, 5), d(2026, 10, 1)],
    ["FINANCIAL_YEAR", d(2026, 11, 5), d(2027, 10, 1)],
  ] as const)("%s from %o → %o", (resetPolicy, from, expected) => {
    expect(nextPeriodStart(from, { ...base, resetPolicy })).toEqual(expected);
  });
  it("continuous has no next period", () => {
    expect(nextPeriodStart(d(2026, 6, 1), { ...base, resetPolicy: "CONTINUOUS" })).toBeNull();
  });
});

describe("validateScheme", () => {
  it("accepts a sound yearly scheme", () => {
    expect(validateScheme(base).errors).toEqual([]);
  });
  it("flags a yearly reset with no year (BN/001 would repeat)", () => {
    const result = validateScheme({ ...base, pattern: "{PREFIX}/{SEQ}" });
    expect(result.errors.join(" ")).toMatch(/calendar year/);
  });
  it("flags a financial-year reset without {FY}", () => {
    expect(validateScheme({ ...base, resetPolicy: "FINANCIAL_YEAR" }).errors.join(" ")).toMatch(/\{FY\}/);
  });
  it("allows {YYYY} for a financial year that starts on 1 January", () => {
    expect(
      validateScheme({ ...base, resetPolicy: "FINANCIAL_YEAR", fyStartMonth: 1, fyStartDay: 1 }).errors,
    ).toEqual([]);
  });
  it("flags monthly reset without month", () => {
    expect(validateScheme({ ...base, resetPolicy: "MONTHLY" }).errors.join(" ")).toMatch(/\{MM\}/);
  });
  it("flags departmental counters without {DEPT}", () => {
    expect(validateScheme({ ...base, scope: "DEPARTMENT" }).errors.join(" ")).toMatch(/\{DEPT\}/);
    expect(validateScheme({ ...base, scope: "DEPARTMENT", pattern: "{DEPT}/{PREFIX}/{YYYY}/{SEQ}" }).errors).toEqual([]);
  });
  it("requires {SEQ} and the values its tokens use", () => {
    expect(validateScheme({ ...base, pattern: "{PREFIX}/{YYYY}" }).errors.join(" ")).toMatch(/\{SEQ\}/);
    expect(validateScheme({ ...base, prefix: "" }).errors.join(" ")).toMatch(/prefix/i);
    expect(validateScheme({ ...base, prefix: "E;C" }).errors.join(" ")).toMatch(/only letters/);
  });
  it("bounds padding and start", () => {
    expect(validateScheme({ ...base, padding: 0 }).errors.length).toBeGreaterThan(0);
    expect(validateScheme({ ...base, padding: 13 }).errors.length).toBeGreaterThan(0);
    expect(validateScheme({ ...base, startValue: 0 }).errors.length).toBeGreaterThan(0);
  });
  it("warns about an unused prefix", () => {
    expect(validateScheme({ ...base, pattern: "X/{YYYY}/{SEQ}" }).warnings.join(" ")).toMatch(/prefix/i);
  });
});

describe("previewScheme", () => {
  it("continues from an opening value (last issued EC/2026/048 → 049)", () => {
    const preview = previewScheme(base, BigInt(48), { date: d(2026, 6, 1) });
    expect(preview.next).toBe("EC/2026/049");
    expect(preview.following).toEqual(["EC/2026/050", "EC/2026/051"]);
    expect(preview.nextPeriodFirst).toBe("EC/2027/001");
  });
  it("uses the starting number when no counter exists", () => {
    expect(previewScheme({ ...base, startValue: 26 }, null, { date: d(2026, 6, 1) }).next).toBe("EC/2026/026");
  });
  it("reports render problems instead of throwing", () => {
    const preview = previewScheme({ ...base, pattern: "{DEPT}/{SEQ}" }, null, { date: d(2026, 6, 1) });
    expect(preview.next).toBeNull();
    expect(preview.error).toMatch(/department/);
  });
});

describe("scopeKeyFor", () => {
  it("separates departments and requires one", () => {
    expect(scopeKeyFor("ORGANISATION", "x")).toBe("ORG");
    expect(scopeKeyFor("DEPARTMENT", "dep1")).toBe("DEPT:dep1");
    expect(() => scopeKeyFor("DEPARTMENT", null)).toThrow(/department/);
  });
});

describe("R1 tokens and scopes", () => {
  const base = {
    pattern: "{LOC}/{BRANCH}/{YYYY}{MM}{DD}/{SEQ}",
    padding: 3,
    resetPolicy: "CALENDAR_YEAR" as const,
    fyStartMonth: 1,
    fyStartDay: 1,
    fyFormat: "YYYY/YYYY" as const,
    scope: "ORGANISATION" as const,
    startValue: 1,
  };
  it("renders location, branch and day", () => {
    expect(
      renderReference(base, 7, { date: { year: 2026, month: 3, day: 5 }, locationCode: "SCA", branchCode: "N" }),
    ).toBe("SCA/N/20260305/007");
  });
  it("requires the scope token for location and branch counters", () => {
    expect(validateScheme({ ...base, pattern: "{YYYY}/{SEQ}", scope: "LOCATION" }).errors.join()).toMatch(/\{LOC\}/);
    expect(validateScheme({ ...base, pattern: "{YYYY}/{SEQ}", scope: "BRANCH" }).errors.join()).toMatch(/\{BRANCH\}/);
    expect(validateScheme({ ...base, scope: "LOCATION" }).errors).toEqual([]);
  });
  it("keys location and branch counters", () => {
    expect(scopeKeyFor("LOCATION", { locationId: "l1" })).toBe("LOC:l1");
    expect(scopeKeyFor("BRANCH", { businessUnitId: "b1" })).toBe("BU:b1");
    expect(() => scopeKeyFor("LOCATION", { departmentId: "d" })).toThrow(/location/);
  });
});
