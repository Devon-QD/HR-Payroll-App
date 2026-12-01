import { readFile } from "node:fs/promises";

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { canViewProfilePhoto } from "@/src/modules/hr/data/profile-photo";
import {
  PROFILE_PHOTO_MIME_TYPES,
  resolveProfilePhotoAbsolutePath,
} from "@/src/modules/hr/lib/profile-photo";

export const dynamic = "force-dynamic";

/** Serves an employee's current profile photo (record page v2). */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getCurrentUser();
  if (!user?.isActive) {
    return new Response("Not found", { status: 404 });
  }

  const capabilities = await getUserCapabilities();
  if (!capabilities || !canViewProfilePhoto(capabilities, id)) {
    return new Response("Not found", { status: 404 });
  }

  const photo = await prisma.employeeProfilePhoto.findFirst({
    where: { employeeId: id, organizationId: user.organizationId },
    select: {
      storedFile: {
        select: { storageKey: true, mimeType: true, fileSize: true },
      },
    },
  });

  const file = photo?.storedFile;
  if (!file || !file.mimeType || !PROFILE_PHOTO_MIME_TYPES.has(file.mimeType)) {
    return new Response("Not found", { status: 404 });
  }

  try {
    const bytes = await readFile(resolveProfilePhotoAbsolutePath(file.storageKey));
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": file.mimeType,
        "Content-Length": String(bytes.byteLength),
        // The URL carries the version (?v=<file id>), so each version can be
        // cached privately; a replaced photo gets a new URL.
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
