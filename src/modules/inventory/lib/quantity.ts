/**
 * Quantities in exact thousandths ("milli"), matching the database's
 * Decimal(14,3). Integers add and compare exactly; floats would not.
 * Pure: no Prisma, no React.
 */

export type Milli = number;

const MAX_MILLI = 99_999_999_999_999; // Decimal(14,3)

/** "12", "0.5", 12, Prisma.Decimal → thousandths. Null when it is not a number with at most 3 decimals. */
export function toMilli(value: string | number | { toString(): string } | null | undefined): Milli | null {
  if (value === null || value === undefined) return null;
  const text = (typeof value === "number" ? String(value) : value.toString()).trim().replace(/,/g, "");
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  const fraction = match[3] ?? "";
  if (/[1-9]/.test(fraction.slice(3))) return null; // finer than a thousandth
  const milli = Number(match[2]) * 1000 + Number(fraction.slice(0, 3).padEnd(3, "0"));
  if (!Number.isSafeInteger(milli) || milli > MAX_MILLI) return null;
  return match[1] && milli !== 0 ? -milli : milli;
}

/** Thousandths → "12", "0.5", "1.125" (no trailing zeros), for the database and display. */
export function fromMilli(milli: Milli): string {
  const sign = milli < 0 ? "-" : "";
  const abs = Math.abs(milli);
  const whole = Math.floor(abs / 1000);
  const frac = String(abs % 1000).padStart(3, "0").replace(/0+$/, "");
  return `${sign}${whole}${frac ? `.${frac}` : ""}`;
}

export function isWhole(milli: Milli): boolean {
  return milli % 1000 === 0;
}

/**
 * A quantity typed in a pack size to base units: 2 boxes × 12 = 24 each.
 * Errors are plain words for the person entering it.
 */
export function toBaseUnits(
  entered: Milli,
  factor: Milli,
  { baseAllowsFraction }: { baseAllowsFraction: boolean },
): { ok: true; base: Milli } | { ok: false; message: string } {
  if (entered <= 0) return { ok: false, message: "Enter a quantity above zero." };
  if (factor <= 0) return { ok: false, message: "This pack size has no size set." };
  // entered and factor are both thousandths: (e/1000)·(f/1000)·1000 = e·f/1000.
  const product = entered * factor;
  if (!Number.isSafeInteger(product)) return { ok: false, message: "That quantity is too large." };
  if (product % 1000 !== 0) return { ok: false, message: "That works out to less than a thousandth of a unit." };
  const base = product / 1000;
  if (!baseAllowsFraction && !isWhole(base)) return { ok: false, message: "This item is counted in whole units." };
  if (base > MAX_MILLI) return { ok: false, message: "That quantity is too large." };
  return { ok: true, base };
}
