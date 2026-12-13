/**
 * The organisation's own image behind the greeting on Home (Settings →
 * Branding & sign-in page). It began as the sign-in background, which is why
 * the setting and its URL (/login-backdrop) carry that name; the sign-in page
 * no longer shows an image. Stored in one domain setting: the image as base64
 * (PNG, JPEG or WebP, recognised by their first bytes, never SVG) plus how to
 * show it. Client-safe and pure.
 */

import { detectLogoType, type OrgLogoMime } from "@/src/modules/appearance/lib/org-logo";

export const LOGIN_BACKDROP_SETTING_CODE = "ui.login_backdrop";
export const LOGIN_BACKDROP_MAX_BYTES = 2 * 1024 * 1024;

export const BACKDROP_OVERLAYS = ["none", "light", "strong"] as const;
export type BackdropOverlay = (typeof BACKDROP_OVERLAYS)[number];
export const BACKDROP_TONES = ["brand", "dark"] as const;
export type BackdropTone = (typeof BACKDROP_TONES)[number];
export const BACKDROP_FOCUS = ["left", "center", "right"] as const;
export type BackdropFocus = (typeof BACKDROP_FOCUS)[number];

export type LoginBackdropStyle = {
  /** Overlay and tone were for the sign-in page: kept as saved, no longer used. */
  overlay: BackdropOverlay;
  tone: BackdropTone;
  focus: BackdropFocus;
};

/** Where the image shows. */
export type LoginBackdropPlaces = {
  /** No longer used: kept so a choice saved earlier is not lost. */
  showOnSignIn: boolean;
  /** The uploaded image behind the greeting on Home; off leaves the plain organisation colour. */
  showOnHome: boolean;
};

export type LoginBackdropSetting = LoginBackdropStyle & LoginBackdropPlaces & {
  /** Increases on every change, for cache-busting the image URL. */
  version: number;
  image: { mime: OrgLogoMime; data: string } | null;
};

export const DEFAULT_BACKDROP_STYLE: LoginBackdropStyle = { overlay: "light", tone: "brand", focus: "center" };

/** Settings saved before the switches existed: sign-in keeps its backdrop, Home has none. */
export const DEFAULT_BACKDROP_PLACES: LoginBackdropPlaces = { showOnSignIn: true, showOnHome: false };

export const detectBackdropType = detectLogoType;

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function parseLoginBackdropSetting(value: unknown): LoginBackdropSetting {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const image = row.image && typeof row.image === "object" ? (row.image as Record<string, unknown>) : null;
  const mime = image?.mime;
  return {
    version: typeof row.version === "number" ? row.version : 0,
    overlay: pick(row.overlay, BACKDROP_OVERLAYS, DEFAULT_BACKDROP_STYLE.overlay),
    tone: pick(row.tone, BACKDROP_TONES, DEFAULT_BACKDROP_STYLE.tone),
    focus: pick(row.focus, BACKDROP_FOCUS, DEFAULT_BACKDROP_STYLE.focus),
    showOnSignIn: typeof row.showOnSignIn === "boolean" ? row.showOnSignIn : DEFAULT_BACKDROP_PLACES.showOnSignIn,
    showOnHome: typeof row.showOnHome === "boolean" ? row.showOnHome : DEFAULT_BACKDROP_PLACES.showOnHome,
    image:
      (mime === "image/png" || mime === "image/jpeg" || mime === "image/webp") &&
      typeof image?.data === "string" &&
      image.data.length > 0
        ? { mime, data: image.data }
        : null,
  };
}

/** CSS background-position for the focus point. */
export function backdropPosition(focus: BackdropFocus): string {
  return focus === "left" ? "left center" : focus === "right" ? "right center" : "center";
}

/** What the Home header image settings need (no image bytes). */
export type HomeHeaderImage = { imageVersion: number | null; focus: BackdropFocus; show: boolean };

export function homeHeaderImage(setting: LoginBackdropSetting): HomeHeaderImage {
  return { imageVersion: setting.image ? setting.version : null, focus: setting.focus, show: setting.showOnHome };
}
