/**
 * Workforce Hub elevation conventions.
 *
 * Soft grey shadows only — no colored glow, no left accent bars.
 * Cards use border + soft hover float; overlays use deeper float.
 */
export const UI_ELEVATION = {
  /**
   * Content panel — square border + soft grey hover shadow.
   * Use for cards, list frames, hub tiles.
   */
  surface:
    "rounded-none border border-border bg-card shadow-[var(--elevation-float)] soft-hover hover:shadow-[var(--elevation-float-hover)]",

  /**
   * Soft raised chrome for floating UI: sticky shells, dropdowns, popovers.
   */
  raised: "rounded-none shadow-[var(--elevation-float)] ring-1 ring-border/50",

  /**
   * Modal / dialog / sheet elevation above the page.
   */
  overlay: "rounded-none shadow-[var(--elevation-btn-float)] ring-1 ring-foreground/10",

  /**
   * Auth sign-in panel — floating card clearly lifted from the page canvas.
   */
  authCard:
    "rounded-none border border-border/80 bg-card text-card-foreground shadow-[var(--elevation-btn-float)] ring-1 ring-black/5 dark:border-border dark:bg-card dark:ring-white/10",
} as const;

/** Class string type for elevation tokens. */
export type UiElevationToken = (typeof UI_ELEVATION)[keyof typeof UI_ELEVATION];
