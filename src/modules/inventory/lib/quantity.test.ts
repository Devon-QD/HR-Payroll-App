import { describe, expect, it } from "vitest";

import { fromMilli, toBaseUnits, toMilli } from "./quantity";

describe("toMilli / fromMilli", () => {
  it("reads whole numbers, decimals and Decimal-like values exactly", () => {
    expect(toMilli("12")).toBe(12000);
    expect(toMilli("0.5")).toBe(500);
    expect(toMilli("1,250.125")).toBe(1250125);
    expect(toMilli({ toString: () => "3.100" })).toBe(3100);
    expect(toMilli(7)).toBe(7000);
    expect(toMilli("2.5000")).toBe(2500);
  });
  it("refuses text, blanks and anything finer than a thousandth", () => {
    expect(toMilli("abc")).toBeNull();
    expect(toMilli("")).toBeNull();
    expect(toMilli("1.0005")).toBeNull();
    expect(toMilli(null)).toBeNull();
  });
  it("prints without trailing zeros", () => {
    expect(fromMilli(12000)).toBe("12");
    expect(fromMilli(500)).toBe("0.5");
    expect(fromMilli(1250125)).toBe("1250.125");
    expect(fromMilli(-2500)).toBe("-2.5");
  });
});

describe("toBaseUnits", () => {
  it("multiplies a pack size out to base units", () => {
    expect(toBaseUnits(2000, 12000, { baseAllowsFraction: false })).toEqual({ ok: true, base: 24000 });
    expect(toBaseUnits(1000, 5000, { baseAllowsFraction: false })).toEqual({ ok: true, base: 5000 });
  });
  it("allows half units only where the base unit does", () => {
    expect(toBaseUnits(500, 1000, { baseAllowsFraction: true })).toEqual({ ok: true, base: 500 });
    expect(toBaseUnits(500, 1000, { baseAllowsFraction: false })).toMatchObject({ ok: false });
  });
  it("refuses zero and negative quantities", () => {
    expect(toBaseUnits(0, 1000, { baseAllowsFraction: false })).toMatchObject({ ok: false });
    expect(toBaseUnits(-1000, 1000, { baseAllowsFraction: false })).toMatchObject({ ok: false });
  });
});
