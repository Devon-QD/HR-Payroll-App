/**
 * Settings → Backups → Restore from a backup: rules shared by the upload
 * route, the request action and the page. The restore itself is done on the
 * server by deploy/backup/hr-restore.sh (picked up by hr-backup-poll.sh).
 */

/** Each upload request carries at most this much (the proxy buffers up to 10 MB). */
export const RESTORE_CHUNK_BYTES = 8 * 1024 * 1024;
/** Largest backup accepted (the nightly bundles are a few MB today). */
export const RESTORE_MAX_BYTES = 20 * 1024 * 1024 * 1024;
/** Header the page sends with every upload request (a cross-site form can't). */
export const RESTORE_UPLOAD_HEADER = "x-restore-upload";

const UPLOAD_ID = /^[a-f0-9]{32}$/;

export function isRestoreUploadId(value: string | null | undefined): value is string {
  return typeof value === "string" && UPLOAD_ID.test(value);
}

/** File name in the restore volume; the server helper accepts only this shape. */
export function restoreUploadFileName(id: string): string {
  if (!isRestoreUploadId(id)) throw new Error("Something went wrong opening this upload. Refresh the page and try again.");
  return `${id}.tar.gpg`;
}

/**
 * A GPG symmetric bundle starts with a "symmetric-key encrypted session key"
 * packet (tag 3): old format 0x8c–0x8f, new format 0xc3.
 */
export function looksLikeGpgBundle(firstBytes: Uint8Array): boolean {
  const first = firstBytes[0];
  return first !== undefined && ((first >= 0x8c && first <= 0x8f) || first === 0xc3);
}

/** The admin types the organisation's name to confirm (case and spaces don't matter). */
export function restoreConfirmationMatches(typed: string, organizationName: string): boolean {
  const norm = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
  return norm(organizationName).length > 0 && norm(typed) === norm(organizationName);
}

/** Next offset is valid only when it continues the file exactly. */
export function chunkFits(offset: number, currentSize: number, chunkBytes: number): boolean {
  return (
    Number.isSafeInteger(offset) &&
    offset === currentSize &&
    chunkBytes > 0 &&
    chunkBytes <= RESTORE_CHUNK_BYTES &&
    offset + chunkBytes <= RESTORE_MAX_BYTES
  );
}

export type RestoreRunView = {
  id: string;
  status: "REQUESTED" | "RUNNING" | "OK" | "PARTIAL" | "FAILED";
  requestedAt: string;
  finishedAt: string | null;
  detail: string | null;
  stage: string | null;
  progress: number | null;
};

/** Plain words for the page while a restore is waiting or running. */
export function restoreProgressLabel(run: RestoreRunView): string {
  switch (run.status) {
    case "REQUESTED":
      return "Waiting for the server to start (within 5 minutes).";
    case "RUNNING":
      return run.detail ?? "Restoring…";
    case "OK":
      return run.detail ?? "Restored.";
    case "PARTIAL":
      return run.detail ?? "Restored with warnings.";
    default:
      return run.detail ?? "The restore did not finish. Nothing was changed.";
  }
}

/**
 * A restore of a backup saved on the server names it for the server's helper
 * as "saved:<tier>/<bundle name>"; hr-restore.sh accepts only this shape.
 */
export function savedRestoreName(tier: "daily" | "weekly" | "monthly", name: string): string {
  if (!/^hr-payroll-\d{8}T\d{6}Z\.tar\.gpg$/.test(name)) throw new Error("Not a backup name.");
  return `saved:${tier}/${name}`;
}
