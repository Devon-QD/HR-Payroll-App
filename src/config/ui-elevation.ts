/**
 * Elevation conventions (Fluent refresh, Dec 2026).
 *
 * Soft grey shadows only — no coloured glow, no left accent bars.
 * Three steps: resting card (shadow-card), hover lift / menus (shadow-lift),
 * overlays (shadow-overlay). Cards 10px corners, menus and dialogs 13px.
 */
export const UI_ELEVATION = {
  /**
   * Content panel — white card on the canvas with a resting shadow and a
   * soft lift on hover. Use for cards, list frames, hub tiles.
   */
  surface:
    "rounded-xl border border-border bg-card shadow-card soft-hover hover:shadow-lift",

  /**
   * Floating UI (menus, popovers, pickers): Acrylic — a frosted, slightly
   * translucent surface (`nx-acrylic`, globals.css) with the menu shadow.
   * Acrylic is reserved for these and for overlays; page content stays solid.
   */
  raised: "nx-acrylic rounded-2xl shadow-lift ring-1 ring-[var(--acrylic-border)]",

  /**
   * Modal / dialog / sheet elevation above the page.
   */
  overlay: "rounded-[var(--radius-overlay)] shadow-overlay ring-1 ring-foreground/5",

  /**
   * Auth sign-in panel — floating card clearly lifted from the page canvas.
   */
  authCard:
    "rounded-2xl border border-border/80 bg-card text-card-foreground shadow-lift ring-1 ring-black/5",
} as const;

/** Class string type for elevation tokens. */
export type UiElevationToken = (typeof UI_ELEVATION)[keyof typeof UI_ELEVATION];
