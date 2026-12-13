import { prisma } from "@/lib/prisma";
import { isUpdateHelperReady, toUpdateRunView, type UpdateRunView } from "@/src/modules/admin/lib/app-update-run";

export async function getLatestUpdateRun(): Promise<UpdateRunView | null> {
  const run = await prisma.backupRun.findFirst({
    where: { kind: "UPDATE" },
    orderBy: { requestedAt: "desc" },
    select: { id: true, uploadName: true, status: true, detail: true, requestedAt: true },
  });
  return run ? toUpdateRunView(run) : null;
}

/** Whether this server can install updates (its helper marks itself every 5 minutes). */
export async function canServerInstallUpdates(): Promise<boolean> {
  const marker = await prisma.backupRun.findFirst({ where: { kind: "UPDATE_HELPER" }, select: { updatedAt: true } });
  return isUpdateHelperReady(marker?.updatedAt);
}
