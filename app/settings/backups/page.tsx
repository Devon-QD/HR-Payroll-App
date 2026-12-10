import type { Metadata } from "next";

import { NotFoundState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { BackupRequestButtons, BackupRunsTable, BackupSettingsForm } from "@/src/modules/admin/components/backup-settings-form";
import { prisma } from "@/lib/prisma";
import { BackupDownloads } from "@/src/modules/admin/components/backup-downloads";
import { BackupRestorePanel } from "@/src/modules/admin/components/backup-restore-panel";
import { listBackupFiles } from "@/src/modules/admin/data/backup-files";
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
  const [available, run, holds, organization] = await Promise.all([
    isRestoreIncomingAvailable(),
    prisma.backupRun.findFirst({
      where: { kind: "RESTORE" },
      orderBy: { requestedAt: "desc" },
      select: { id: true, status: true, requestedAt: true, finishedAt: true, detail: true },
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
      }
    : null;
  return { available, latestRun, holds, organizationName: organization?.name ?? "" };
}

export default async function BackupsPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.can("administration.view")) return <NotFoundState />;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const data = await getBackupPageData(organizationId);
  const canChange = capabilities.canAny("administration.manage", "administration.manage_domain_setting");
  // Downloads: system administrators only, after a recent two-step check.
  const downloads = capabilities.isSystemAdmin ? await listBackupFiles() : null;
  const mfa = downloads ? await requireRecentMfa({ next: "/settings/backups" }) : null;
  const restore = capabilities.isSystemAdmin ? await loadRestore(organizationId) : null;
  return (
    <PageShell size="md">
      <PageHeader
        title="Backups"
        description="Every night at 02:00 the server makes an encrypted backup of all records and files and keeps it for 14 days. Choose where copies go off the server, so a fire, theft or failed disk can't take everything."
      />
      <div className="space-y-5" data-testid="backups">
        <BackupSettingsForm data={data} canChange={canChange} />
        <section className="space-y-3 rounded-xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-heading">Recent backups</h2>
            <BackupRequestButtons pendingRun={data.pending} canChange={canChange} />
          </div>
          <BackupRunsTable runs={data.runs} />
          <p className="border-t border-border pt-3 text-xs text-muted-foreground">
            Copies are encrypted; without the backup passphrase they can&apos;t be opened, so a lost drive doesn&apos;t expose anyone&apos;s data. Keep the passphrase somewhere safe off the server (it is not stored on the drive or share).
          </p>
        </section>
        {downloads ? <BackupDownloads listing={downloads} verifyHref={mfa && !mfa.ok ? mfa.href : null} /> : null}
        {restore ? <BackupRestorePanel {...restore} verifyHref={mfa && !mfa.ok ? mfa.href : null} /> : null}
      </div>
    </PageShell>
  );
}
