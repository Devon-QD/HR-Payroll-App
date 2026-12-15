"use server";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { resolveBackupFile } from "@/src/modules/admin/data/backup-files";
import { readBackupPassphrase } from "@/src/modules/admin/data/backup-passphrase";
import { isBackupBundleName } from "@/src/modules/admin/lib/backup-files";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";

export type BackupPassphraseResult =
  | { status: "shown"; passphrase: string }
  | { status: "unavailable"; message: string }
  | { status: "error"; message: string };

/**
 * Shows the backup passphrase to a system administrator, after a recent
 * two-step check, when they download a backup (`name`) or ask for it to
 * restore one (no name). It is never put in the download itself, so a copied
 * file stays locked. Every view is recorded in the audit trail.
 */
export async function revealBackupPassphrase(name: string | null): Promise<BackupPassphraseResult> {
  const actor = await requireActor("administration.view");
  const user = await getCurrentUser();
  const allowed = actor.ok && actor.actor.isSystemAdmin === true && user?.isActive === true && user.id === actor.actor.userId;
  if (!allowed || !user) return { status: "error", message: "Only system administrators can see the backup passphrase." };
  const mfa = await requireRecentMfa({ next: "/settings/backups" });
  if (!mfa.ok) return { status: "error", message: mfa.message };

  if (name !== null && (!isBackupBundleName(name) || !(await resolveBackupFile(name)))) {
    return { status: "error", message: "That backup is no longer on the server. Refresh the page." };
  }

  const passphrase = await readBackupPassphrase();
  if (!passphrase) {
    return {
      status: "unavailable",
      message:
        "This server hasn't shared the passphrase with the app yet. It does so within 5 minutes of the app starting; if it still isn't here, ask whoever looks after the server.",
    };
  }

  await recordAuditEvent(prisma, {
    ...(await getAuditRequestMetadata()),
    userId: user.id,
    organizationId: user.organizationId,
    moduleKey: "admin",
    action: "VIEW",
    entityType: "BackupPassphrase",
    entityId: name ?? "backups",
    description: name ? `Viewed the backup passphrase while downloading ${name}.` : "Viewed the backup passphrase.",
  });
  return { status: "shown", passphrase };
}
