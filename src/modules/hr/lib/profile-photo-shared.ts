/** Client-safe profile photo constants (no Node imports). */

/** Upload limit after the browser crops to a square (originals may be larger). */
export const PROFILE_PHOTO_MAX_BYTES = 2 * 1024 * 1024;

/** Largest original the cropper will open. */
export const PROFILE_PHOTO_SOURCE_MAX_BYTES = 15 * 1024 * 1024;

export const PROFILE_PHOTO_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

/** Output size of the square crop, in pixels. */
export const PROFILE_PHOTO_SIZE = 512;

/** Domain setting: may employees change their own photo? Default off. */
export const PROFILE_PHOTO_SELF_SERVICE_SETTING =
  "people.self_service_profile_photo";

/**
 * Image URL for an employee photo. `version` (the StoredFile id) changes on
 * every replace, so the browser can cache each version.
 */
export function profilePhotoUrl(employeeId: string, version: string): string {
  return `/people/employees/${encodeURIComponent(employeeId)}/photo?v=${encodeURIComponent(version)}`;
}
