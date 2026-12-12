/**
 * Sign-in page backdrop (Settings → Appearance). With no image the sign-in
 * page shows the built-in illustration in the organisation's colours; an
 * organisation may upload its own photo instead. Stored in one domain
 * setting: the image as base64 (PNG, JPEG or WebP, recognised by their
 * first bytes, never SVG) plus how to show it. Served at /login-backdrop.
 * Client-safe and pure.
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
  overlay: BackdropOverlay;
  tone: BackdropTone;
  focus: BackdropFocus;
};

/** Where the backdrop shows. Each is its own switch in Settings. */
export type LoginBackdropPlaces = {
  /** Image or illustration on the sign-in pages; off leaves the plain organisation colour. */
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

/** Overlay opacity so type that sits on the photo stays readable. */
export function backdropOverlayOpacity(overlay: BackdropOverlay): number {
  return overlay === "none" ? 0 : overlay === "light" ? 0.35 : 0.6;
}

/**
 * Full-background layout puts the heading on the card, so a strong wash
 * only flattens the photo. Cap that layout at the light overlay. Split
 * still uses the saved strength, because its greeting sits on the image.
 */
export function overlayOnFullBleed(overlay: BackdropOverlay): BackdropOverlay {
  return overlay === "strong" ? "light" : overlay;
}

/** What the sign-in page and its settings need (no image bytes). */
export type LoginBackdrop = LoginBackdropStyle & LoginBackdropPlaces & { imageVersion: number | null };
