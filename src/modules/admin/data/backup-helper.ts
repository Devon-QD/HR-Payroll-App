import { prisma } from "@/lib/prisma";
import { isBackupHelperReady } from "@/src/modules/admin/lib/restore-progress";

/** Whether the server will pick up a backup, test or restore asked for in the app. */
export async function isServerBackupHelperReady(): Promise<boolean> {
  const [marker, busy, nightly] = await Promise.all([
    prisma.backupRun.findFirst({ where: { kind: "BACKUP_HELPER" }, select: { updatedAt: true } }),
    prisma.backupRun.findFirst({ where: { status: "RUNNING" }, select: { id: true } }),
    prisma.backupRun.findFirst({
      where: { kind: "BACKUP", trigger: "SCHEDULED", finishedAt: { not: null } },
      orderBy: { requestedAt: "desc" },
      select: { finishedAt: true },
    }),
  ]);
  return isBackupHelperReady({ marker: marker?.updatedAt ?? null, busy: Boolean(busy), lastNightly: nightly?.finishedAt ?? null });
}
