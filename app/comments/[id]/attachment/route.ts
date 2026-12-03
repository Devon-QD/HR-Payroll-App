import { readFile } from "node:fs/promises";

import { prisma } from "@/lib/prisma";
import { resolveStoredFileAbsolutePath } from "@/src/lib/stored-file";
import { readableVisibilities } from "@/src/modules/admin/lib/record-comments";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const dynamic = "force-dynamic";

/**
 * A note's attachment, for exactly the people who can read the note (the
 * employee only for notes shared with them). Anyone else gets 404.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const [capabilities, organizationId] = await Promise.all([getUserCapabilities(), getSessionOrganizationId()]);
  if (!capabilities || !organizationId) return new Response("Not found", { status: 404 });

  const comment = await prisma.recordComment.findFirst({
    where: { id, organizationId, deletedAt: null, attachmentKey: { not: null } },
    select: { entity: true, entityId: true, visibility: true, attachmentKey: true, attachmentName: true, attachmentMime: true },
  });
  if (!comment?.attachmentKey) return new Response("Not found", { status: 404 });

  const isOwnRecord = comment.entity === "EMPLOYEE" && capabilities.employeeId === comment.entityId;
  const readable = readableVisibilities(comment.entity, comment.entityId, {
    userId: capabilities.userId,
    employeeId: capabilities.employeeId ?? null,
    // On your own record you see the shared thread only, whatever else you hold.
    can: isOwnRecord ? () => false : (code) => capabilities.can(code),
  });
  if (!readable.includes(comment.visibility)) return new Response("Not found", { status: 404 });

  let bytes: Buffer;
  try {
    bytes = await readFile(resolveStoredFileAbsolutePath(comment.attachmentKey, "comments"));
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const safe = (comment.attachmentName ?? "attachment").replace(/["\r\n]/g, "_");
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": comment.attachmentMime ?? "application/octet-stream",
      "Content-Disposition": `inline; filename="${safe}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}
