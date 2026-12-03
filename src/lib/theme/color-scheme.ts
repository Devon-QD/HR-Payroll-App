/**
 * Per-user colour scheme: light, dark, or follow the operating system.
 *
 * Stored only in a cookie on this browser (no database row), read by the
 * root layout so the first paint already has the right theme. "system" is
 * resolved before paint by a tiny inline script (COLOR_SCHEME_SCRIPT) that
 * also follows OS changes live. Dark mode itself is all tokens: the script
 * and the picker only toggle `class="dark"` on <html>.
 */
export const COLOR_SCHEMES = ["light", "dark", "system"] as const;
export type ColorScheme = (typeof COLOR_SCHEMES)[number];

export const COLOR_SCHEME_COOKIE = "nx-color-scheme";
export const DEFAULT_COLOR_SCHEME: ColorScheme = "light";

/** One year. */
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export const COLOR_SCHEME_LABELS: Record<ColorScheme, string> = {
  light: "Light",
  dark: "Dark",
  system: "Match system",
};

export function parseColorScheme(value: unknown): ColorScheme {
  return typeof value === "string" && (COLOR_SCHEMES as readonly string[]).includes(value)
    ? (value as ColorScheme)
    : DEFAULT_COLOR_SCHEME;
}

/** The `Set-Cookie`-style string the picker writes through document.cookie. */
export function colorSchemeCookie(scheme: ColorScheme): string {
  return `${COLOR_SCHEME_COOKIE}=${scheme}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax`;
}

/**
 * Runs in <head> before first paint. With "system" it adds or removes
 * `dark` from the OS setting and keeps following it; with "light"/"dark"
 * the server already rendered the right class and it does nothing.
 */
export const COLOR_SCHEME_SCRIPT = `(function(){try{var d=document.documentElement,m=window.matchMedia("(prefers-color-scheme: dark)");function a(){if(d.getAttribute("data-color-scheme")==="system"){d.classList.toggle("dark",m.matches)}}a();m.addEventListener("change",a)}catch(e){}})();`;

/** Applies a choice in the browser right away (picker), then saves it. */
export function applyColorScheme(scheme: ColorScheme): void {
  const root = document.documentElement;
  root.setAttribute("data-color-scheme", scheme);
  const dark =
    scheme === "dark" ||
    (scheme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.classList.toggle("dark", dark);
  document.cookie = colorSchemeCookie(scheme);
}
