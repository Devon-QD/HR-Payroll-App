/**
 * Per-user layout density: comfortable (default) or compact.
 *
 * Stored only in a cookie on this browser, like the colour scheme, and read
 * by the root layout so the first paint has it. Compact scales the root font
 * size (globals.css: html[data-density="compact"]), so every rem-based size —
 * text, padding, row heights — tightens together. Printed documents ignore it.
 */
export const DENSITIES = ["comfortable", "compact"] as const;
export type Density = (typeof DENSITIES)[number];

export const DENSITY_COOKIE = "nx-density";
export const DEFAULT_DENSITY: Density = "comfortable";

export const DENSITY_LABELS: Record<Density, string> = {
  comfortable: "Comfortable",
  compact: "Compact",
};

export function parseDensity(value: unknown): Density {
  return value === "compact" ? "compact" : DEFAULT_DENSITY;
}

export function densityCookie(density: Density): string {
  return `${DENSITY_COOKIE}=${density}; Path=/; Max-Age=${60 * 60 * 24 * 365}; SameSite=Lax`;
}

export function applyDensity(density: Density): void {
  document.documentElement.setAttribute("data-density", density);
  document.cookie = densityCookie(density);
}
