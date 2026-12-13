"use server";

import { randomBytes } from "node:crypto";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { readRestoreUploadStart, pruneStaleRestoreUploads, restoreUploadSize } from "@/src/modules/admin/data/restore-uploads";
import { isServerBackupHelperReady } from "@/src/modules/admin/data/backup-helper";
import { resolveBackupFile } from "@/src/modules/admin/data/backup-files";
import { isBackupBundleName } from "@/src/modules/admin/lib/backup-files";
import { isRestoreUploadId, looksLikeGpgBundle, restoreConfirmationMatches, restoreUploadFileName, savedRestoreName } from "@/src/modules/admin/lib/backup-restore";
import { encryptBackupSecret } from "@/src/modules/admin/lib/backup-secret-crypto";
import { NO_BACKUP_HELPER_MESSAGE } from "@/src/modules/admin/lib/restore-progress";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";

export type RestoreFormState = { status: "idle" | "error" | "success"; message: string };

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "");

async function systemAdmin() {
  const actor = await requireActor("administration.view");
  const user = await getCurrentUser();
  const allowed = actor.ok && actor.actor.isSystemAdmin === true && user?.isActive === true && user.id === actor.actor.userId;
  if (!allowed) {
    return { ok: false as const, message: "Only system administrators can restore backups." };
  }
  const mfa = await requireRecentMfa({ next: "/settings/backups" });
  if (!mfa.ok) return { ok: false as const, message: mfa.message };
  return { ok: true as const, user };
}

/**
 * Ask the server to restore a backup: one saved on the server (`saved`, a
 * bundle name from the listing) or an uploaded file (`upload`). The server's helper takes a
 * backup of the current data first, then replaces every record and file with
 * the backup's, and pauses jobs and email until an administrator resumes.
 */
export async function requestRestore(_previous: RestoreFormState, formData: FormData): Promise<RestoreFormState> {
  const ctx = await systemAdmin();
  if (!ctx.ok) return { status: "error", message: ctx.message };

  const saved = text(formData, "saved");
  const upload = text(formData, "upload");
  const declaredSize = Number(text(formData, "size"));
  const passphrase = text(formData, "passphrase");
  const confirmation = text(formData, "confirmation");
  if (saved ? !isBackupBundleName(saved) : !isRestoreUploadId(upload)) return { status: "error", message: "Choose the backup again." };
  if (!passphrase || passphrase.length > 1024) return { status: "error", message: "Enter the backup passphrase." };

  const organization = await prisma.organization.findUnique({ where: { id: ctx.user.organizationId }, select: { name: true } });
  if (!organization || !restoreConfirmationMatches(confirmation, organization.name)) {
    return { status: "error", message: `Type the organisation's name exactly ("${organization?.name ?? ""}") to confirm.` };
  }

  let source: { uploadName: string; size: number; label: string };
  if (saved) {
    // Only a name in the server's backup folders; the helper reads it there.
    const file = await resolveBackupFile(saved);
    if (!file || file.bytes === 0) return { status: "error", message: "That backup is no longer on the server. Refresh the page." };
    source = { uploadName: savedRestoreName(file.tier, saved), size: file.bytes, label: `the saved backup ${saved}` };
  } else {
    const size = await restoreUploadSize(upload);
    if (size === null || size !== declaredSize || size === 0) {
      return { status: "error", message: "The file didn't finish uploading. Choose it again." };
    }
    if (!looksLikeGpgBundle(await readRestoreUploadStart(upload))) {
      return { status: "error", message: "That isn't a backup file from this app (hr-payroll-….tar.gpg)." };
    }
    source = { uploadName: restoreUploadFileName(upload), size, label: `an uploaded backup (${size} bytes)` };
  }

  // The server takes requests one at a time, oldest first; only another
  // restore, or anything already running, blocks this one.
  const busy = await prisma.backupRun.findFirst({
    where: { OR: [{ kind: "RESTORE", status: { in: ["REQUESTED", "RUNNING"] } }, { status: "RUNNING" }] },
    select: { kind: true },
  });
  if (busy) {
    return { status: "error", message: `A ${busy.kind === "RESTORE" ? "restore" : busy.kind === "UPDATE" ? "update" : "backup or test"} is already in progress. Try again when it has finished.` };
  }

  if (!(await isServerBackupHelperReady())) return { status: "error", message: NO_BACKUP_HELPER_MESSAGE };

  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const run = await tx.backupRun.create({
      data: {
        // Random, not a cuid: it is the key to the public progress address.
        id: randomBytes(16).toString("hex"),
        kind: "RESTORE",
        trigger: "REQUESTED",
        status: "REQUESTED",
        requestedByUserId: ctx.user.id,
        uploadName: source.uploadName,
        secretCipher: encryptBackupSecret(passphrase),
        bytes: BigInt(source.size),
        detail: "Waiting for the server to start.",
      },
      select: { id: true },
    });
    await recordAuditEvent(tx, {
      userId: ctx.user.id,
      organizationId: ctx.user.organizationId,
      moduleKey: "admin",
      action: "CREATE",
      entityType: "BackupRun",
      entityId: run.id,
      description: `Asked the server to restore ${source.label}. The current data is backed up first.`,
      ...metadata,
    });
  });
  // Uploads that never became a restore are removed after a day.
  await pruneStaleRestoreUploads(new Set(saved ? [] : [upload]));
  revalidatePath("/settings/backups");
  return { status: "success", message: "Restore requested." };
}

