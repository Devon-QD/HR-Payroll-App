"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { appConfig } from "@/src/config/app.config";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { canServerInstallUpdates } from "@/src/modules/admin/data/app-updates";
import { checkForNewVersion, type UpdateCheck } from "@/src/modules/admin/lib/app-updates";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 5 * 1024 * 1024;

/** Reads a public file on GitHub. Nothing about this install is sent. */
async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const body = await response.text();
  if (body.length > MAX_BYTES) throw new Error("Unexpectedly large answer");
  return JSON.parse(body);
}

/** Settings → Updates → Check for updates. Looks only; installs nothing. */
export async function checkForUpdates(): Promise<UpdateCheck> {
  const actor = await requireActor("administration.view");
  if (!actor.ok) return { status: "unknown", message: actor.message };
  return checkForNewVersion(appConfig.version, fetchJson);
}

export type InstallUpdateState = { status: "idle" | "error" | "success"; message: string };

/**
 * Settings → Updates → Install. Leaves a request; the server's helper
 * (hr-update.sh) backs up, installs the released version and records the
 * result. System administrators with a recent two-step check, as for restores.
 */
export async function installUpdate(_previous: InstallUpdateState, formData: FormData): Promise<InstallUpdateState> {
  const actor = await requireActor("administration.view");
  const user = await getCurrentUser();
  if (!actor.ok || actor.actor.isSystemAdmin !== true || !user?.isActive || user.id !== actor.actor.userId) {
    return { status: "error", message: "Only system administrators can install updates." };
  }
  const mfa = await requireRecentMfa({ next: "/settings/updates" });
  if (!mfa.ok) return { status: "error", message: mfa.message };
  if (!(await canServerInstallUpdates())) {
    return { status: "error", message: "This server isn't set up to install updates from the app." };
  }

  // The version the person saw must still be the released one.
  const check = await checkForNewVersion(appConfig.version, fetchJson);
  if (check.status === "unknown") return { status: "error", message: check.message };
  if (check.status !== "available") return { status: "error", message: `You already have ${check.running}.` };
  if (formData.get("version") !== check.latest) {
    return { status: "error", message: `${check.latest} has just been released. Check for updates again to see what it brings.` };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const requested = await prisma.$transaction(
    async (tx) => {
      const busy = await tx.backupRun.findFirst({ where: { status: { in: ["REQUESTED", "RUNNING"] } }, select: { id: true } });
      if (busy) return false;
      const run = await tx.backupRun.create({
        data: {
          kind: "UPDATE",
          trigger: "REQUESTED",
          status: "REQUESTED",
          requestedByUserId: user.id,
          uploadName: check.latest,
          detail: "Waiting for the server to start.",
        },
        select: { id: true },
      });
      await recordAuditEvent(tx, {
        userId: user.id,
        organizationId: user.organizationId,
        moduleKey: "admin",
        action: "CREATE",
        entityType: "BackupRun",
        entityId: run.id,
        description: `Asked the server to update the app from ${check.running} to ${check.latest}. A backup is made first.`,
        ...metadata,
      });
      return true;
    },
    { isolationLevel: "Serializable" },
  ).catch(() => null);
  if (requested === null) return { status: "error", message: "The update couldn't be requested. Try again." };
  if (!requested) return { status: "error", message: "A backup, test, restore or update is already under way. Try again when it has finished." };
  revalidatePath("/settings/updates");
  return { status: "success", message: `${check.latest} will be installed. The server starts within 5 minutes.` };
}
