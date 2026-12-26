"use client";

import { Fragment, useState, type ReactNode } from "react";
import { Download, History, KeyRound } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatDisplayDate } from "@/src/lib/format";
import { BackupPassphraseDialog } from "@/src/modules/admin/components/backup-passphrase-dialog";
import { BACKUP_STATUS_BADGE } from "@/src/modules/admin/components/backup-settings-form";
import { RestoreConfirmFields, RestoreStatus, RestoreVerifyPrompt, useRestoreRequest } from "@/src/modules/admin/components/backup-restore-panel";
import type { SavedBackupRow } from "@/src/modules/admin/lib/saved-backups";
import type { RestoreRunView } from "@/src/modules/admin/lib/backup-restore";
import { copyStateLabel } from "@/src/modules/admin/lib/backup-settings";
import type { ActiveOperationHold } from "@/src/modules/admin/services/operation-holds";
import { APP_TIME_ZONE } from "@/src/lib/today";

const TIER_LABEL = { daily: "Daily", weekly: "Weekly", monthly: "Monthly" } as const;

function size(bytes: number) {
  return bytes > 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

function time(iso: string) {
  return new Date(iso).toLocaleTimeString("en-TT", { hour: "2-digit", minute: "2-digit", timeZone: APP_TIME_ZONE });
}

/**
 * Settings → Backups → Saved backups (system administrators): every backup
 * kept on the server, once, with how it went, where copies went, and
 * Download / Restore. Restore names the saved file; the server's helper reads
 * it from its own backup folder, so nothing is uploaded.
 */
export function SavedBackups({
  rows,
  actions,
  verifyHref,
  organizationName,
  latestRun,
  holds,
  restoreBusy,
}: {
  rows: SavedBackupRow[];
  /** Back up now / test buttons, rendered by the page. */
  actions: ReactNode;
  verifyHref: string | null;
  organizationName: string;
  latestRun: RestoreRunView | null;
  holds: ActiveOperationHold[];
  /** A restore is waiting or running: no new one can be asked for. */
  restoreBusy: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [, request, requesting] = useRestoreRequest(() => setSelected(null));
  // The passphrase window: opened by a download (its name) or on its own (null).
  const [passphraseFor, setPassphraseFor] = useState<{ name: string | null; key: number } | null>(null);
  const openPassphrase = (name: string | null) => setPassphraseFor((previous) => ({ name, key: (previous?.key ?? 0) + 1 }));

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-5" data-testid="saved-backups">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-heading">Saved backups</h2>
          <p className="text-sm text-muted-foreground">
            Backups kept on the server. Download one to keep a copy elsewhere, or restore one to bring the app back to that point.
          </p>
        </div>
        {actions}
      </div>

      <RestoreStatus latestRun={latestRun} holds={holds} />
      {verifyHref ? <RestoreVerifyPrompt verifyHref={verifyHref} what="Downloading or restoring a backup" /> : null}

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No backups on the server yet. The nightly backup at 02:00 makes the first one.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="phone-cards w-full text-left text-sm" data-testid="backup-files">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-2 pr-3 font-medium">Taken</th>
                <th className="py-2 pr-3 font-medium">Result</th>
                <th className="py-2 pr-3 font-medium">Copies</th>
                <th className="py-2 pr-3 font-medium">Kept as</th>
                <th className="py-2 pr-3 font-medium">Size</th>
                <th className="py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const badge = row.run ? (BACKUP_STATUS_BADGE[row.run.status] ?? { label: row.run.status, variant: "outline" as const }) : null;
                const open = selected === row.name;
                return (
                  <Fragment key={row.name}>
                    <tr className="border-t border-border align-top" data-testid="saved-backup">
                      <td className="py-2 pr-3 whitespace-nowrap tabular-nums">
                        {formatDisplayDate(row.takenAt)} <span className="text-muted-foreground">{time(row.takenAt)}</span>
                        <span className="block text-xs text-muted-foreground">
                          {row.run?.trigger === "REQUESTED" ? `Asked for${row.run.requestedBy ? ` by ${row.run.requestedBy}` : ""}` : "Nightly"}
                        </span>
                      </td>
                      <td data-label="Result" className="py-2 pr-3">{badge ? <Badge variant={badge.variant}>{badge.label}</Badge> : <span className="text-muted-foreground">Saved</span>}</td>
                      <td data-label="Copies" className="py-2 pr-3 text-xs">
                        {row.run ? (
                          <>
                            <span className="block">USB: {copyStateLabel(row.run.usbState)}</span>
                            <span className="block">Network: {copyStateLabel(row.run.networkState)}</span>
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td data-label="Kept as" className="py-2 pr-3">{row.tiers.map((tier) => TIER_LABEL[tier]).join(", ")}</td>
                      <td data-label="Size" className="py-2 pr-3 tabular-nums">{size(row.bytes)}</td>
                      <td data-label="Actions" className="py-2">
                        {verifyHref ? null : (
                          <div className="flex justify-end gap-2">
                            <a
                              href={`/settings/backups/download/${encodeURIComponent(row.name)}`}
                              download={row.name}
                              onClick={() => openPassphrase(row.name)}
                              className={buttonVariants({ size: "sm", variant: "outline" })}
                              data-testid="backup-download"
                            >
                              <Download />
                              Download
                            </a>
                            {restoreBusy ? null : (
                              <Button
                                type="button"
                                size="sm"
                                variant={open ? "secondary" : "outline"}
                                aria-expanded={open}
                                onClick={() => setSelected(open ? null : row.name)}
                                data-testid="saved-backup-restore"
                              >
                                <History />
                                Restore
                              </Button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                    {open && !verifyHref && !restoreBusy ? (
                      <tr>
                        <td colSpan={6} className="pb-4">
                          <form action={request} className="space-y-4 rounded-lg border border-destructive/30 bg-muted/30 p-4" data-testid="restore-form">
                            <p className="text-sm font-medium">
                              Restore the backup taken {formatDisplayDate(row.takenAt)} at {time(row.takenAt)}
                            </p>
                            <input type="hidden" name="saved" value={row.name} />
                            <RestoreConfirmFields organizationName={organizationName} requesting={requesting} />
                            <Button type="button" variant="ghost" size="sm" className="ml-2" onClick={() => setSelected(null)}>
                              Cancel
                            </Button>
                          </form>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <p className="max-w-prose text-xs text-muted-foreground">
          Backups stay encrypted, on the server and when downloaded; opening or restoring one needs the backup passphrase, shown when you
          download. Keep it in a password manager, apart from the files. Downloads, restores and passphrase views are recorded in the audit
          trail.
        </p>
        {verifyHref ? null : (
          <Button type="button" variant="ghost" size="sm" onClick={() => openPassphrase(null)} data-testid="backup-passphrase-show">
            <KeyRound />
            Show passphrase
          </Button>
        )}
      </div>
      {passphraseFor ? (
        <BackupPassphraseDialog
          key={passphraseFor.key}
          backupName={passphraseFor.name}
          open
          onOpenChange={(next) => {
            if (!next) setPassphraseFor(null);
          }}
        />
      ) : null}
    </section>
  );
}
