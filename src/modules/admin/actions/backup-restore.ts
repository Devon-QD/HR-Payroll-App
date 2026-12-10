"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { readRestoreUploadStart, pruneStaleRestoreUploads, restoreUploadSize } from "@/src/modules/admin/data/restore-uploads";
import { isRestoreUploadId, looksLikeGpgBundle, restoreConfirmationMatches, restoreUploadFileName } from "@/src/modules/admin/lib/backup-restore";
import { encryptBackupSecret } from "@/src/modules/admin/lib/backup-secret-crypto";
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
 * Ask the server to restore an uploaded backup. The server's helper takes a
 * backup of the current data first, then replaces every record and file with
 * the backup's, and pauses jobs and email until an administrator resumes.
 */
export async function requestRestore(_previous: RestoreFormState, formData: FormData): Promise<RestoreFormState> {
  const ctx = await systemAdmin();
  if (!ctx.ok) return { status: "error", message: ctx.message };

  const upload = text(formData, "upload");
  const declaredSize = Number(text(formData, "size"));
  const passphrase = text(formData, "passphrase");
  const confirmation = text(formData, "confirmation");
  if (!isRestoreUploadId(upload)) return { status: "error", message: "Choose the backup file again." };
  if (!passphrase || passphrase.length > 1024) return { status: "error", message: "Enter the backup passphrase." };

  const organization = await prisma.organization.findUnique({ where: { id: ctx.user.organizationId }, select: { name: true } });
  if (!organization || !restoreConfirmationMatches(confirmation, organization.name)) {
    return { status: "error", message: `Type the organisation's name exactly ("${organization?.name ?? ""}") to confirm.` };
  }

  const size = await restoreUploadSize(upload);
  if (size === null || size !== declaredSize || size === 0) {
    return { status: "error", message: "The file didn't finish uploading. Choose it again." };
  }
  if (!looksLikeGpgBundle(await readRestoreUploadStart(upload))) {
    return { status: "error", message: "That isn't a backup file from this app (hr-payroll-….tar.gpg)." };
  }

  // The server takes requests one at a time, oldest first; only another
  // restore, or anything already running, blocks this one.
  const busy = await prisma.backupRun.findFirst({
    where: { OR: [{ kind: "RESTORE", status: { in: ["REQUESTED", "RUNNING"] } }, { status: "RUNNING" }] },
    select: { kind: true },
  });
  if (busy) {
    return { status: "error", message: `A ${busy.kind === "RESTORE" ? "restore" : "backup or test"} is already in progress. Try again when it has finished.` };
  }

  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const run = await tx.backupRun.create({
      data: {
        kind: "RESTORE",
        trigger: "REQUESTED",
        status: "REQUESTED",
        requestedByUserId: ctx.user.id,
        uploadName: restoreUploadFileName(upload),
        secretCipher: encryptBackupSecret(passphrase),
        bytes: BigInt(size),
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
      description: `Asked the server to restore an uploaded backup (${size} bytes). The current data is backed up first.`,
      ...metadata,
    });
  });
  // Uploads that never became a restore are removed after a day.
  await pruneStaleRestoreUploads(new Set([upload]));
  revalidatePath("/settings/backups");
  return { status: "success", message: "Restore requested. The server starts within 5 minutes; the app is unavailable for a few minutes while it runs." };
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
