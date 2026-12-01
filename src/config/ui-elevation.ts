/**
 * Elevation conventions (mock-up, Dec 2026).
 *
 * Soft grey shadows only — no coloured glow, no left accent bars.
 * Three steps: resting card (shadow-card), hover lift (shadow-lift),
 * overlays (shadow-overlay). Cards 14px corners, dialogs 18px.
 */
export const UI_ELEVATION = {
  /**
   * Content panel — white card on the canvas with a resting shadow and a
   * soft lift on hover. Use for cards, list frames, hub tiles.
   */
  surface:
    "rounded-xl border border-border bg-card shadow-card soft-hover hover:shadow-lift",

  /**
   * Soft raised chrome for floating UI: sticky shells, dropdowns, popovers.
   */
  raised: "rounded-xl shadow-lift ring-1 ring-border",

  /**
   * Modal / dialog / sheet elevation above the page.
   */
  overlay: "rounded-2xl shadow-overlay ring-1 ring-foreground/5",

  /**
   * Auth sign-in panel — floating card clearly lifted from the page canvas.
   */
  authCard:
    "rounded-2xl border border-border/80 bg-card text-card-foreground shadow-lift ring-1 ring-black/5",
} as const;

/** Class string type for elevation tokens. */
export type UiElevationToken = (typeof UI_ELEVATION)[keyof typeof UI_ELEVATION];
