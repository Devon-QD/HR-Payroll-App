import { prisma } from "@/lib/prisma";
import {
  BACKUP_SETTING_CODE,
  parseBackupSettings,
  type BackupRunKind,
  type BackupRunStatus,
  type BackupSettings,
} from "@/src/modules/admin/lib/backup-settings";

export async function loadBackupSettings(organizationId: string): Promise<{ settings: BackupSettings; saved: boolean }> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: BACKUP_SETTING_CODE } },
    select: { value: true, status: true },
  });
  return { settings: parseBackupSettings(row?.status === "ACTIVE" ? row.value : null), saved: Boolean(row) };
}

export type BackupRunRow = {
  id: string;
  kind: BackupRunKind;
  trigger: "SCHEDULED" | "REQUESTED";
  status: BackupRunStatus;
  requestedAt: string;
  finishedAt: string | null;
  bytes: number | null;
  fileName: string | null;
  usbState: string | null;
  networkState: string | null;
  detail: string | null;
  requestedBy: string | null;
};

/** What the page shows: settings without the password, and recent runs. */
export type BackupPageData = {
  usb: BackupSettings["usb"];
  network: Omit<BackupSettings["network"], "passwordCipher"> & { hasPassword: boolean };
  runs: BackupRunRow[];
  /** A test or backup asked for and not finished yet. */
  pending: BackupRunRow | null;
};

export async function getBackupPageData(organizationId: string): Promise<BackupPageData> {
  const [{ settings }, runs] = await Promise.all([
    loadBackupSettings(organizationId),
    prisma.backupRun.findMany({ where: { kind: { notIn: ["UPDATE_HELPER", "BACKUP_HELPER"] } }, orderBy: { requestedAt: "desc" }, take: 60 }),
  ]);
  const userIds = [...new Set(runs.map((r) => r.requestedByUserId).filter((v): v is string => Boolean(v)))];
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, lastName: true } })
    : [];
  const names = new Map(users.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(" ")]));
  const rows: BackupRunRow[] = runs.map((r) => ({
    id: r.id,
    kind: r.kind as BackupRunKind,
    trigger: r.trigger === "REQUESTED" ? "REQUESTED" : "SCHEDULED",
    status: r.status as BackupRunStatus,
    requestedAt: r.requestedAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null,
    bytes: r.bytes == null ? null : Number(r.bytes),
    fileName: r.fileName,
    usbState: r.usbState,
    networkState: r.networkState,
    detail: r.detail,
    requestedBy: r.requestedByUserId ? (names.get(r.requestedByUserId) ?? null) : null,
  }));
  const { passwordCipher, ...network } = settings.network;
  return {
    usb: settings.usb,
    network: { ...network, hasPassword: Boolean(passwordCipher) },
    runs: rows,
    pending: rows.find((r) => r.status === "REQUESTED" || r.status === "RUNNING") ?? null,
  };
}
