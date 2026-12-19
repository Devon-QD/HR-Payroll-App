"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isServerBackupHelperReady } from "@/src/modules/admin/data/backup-helper";
import { NO_BACKUP_HELPER_MESSAGE } from "@/src/modules/admin/lib/restore-progress";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { loadBackupSettings } from "@/src/modules/admin/data/backup-settings";
import { encryptBackupSecret } from "@/src/modules/admin/lib/backup-secret-crypto";
import {
  BACKUP_SETTING_CODE,
  displayShare,
  normaliseFolder,
  parseSharePath,
  validateBackupForm,
  type BackupSettings,
} from "@/src/modules/admin/lib/backup-settings";

export type BackupFormState = { status: "idle" | "error" | "success"; message: string; fieldErrors?: Record<string, string> };

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "");

async function adminContext() {
  const actor = await requireActor("administration.manage", "administration.manage_domain_setting");
  if (!actor.ok) return { ok: false as const, message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false as const, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  return { ok: true as const, actor: actor.actor, organizationId };
}

/** Save where backups are copied. Administrators only; audited (never the password). */
export async function saveBackupSettings(_previous: BackupFormState, formData: FormData): Promise<BackupFormState> {
  const ctx = await adminContext();
  if (!ctx.ok) return { status: "error", message: ctx.message };
  const { settings: before } = await loadBackupSettings(ctx.organizationId);
  const input = {
    usbEnabled: formData.get("usbEnabled") === "on",
    usbLabel: text(formData, "usbLabel").trim() || "HRBACKUP",
    networkEnabled: formData.get("networkEnabled") === "on",
    networkPath: text(formData, "networkPath"),
    networkFolder: text(formData, "networkFolder"),
    username: text(formData, "username").trim(),
    domain: text(formData, "domain").trim(),
    password: text(formData, "password"),
    hasSavedPassword: Boolean(before.network.passwordCipher),
  };
  const fieldErrors = validateBackupForm(input);
  if (Object.keys(fieldErrors).length) return { status: "error", message: "Check the highlighted fields.", fieldErrors };

  // When the share is off, a half-typed path is ignored and the saved one kept.
  const parsed = parseSharePath(input.networkPath);
  // A folder typed in the path (\\nas\backups\hr) wins over an empty folder field.
  const folder = normaliseFolder(input.networkFolder || parsed?.folder || "") ?? "hr-payroll";
  const next: BackupSettings = {
    usb: { enabled: input.usbEnabled, label: input.usbLabel },
    network: {
      enabled: input.networkEnabled,
      share: parsed?.share ?? before.network.share,
      folder,
      username: input.username,
      domain: input.domain,
      passwordCipher: input.password ? encryptBackupSecret(input.password) : before.network.passwordCipher,
    },
  };
  const visible = (s: BackupSettings) => ({
    usb: s.usb,
    network: { enabled: s.network.enabled, share: displayShare(s.network.share, s.network.folder), username: s.network.username, domain: s.network.domain },
  });
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where: { organizationId_settingCode: { organizationId: ctx.organizationId, settingCode: BACKUP_SETTING_CODE } },
      update: { value: next, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE, isSensitive: true },
      create: {
        organizationId: ctx.organizationId,
        settingCode: BACKUP_SETTING_CODE,
        moduleKey: "admin",
        name: "Off-site backups",
        description: "Where the nightly backup is copied: USB drive and/or a Windows share / NAS.",
        dataType: SettingDataType.JSON,
        value: next,
        isSensitive: true,
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: ctx.actor.userId,
      organizationId: ctx.organizationId,
      moduleKey: "admin",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: BACKUP_SETTING_CODE,
      description: `Changed off-site backups${input.password ? " (new share password saved)" : ""}.`,
      oldValues: visible(before),
      newValues: visible(next),
      ...metadata,
    });
  });
  revalidatePath("/settings/backups");
  return { status: "success", message: "Saved. The next backup uses these settings." };
}

/** Ask the server to run a backup now, or to test the USB drive and share. */
export async function requestBackupRun(_previous: BackupFormState, formData: FormData): Promise<BackupFormState> {
  const ctx = await adminContext();
  if (!ctx.ok) return { status: "error", message: ctx.message };
  const kind = text(formData, "kind") === "TEST" ? "TEST" : "BACKUP";
  const waiting = await prisma.backupRun.findFirst({ where: { status: { in: ["REQUESTED", "RUNNING"] } }, select: { id: true } });
  if (waiting) return { status: "error", message: "A backup, test or update is already waiting for the server. Give it a few minutes." };
  if (!(await isServerBackupHelperReady())) return { status: "error", message: NO_BACKUP_HELPER_MESSAGE };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const run = await tx.backupRun.create({
      data: { kind, trigger: "REQUESTED", status: "REQUESTED", requestedByUserId: ctx.actor.userId },
      select: { id: true },
    });
    await recordAuditEvent(tx, {
      userId: ctx.actor.userId,
      organizationId: ctx.organizationId,
      moduleKey: "admin",
      action: "CREATE",
      entityType: "BackupRun",
      entityId: run.id,
      description: kind === "TEST" ? "Asked the server to test the backup drive and share." : "Asked the server to back up now.",
      ...metadata,
    });
  });
  revalidatePath("/settings/backups");
  return {
    status: "success",
    message: kind === "TEST" ? "Test requested. The server picks it up within 5 minutes." : "Backup requested. The server starts it within 5 minutes.",
  };
}
