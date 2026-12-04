import { hexToRgb, rgbToHex } from "@/src/lib/color/hsv";

/** Mix `hex` toward `target` by `amount` (0–1). Pure. */
export function mixHexToward(hex: string, target: string, amount: number): string {
  const a = hexToRgb(hex);
  const b = hexToRgb(target);
  if (!a || !b) return hex;
  return rgbToHex(a.r + (b.r - a.r) * amount, a.g + (b.g - a.g) * amount, a.b + (b.b - a.b) * amount);
}