/** Withdraw a restore the server hasn't started yet. */
export async function cancelRestore(_previous: RestoreFormState, formData: FormData): Promise<RestoreFormState> {
  const ctx = await systemAdmin();
  if (!ctx.ok) return { status: "error", message: ctx.message };
  const id = text(formData, "run");
  const metadata = await getAuditRequestMetadata(formData);
  const cancelled = await prisma.$transaction(async (tx) => {
    const result = await tx.backupRun.updateMany({
      where: { id, kind: "RESTORE", status: "REQUESTED" },
      data: { status: "FAILED", finishedAt: new Date(), secretCipher: null, detail: "Cancelled before the server started." },
    });
    if (result.count === 0) return false;
    await recordAuditEvent(tx, {
      userId: ctx.user.id,
      organizationId: ctx.user.organizationId,
      moduleKey: "admin",
      action: "UPDATE",
      entityType: "BackupRun",
      entityId: id,
      description: "Cancelled a restore before the server started it.",
      ...metadata,
    });
    return true;
  });
  revalidatePath("/settings/backups");
  return cancelled
    ? { status: "success", message: "Restore cancelled." }
    : { status: "error", message: "The server has already started this restore, so it can't be cancelled." };
}

/** Switch background jobs and email back on after a restore. */
export async function resumeAfterRestore(_previous: RestoreFormState, formData: FormData): Promise<RestoreFormState> {
  const ctx = await systemAdmin();
  if (!ctx.ok) return { status: "error", message: ctx.message };
  const metadata = await getAuditRequestMetadata(formData);
  const released = await prisma.$transaction(async (tx) => {
    const result = await tx.operationHold.updateMany({
      where: { releasedAt: null },
      data: { releasedAt: new Date(), releasedByUserId: ctx.user.id },
    });
    if (result.count > 0) {
      await recordAuditEvent(tx, {
        userId: ctx.user.id,
        organizationId: ctx.user.organizationId,
        moduleKey: "admin",
        action: "UPDATE",
        entityType: "OperationHold",
        description: "Resumed background jobs and email after a restore.",
        ...metadata,
      });
    }
    return result.count;
  });
  revalidatePath("/settings/backups");
  return released
    ? { status: "success", message: "Background jobs and email are running again. Queued emails go out within 15 minutes." }
    : { status: "success", message: "Nothing was paused." };
}
