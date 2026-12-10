/** Client-safe profile photo constants (no Node imports). */

/**
 * Default largest image a person may choose (the original never leaves the
 * browser; it is cropped there). The server also refuses posts above the
 * configured limit (`PROFILE_PHOTO_MAX_UPLOAD_MB`, see profile-photo.ts).
 */
export const PROFILE_PHOTO_DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export const PROFILE_PHOTO_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

/** Largest edge of the saved (cropped) photo, in pixels. Never upscaled. */
export const PROFILE_PHOTO_SIZE = 1024;

/** Below this edge the cropper warns that the photo may look soft. */
export const PROFILE_PHOTO_RECOMMENDED_MIN = 400;

/** Smallest edge the server accepts at all. */
export const PROFILE_PHOTO_HARD_MIN = 96;

/**
 * Sizes the photo route serves (longest edge). Pick the smallest one at
 * least twice the displayed size for sharp avatars on high-DPI screens.
 *  - 1024: enlarged viewer · 512: profile header · 256: cards
 *  - 128: directory thumbnails · 64: small avatars
 */
export const PROFILE_PHOTO_VARIANTS = [64, 128, 256, 512, 1024] as const;
export type ProfilePhotoVariant = (typeof PROFILE_PHOTO_VARIANTS)[number];

export function isProfilePhotoVariant(value: number): value is ProfilePhotoVariant {
  return (PROFILE_PHOTO_VARIANTS as readonly number[]).includes(value);
}

/** Optional background colours offered by the cropper ("original" = untouched). */
export const PROFILE_PHOTO_BACKGROUNDS = [
  { id: "original", label: "Original", color: null },
  { id: "light-grey", label: "Light grey", color: "#F2F4F7" },
  { id: "white", label: "White", color: "#FFFFFF" },
  { id: "blue-grey", label: "Blue-grey", color: "#E4EAF0" },
] as const;

/** Domain setting: may employees change their own photo? Default off. */
export const PROFILE_PHOTO_SELF_SERVICE_SETTING =
  "people.self_service_profile_photo";

/**
 * Image URL for an employee photo. `version` (the StoredFile id) changes on
 * every replace, so the browser can cache each version. `size` picks a
 * resized copy; without it the route serves the largest (1024) copy.
 */
export function profilePhotoUrl(
  employeeId: string,
  version: string,
  size?: ProfilePhotoVariant,
): string {
  const base = `/people/employees/${encodeURIComponent(employeeId)}/photo?v=${encodeURIComponent(version)}`;
  return size ? `${base}&s=${size}` : base;
}

/**
 * Same photo at another size. Accepts any URL made by profilePhotoUrl (the
 * pages pass the URL down) and leaves other URLs unchanged.
 */
export function profilePhotoSizedSrc(
  src: string,
  size: ProfilePhotoVariant,
): string {
  if (!/^\/people\/employees\/[^/?#]+\/photo\?/.test(src)) return src;
  const [path, query = ""] = src.split("?");
  const params = new URLSearchParams(query);
  params.set("s", String(size));
  return `${path}?${params.toString()}`;
}

export function formatPhotoBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return Number.isInteger(mb) ? `${mb} MB` : `${mb.toFixed(1)} MB`;
}
