import { readFile } from "node:fs/promises";

import { prisma } from "@/lib/prisma";
import { resolveStoredFileAbsolutePath } from "@/src/lib/stored-file";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const dynamic = "force-dynamic";

/**
 * Announcement attachment: authors (announcements.manage) and people the
 * announcement was published to. Anyone else gets 404.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; attachmentId: string }> },
) {
  const { id, attachmentId } = await context.params;
  const user = await getCurrentUser();
  if (!user?.isActive || !user.organizationId) return new Response("Not found", { status: 404 });

  const capabilities = await getUserCapabilities();
  const canManage = capabilities?.can("announcements.manage") ?? false;
  const attachment = await prisma.announcementAttachment.findFirst({
    where: {
      id: attachmentId,
      announcementId: id,
      removedAt: null,
      announcement: canManage
        ? { organizationId: user.organizationId }
        : {
            organizationId: user.organizationId,
            status: "PUBLISHED",
            recipients: { some: { userId: user.id, removedAt: null } },
          },
    },
    select: { fileName: true, storageKey: true, mimeType: true },
  });
  if (!attachment) return new Response("Not found", { status: 404 });

  let bytes: Buffer;
  try {
    bytes = await readFile(resolveStoredFileAbsolutePath(attachment.storageKey, "announcements"));
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const safe = attachment.fileName.replace(/["\r\n]/g, "_");
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": attachment.mimeType,
      "Content-Disposition": `inline; filename="${safe}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}
