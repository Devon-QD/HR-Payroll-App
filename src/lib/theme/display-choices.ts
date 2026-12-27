import { COLOR_SCHEMES, type ColorScheme } from "@/src/lib/theme/color-scheme";
import { DENSITIES, type Density } from "@/src/lib/theme/density";
import { MOTION_PREFERENCES, type MotionPreference } from "@/src/lib/theme/motion";

/**
 * Theme, text size and animations as this person chose them. Saved with the
 * person, so a new phone or computer starts the way they like it. Anything
 * they have not chosen is left out, and the browser's cookie decides as before.
 */
export type DisplayChoices = { scheme?: ColorScheme; density?: Density; motion?: MotionPreference };

const oneOf = <T extends string>(options: readonly T[], value: unknown): T | undefined => options.find((option) => option === value);

export function parseDisplayChoices(value: unknown): DisplayChoices {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const row = value as Record<string, unknown>;
  const scheme = oneOf(COLOR_SCHEMES, row.scheme);
  const density = oneOf(DENSITIES, row.density);
  const motion = oneOf(MOTION_PREFERENCES, row.motion);
  return { ...(scheme ? { scheme } : {}), ...(density ? { density } : {}), ...(motion ? { motion } : {}) };
}
