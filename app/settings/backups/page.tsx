import type { Metadata } from "next";

import { NotFoundState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { BackupRequestButtons, BackupRunsTable, BackupSettingsForm } from "@/src/modules/admin/components/backup-settings-form";
import { prisma } from "@/lib/prisma";
import { BackupRestorePanel } from "@/src/modules/admin/components/backup-restore-panel";
import { SavedBackups } from "@/src/modules/admin/components/saved-backups";
import { mergeSavedBackups } from "@/src/modules/admin/lib/saved-backups";
import { listBackupFiles } from "@/src/modules/admin/data/backup-files";
import { isServerBackupHelperReady } from "@/src/modules/admin/data/backup-helper";
import { isRestoreIncomingAvailable } from "@/src/modules/admin/data/restore-uploads";
import type { RestoreRunView } from "@/src/modules/admin/lib/backup-restore";
import { getActiveOperationHolds } from "@/src/modules/admin/services/operation-holds";
import { getBackupPageData } from "@/src/modules/admin/data/backup-settings";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Backups" };
export const dynamic = "force-dynamic";

/**
 * Settings → System → Backups: where the nightly encrypted backup is copied
 * off the server (USB drive and/or a Windows share / NAS), a test of both,
 * "Back up now", and the recent runs. The server's backup scripts read these
 * settings and record each run.
 */
/** Restore section (system administrators): last restore, pauses, readiness. */
async function loadRestore(organizationId: string) {
  const [available, helperReady, run, holds, organization] = await Promise.all([
    isRestoreIncomingAvailable(),
    isServerBackupHelperReady(),
    prisma.backupRun.findFirst({
      where: { kind: "RESTORE" },
      orderBy: { requestedAt: "desc" },
      select: { id: true, status: true, requestedAt: true, finishedAt: true, detail: true, stage: true, progress: true },
    }),
    getActiveOperationHolds(),
    prisma.organization.findUnique({ where: { id: organizationId }, select: { name: true } }),
  ]);
  const statuses = ["REQUESTED", "RUNNING", "OK", "PARTIAL", "FAILED"] as const;
  const latestRun: RestoreRunView | null = run
    ? {
        id: run.id,
        status: (statuses as readonly string[]).includes(run.status) ? (run.status as RestoreRunView["status"]) : "FAILED",
        requestedAt: run.requestedAt.toISOString(),
        finishedAt: run.finishedAt?.toISOString() ?? null,
        detail: run.detail,
        stage: run.stage,
        progress: run.progress,
      }
    : null;
  return { available, helperReady, latestRun, holds, organizationName: organization?.name ?? "" };
}

export default async function BackupsPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.can("administration.view")) return <NotFoundState />;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const data = await getBackupPageData(organizationId);
  const canChange = capabilities.canAny("administration.manage", "administration.manage_domain_setting");
  // Saved backups (download, restore): system administrators only, after a
  // recent two-step check. Others see the run history as before.
  const files = capabilities.isSystemAdmin ? await listBackupFiles() : null;
  const mfa = capabilities.isSystemAdmin ? await requireRecentMfa({ next: "/settings/backups" }) : null;
  const verifyHref = mfa && !mfa.ok ? mfa.href : null;
  const restore = capabilities.isSystemAdmin ? await loadRestore(organizationId) : null;
  const restoreBusy = Boolean(restore?.latestRun && (restore.latestRun.status === "REQUESTED" || restore.latestRun.status === "RUNNING"));
  const merged = files?.available ? mergeSavedBackups(files.files, data.runs) : null;
  const buttons = <BackupRequestButtons pendingRun={data.pending} canChange={canChange} />;
  const recentRuns = merged ? merged.activity.slice(0, 10) : data.runs.slice(0, 15);
  return (
    <PageShell size="md">
      <PageHeader
        title="Backups"
        description="Every night at 02:00 the server makes an encrypted backup of all records and files and keeps it for 14 days. Choose where copies go off the server, so a fire, theft or failed disk can't take everything."
      />
      <div className="space-y-5" data-testid="backups">
        <BackupSettingsForm data={data} canChange={canChange} />
        {merged && restore ? (
          <SavedBackups
            rows={merged.saved}
            actions={buttons}
            verifyHref={verifyHref}
            organizationName={restore.organizationName}
            latestRun={restore.latestRun}
            holds={restore.holds}
            restoreBusy={restoreBusy}
          />
        ) : null}
        {!merged || recentRuns.length ? (
          <section className="space-y-3 rounded-xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-heading">{merged ? "Other activity" : "Recent backups"}</h2>
              {merged ? null : buttons}
            </div>
            {merged ? (
              <p className="text-sm text-muted-foreground">Tests of the USB drive and network folder, restores, and backups that didn&apos;t finish or are no longer kept.</p>
            ) : null}
            <BackupRunsTable runs={recentRuns} />
            {merged ? null : (
              <p className="border-t border-border pt-3 text-xs text-muted-foreground">
                Copies are encrypted; without the backup passphrase they can&apos;t be opened, so a lost drive doesn&apos;t expose anyone&apos;s data. Keep the passphrase somewhere safe off the server (it is not stored on the drive or share).
              </p>
            )}
          </section>
        ) : null}
        {restore ? (
          <BackupRestorePanel
            available={restore.available}
            helperReady={restore.helperReady}
            verifyHref={verifyHref}
            organizationName={restore.organizationName}
            inProgress={restoreBusy}
            showStatus={!merged}
            latestRun={restore.latestRun}
            holds={restore.holds}
          />
        ) : null}
      </div>
    </PageShell>
  );
}
