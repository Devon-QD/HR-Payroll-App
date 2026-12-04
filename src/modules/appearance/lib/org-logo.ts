/**
 * Organisation logo (Settings → Appearance). Stored in a domain setting as
 * base64 with its type and a version; served at /brand-logo. Only PNG, JPEG
 * and WebP, recognised by their first bytes (never SVG, which can carry
 * script), up to 200 KB. Client-safe and pure.
 */

export const ORG_LOGO_SETTING_CODE = "organization.logo";
export const ORG_LOGO_MAX_BYTES = 200 * 1024;

export type OrgLogoMime = "image/png" | "image/jpeg" | "image/webp";

/**
 * `tile`: show the logo on a white tile. Off by default, so a transparent
 * PNG sits cleanly on the sidebar; turn it on for logos with dark lettering
 * that would vanish on a dark sidebar.
 */
export type OrgLogoSetting = { mime: OrgLogoMime; data: string; version: number; tile: boolean };

export function detectLogoType(bytes: Uint8Array): OrgLogoMime | null {
  const at = (i: number) => bytes[i] ?? -1;
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return "image/png";
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg";
  if (
    at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 &&
    at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export function parseOrgLogoSetting(value: unknown): OrgLogoSetting | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<OrgLogoSetting>;
  if (
    (row.mime === "image/png" || row.mime === "image/jpeg" || row.mime === "image/webp") &&
    typeof row.data === "string" &&
    row.data.length > 0 &&
    typeof row.version === "number"
  ) {
    return { mime: row.mime, data: row.data, version: row.version, tile: row.tile === true };
  }
  return null;
}
