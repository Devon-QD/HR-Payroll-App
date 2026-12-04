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
   * Inverted Edge violet, the default application accent: the single opaque
   * colour of the original logo file. Keep `--brand-violet` and the "edge"
   * palette (globals.css, palettes.ts) in step; brand.test.ts checks.
   */
  violet: "#4808f8",
  /**
   * The original Inverted Edge company logo (symbol only), the owner's own
   * 2048×2048 transparent PNG, byte for byte. Never redrawn or recoloured.
   */
  markSrc: "/brand/edgeconnect/inverted-edge-mark.png",
  markIsPlaceholder: false,
} as const;

/**
 * "Staging" (or another non-production label) from the server's runtime
 * APP_ENVIRONMENT, so a test copy is always marked on screen. Unset or
 * "production" → null (no badge). Server only: read per request, never
 * baked into the client bundle.
 */
export function environmentLabel(value: string | undefined = process.env.APP_ENVIRONMENT): string | null {
  const v = value?.trim().toLowerCase();
  if (!v || v === "production" || v === "prod") return null;
  return v.charAt(0).toUpperCase() + v.slice(1);
}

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
