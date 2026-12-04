/**
 * EdgeConnect — the product brand (permanent, not customer-configurable).
 *
 * The customer organisation keeps its own name, logo and colour theme
 * (Settings → Appearance); this brand sits beside it in the sidebar, on the
 * sign-in page, in emails and on printed reports.
 */
export const productBrand = {
  /** Product name, always written exactly like this. */
  name: "EdgeConnect",
  tagline: "Intelligent Workforce Management",
  company: "Inverted Edge Solutions Limited",
  companyUrl: "https://inverted-edge.com/",
  /**
   * Inverted Edge violet, the default application accent.
   * PROVISIONAL: taken from the owner's mock-up; confirm against the
   * original logo file and keep `--brand-violet` / the "edge" palette in step.
   */
  violet: "#4f1bf0",
  /** The original Inverted Edge company logo (symbol only), served from /public. */
  markSrc: "/brand/edgeconnect/inverted-edge-mark.svg",
  /**
   * True while `markSrc` is the stand-in. Replace the file with the original
   * logo (never a redraw) and set this to false.
   */
  markIsPlaceholder: true,
} as const;

/** "© 2026 Inverted Edge Solutions Limited" — year from the clock, never hardcoded. */
export function productCopyright(now: Date = new Date()): string {
  return `© ${now.getFullYear()} ${productBrand.company}`;
}

/** "© 2026" — for lines that already name the company. */
export function productCopyrightYear(now: Date = new Date()): string {
  return `© ${now.getFullYear()}`;
}

/** "A product of Inverted Edge Solutions Limited" — the footer line. */
export const productAttribution = `A product of ${productBrand.company}`;
