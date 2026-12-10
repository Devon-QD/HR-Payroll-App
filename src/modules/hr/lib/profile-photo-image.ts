import sharp from "sharp";

import { contentMatchesMimeType } from "@/src/lib/stored-file";

import {
  PROFILE_PHOTO_HARD_MIN,
  PROFILE_PHOTO_MIME_TYPES,
  PROFILE_PHOTO_SIZE,
  type ProfilePhotoVariant,
} from "./profile-photo-shared";

/**
 * Local, conventional image processing for employee photos (sharp/libvips,
 * already shipped with Next.js). Nothing here changes how a person looks:
 * decode, rotate upright, resize, re-encode. No AI, no external service.
 */

// Keep libvips light on a small self-hosted box: one worker thread per
// image and no operation cache (photos are processed once, then cached on
// disk).
sharp.concurrency(1);
sharp.cache(false);

/**
 * Decompression-bomb guard: refuse images whose header claims more pixels
 * than this before any pixel is decoded (≈ 8000 × 5000).
 */
export const PROFILE_PHOTO_MAX_INPUT_PIXELS = 40_000_000;

/** Largest edge the header may declare. */
const MAX_INPUT_EDGE = 12_000;

const FORMAT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};

export class ProfilePhotoRejectedError extends Error {}

/** MIME type from the file's leading bytes, or null when it isn't one we accept. */
export function sniffProfilePhotoMime(bytes: Uint8Array): string | null {
  for (const mime of PROFILE_PHOTO_MIME_TYPES) {
    if (contentMatchesMimeType(bytes, mime)) return mime;
  }
  return null;
}

function decoder(bytes: Uint8Array) {
  return sharp(bytes, {
    limitInputPixels: PROFILE_PHOTO_MAX_INPUT_PIXELS,
    failOn: "error",
    // Only the first frame of an animated PNG/WebP.
    pages: 1,
    sequentialRead: true,
  });
}

/**
 * Validates an uploaded photo and returns a clean JPEG copy:
 *  - the type is taken from the file signature, never the name or the
 *    browser's claim, and must be JPEG, PNG or WebP;
 *  - the header's size is checked before decoding (bomb guard);
 *  - the image is fully decoded (corrupt / polyglot files fail here),
 *    turned upright from its EXIF orientation, shrunk to at most
 *    1024 px (never enlarged) and re-encoded;
 *  - all metadata (EXIF, GPS, XMP, ICC comments, thumbnails) is dropped.
 */
export async function sanitizeProfilePhoto(bytes: Uint8Array): Promise<{
  data: Buffer;
  mimeType: "image/jpeg";
  width: number;
  height: number;
}> {
  const sniffed = sniffProfilePhotoMime(bytes);
  if (!sniffed) {
    throw new ProfilePhotoRejectedError(
      "That file isn't a JPEG, PNG or WebP image.",
    );
  }

  let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try {
    meta = await decoder(bytes).metadata();
  } catch {
    throw new ProfilePhotoRejectedError("That image couldn't be read.");
  }
  if (meta.format !== FORMAT_BY_MIME[sniffed]) {
    throw new ProfilePhotoRejectedError("That image couldn't be read.");
  }
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (
    width > MAX_INPUT_EDGE ||
    height > MAX_INPUT_EDGE ||
    width * height > PROFILE_PHOTO_MAX_INPUT_PIXELS
  ) {
    throw new ProfilePhotoRejectedError("That image is too large to process.");
  }
  if (Math.min(width, height) < PROFILE_PHOTO_HARD_MIN) {
    throw new ProfilePhotoRejectedError(
      `That image is too small. Use a photo at least ${PROFILE_PHOTO_HARD_MIN} × ${PROFILE_PHOTO_HARD_MIN} pixels (400 × 400 or more is best).`,
    );
  }

  try {
    const { data, info } = await decoder(bytes)
      .autoOrient()
      .resize(PROFILE_PHOTO_SIZE, PROFILE_PHOTO_SIZE, {
        fit: "inside",
        withoutEnlargement: true,
      })
      // Transparent PNG/WebP areas become white (as the cropper does).
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 88, mozjpeg: true, chromaSubsampling: "4:4:4" })
      .toBuffer({ resolveWithObject: true });
    return { data, mimeType: "image/jpeg", width: info.width, height: info.height };
  } catch {
    throw new ProfilePhotoRejectedError("That image couldn't be read.");
  }
}

/**
 * A resized copy for display (longest edge ≤ size, never enlarged), WebP,
 * no metadata. Also used for photos stored before this pipeline existed, so
 * whatever is on disk is always re-encoded before it reaches a browser.
 */
export async function renderProfilePhotoVariant(
  source: Uint8Array,
  size: ProfilePhotoVariant,
): Promise<Buffer> {
  return decoder(source)
    .autoOrient()
    .resize(size, size, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .webp({ quality: size >= 512 ? 84 : 80, effort: 4 })
    .toBuffer();
}
