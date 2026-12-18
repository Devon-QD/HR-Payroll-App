import { prisma } from "@/lib/prisma";
import { withRequestMemo } from "@/src/lib/request-memo";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { canViewProfilePhoto } from "@/src/modules/hr/data/profile-photo";
import {
  getProfilePhotoVariant,
  PROFILE_PHOTO_MIME_TYPES,
} from "@/src/modules/hr/lib/profile-photo";
import {
  isProfilePhotoVariant,
  type ProfilePhotoVariant,
} from "@/src/modules/hr/lib/profile-photo-shared";

export const dynamic = "force-dynamic";

const NOT_FOUND_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

function notFound() {
  // One answer for "no such employee", "no photo", "other organisation" and
  // "not allowed", so ids can't be probed.
  return new Response("Not found", { status: 404, headers: NOT_FOUND_HEADERS });
}

/**
 * Serves an employee's current profile photo, always re-encoded (no
 * metadata) and resized: `?s=64|128|256|512|1024` (default 1024).
 *
 * Every request is checked: signed-in active user, same organisation,
 * allowed to see this person (canViewProfilePhoto). Files live outside
 * public/ and are never addressed by path, only by employee id.
 */
export function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withRequestMemo(() => servePhoto(request, context));
}

async function servePhoto(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!id || id.length > 64) return notFound();

  const url = new URL(request.url);
  const sizeParam = url.searchParams.get("s");
  let size: ProfilePhotoVariant = 1024;
  if (sizeParam !== null) {
    const parsed = Number(sizeParam);
    if (!isProfilePhotoVariant(parsed)) {
      return new Response("Bad request", { status: 400, headers: NOT_FOUND_HEADERS });
    }
    size = parsed;
  }

  const user = await getCurrentUser();
  if (!user?.isActive) return notFound();

  const capabilities = await getUserCapabilities();
  if (!capabilities || !canViewProfilePhoto(capabilities, id)) {
    return notFound();
  }

  const photo = await prisma.employeeProfilePhoto.findFirst({
    where: { employeeId: id, organizationId: user.organizationId },
    select: {
      organizationId: true,
      storedFileId: true,
      storedFile: { select: { storageKey: true, mimeType: true } },
    },
  });

  const file = photo?.storedFile;
  if (!photo || !file || !file.mimeType || !PROFILE_PHOTO_MIME_TYPES.has(file.mimeType)) {
    return notFound();
  }

  // The URL carries the version (?v=<file id>); the ETag lets a browser
  // revalidate cheaply once its short private cache runs out.
  const etag = `"${photo.storedFileId}-${size}"`;
  const headers: Record<string, string> = {
    // Private only (never a shared proxy cache). Short, so a person who
    // loses access stops seeing photos within minutes; every revalidation
    // goes through the checks above.
    "Cache-Control": "private, max-age=300, must-revalidate",
    Vary: "Cookie",
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Content-Disposition": "inline",
  };

  const versionParam = url.searchParams.get("v");
  if (versionParam && versionParam !== photo.storedFileId) {
    // An old URL after a replace: serve the current photo, but don't let
    // the browser keep it under the old address.
    headers["Cache-Control"] = "private, no-cache";
  }

  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }

  try {
    const bytes = await getProfilePhotoVariant({
      organizationId: photo.organizationId,
      employeeId: id,
      storedFileId: photo.storedFileId,
      storageKey: file.storageKey,
      size,
    });
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": "image/webp",
        "Content-Length": String(bytes.byteLength),
      },
    });
  } catch (error) {
    reportUnservable(photo.storedFileId, error);
    return notFound();
  }
}

/** Photos already reported as unservable in this server process. */
const reported = new Set<string>();

/**
 * A photo row whose file is gone (e.g. a restored copy without its uploads)
 * is a plain 404 with no log. A file that can't be decoded is logged once
 * per photo per process, not on every page view.
 */
function reportUnservable(storedFileId: string, error: unknown) {
  if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
    return;
  }
  if (reported.has(storedFileId)) return;
  if (reported.size > 1000) reported.clear();
  reported.add(storedFileId);
  console.error(
    `Profile photo ${storedFileId} could not be served:`,
    error instanceof Error ? error.message : error,
  );
}
