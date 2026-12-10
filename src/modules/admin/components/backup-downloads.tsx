import Link from "next/link";
import { Download, ShieldCheck } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { formatDisplayDate } from "@/src/lib/format";
import type { BackupFilesListing } from "@/src/modules/admin/data/backup-files";

function size(bytes: number) {
  return bytes > 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

function time(iso: string) {
  return new Date(iso).toLocaleTimeString("en-TT", { hour: "2-digit", minute: "2-digit", timeZone: "America/Port_of_Spain" });
}

const TIER_LABEL = { daily: "Daily", weekly: "Weekly", monthly: "Monthly" } as const;

/**
 * Settings → Backups → Download a backup (system administrators only).
 * `verifyHref` is set when the two-step check is older than 15 minutes.
 */
export function BackupDownloads({ listing, verifyHref }: { listing: BackupFilesListing; verifyHref: string | null }) {
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-5" data-testid="backup-downloads">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-heading">Download a backup</h2>
        <p className="text-sm text-muted-foreground">
          Save a complete copy (every record, every uploaded file and the app&apos;s keys) to this computer, a USB stick or a network drive. To move the app to a new server, restore it there with the install script (see the restore guide in deploy/install/README.md).
        </p>
      </div>

      {!listing.available ? (
        <p className="text-sm text-muted-foreground" data-testid="backup-downloads-unavailable">
          The server&apos;s backup folder isn&apos;t connected to the app on this install, so backups can&apos;t be downloaded here.
        </p>
      ) : listing.files.length === 0 ? (
        <p className="text-sm text-muted-foreground">No backups on the server yet. The nightly backup at 02:00 makes the first one.</p>
      ) : (
        <>
          {verifyHref ? (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/40 p-3 text-sm" data-testid="backup-downloads-verify">
              <ShieldCheck className="size-4 text-muted-foreground" aria-hidden />
              <span>Downloading a backup needs a code from your authenticator app first.</span>
              <Link href={verifyHref} className={buttonVariants({ size: "sm", variant: "outline" })}>
                Verify it&apos;s you
              </Link>
            </div>
          ) : null}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm" data-testid="backup-files">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3 font-medium">Taken</th>
                  <th className="py-2 pr-3 font-medium">Kept as</th>
                  <th className="py-2 pr-3 font-medium">Size</th>
                  <th className="py-2 font-medium">
                    <span className="sr-only">Download</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {listing.files.map((file) => (
                  <tr key={file.name} className="border-t border-border align-middle">
                    <td className="py-2 pr-3 whitespace-nowrap tabular-nums">
                      {formatDisplayDate(file.takenAt)} <span className="text-muted-foreground">{time(file.takenAt)}</span>
                    </td>
                    <td className="py-2 pr-3">{file.tiers.map((tier) => TIER_LABEL[tier]).join(", ")}</td>
                    <td className="py-2 pr-3 tabular-nums">{size(file.bytes)}</td>
                    <td className="py-2 text-right">
                      {verifyHref ? null : (
                        <a
                          href={`/settings/backups/download/${encodeURIComponent(file.name)}`}
                          download={file.name}
                          className={buttonVariants({ size: "sm", variant: "outline" })}
                          data-testid="backup-download"
                        >
                          <Download />
                          Download
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <p className="border-t border-border pt-3 text-xs text-muted-foreground">
        Downloads stay encrypted. Opening or restoring one needs the backup passphrase, which is kept on the server and not in the app. Keep a copy of the passphrase somewhere safe away from the server. Each download is recorded in the audit trail.
      </p>
    </section>
  );
}
