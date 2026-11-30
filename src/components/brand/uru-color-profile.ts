import type { CSSProperties } from "react";

/**
 * Palette for the URU login illustration. Paint lives here so another
 * URU app can render the same backdrop with a different profile.
 */
export type UruColorProfile = {
  id: string;
  /** Deep teal panel. */
  field: string;
  /** Icon strokes on the field. */
  fieldInk: string;
  /** Fine dot grid on the field. */
  grid: string;
  /** Light side of the composition. */
  canvas: string;
};

/** Optional lock. Omit it to follow the app's `html.dark` class. */
export type UruColorMode = "light" | "dark";

/**
 * TURHC Connect. Field is a deep blue-teal in the same family as
 * `--primary` / `--sidebar` in app/globals.css; canvas is the pale
 * blue-gray side of the reference.
 */
export const uruConnectProfile: UruColorProfile = {
  id: "connect",
  field: "#14656f",
  fieldInk: "rgba(233, 245, 246, 0.94)",
  grid: "rgba(233, 245, 246, 0.32)",
  canvas: "#f4f6f8",
};

/** Same composition on the app's dark surfaces (`--background` #09090b). */
export const uruConnectDarkProfile: UruColorProfile = {
  id: "connect-dark",
  field: "#0e5560",
  fieldInk: "rgba(215, 238, 241, 0.92)",
  grid: "rgba(215, 238, 241, 0.24)",
  canvas: "#09090b",
};

/**
 * Width of the column that holds the sign-in card from the `md` breakpoint up.
 * The illustration uses the remaining width so the wave stays off the form.
 */
export const uruLoginFormColumn = "clamp(24rem, 42vw, 40rem)";

export function uruProfileStyle(
  profile: UruColorProfile,
  darkProfile: UruColorProfile,
): CSSProperties {
  return {
    "--uru-field-light": profile.field,
    "--uru-field-ink-light": profile.fieldInk,
    "--uru-grid-light": profile.grid,
    "--uru-canvas-light": profile.canvas,
    "--uru-field-dark": darkProfile.field,
    "--uru-field-ink-dark": darkProfile.fieldInk,
    "--uru-grid-dark": darkProfile.grid,
    "--uru-canvas-dark": darkProfile.canvas,
  } as CSSProperties;
}
