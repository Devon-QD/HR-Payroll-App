import { createReadStream } from "node:fs";
import { Readable } from "node:stream";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { resolveBackupFile } from "@/src/modules/admin/data/backup-files";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";

export const dynamic = "force-dynamic";

/**
 * Settings → Backups → Download: streams one encrypted backup bundle made by
 * the server's nightly script. System administrators only, with a recent
 * two-step check; every download is audited. The file stays encrypted with
 * the backup passphrase, which is never put in the download: the page shows
 * it in a separate window (revealBackupPassphrase).
 */
export async function GET(_request: Request, context: { params: Promise<{ name: string }> }) {
  const { name } = await context.params;
  const user = await getCurrentUser();
  const capabilities = await getUserCapabilities();
  if (!user?.isActive || !capabilities?.isSystemAdmin) {
    return new Response("Not found", { status: 404 });
  }

  const mfa = await requireRecentMfa({ next: "/settings/backups" });
  if (!mfa.ok) {
    return Response.redirect(new URL(mfa.href, _request.url), 303);
  }

  const file = await resolveBackupFile(name);
  if (!file) return new Response("Not found", { status: 404 });

  await recordAuditEvent(prisma, {
    ...(await getAuditRequestMetadata()),
    userId: user.id,
    organizationId: user.organizationId,
    moduleKey: "admin",
    action: "EXPORT",
    entityType: "BackupFile",
    entityId: name,
    description: `Downloaded backup ${name} (${file.bytes} bytes).`,
    newValues: { name, bytes: file.bytes, sha256: file.sha256 },
  });

  const body = Readable.toWeb(createReadStream(file.absolutePath)) as unknown as ReadableStream<Uint8Array>;
  const headers: Record<string, string> = {
    "Content-Type": "application/octet-stream",
    "Content-Length": String(file.bytes),
    "Content-Disposition": `attachment; filename="${name}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (file.sha256) headers["X-Backup-SHA256"] = file.sha256;
  return new Response(body, { headers });
}
