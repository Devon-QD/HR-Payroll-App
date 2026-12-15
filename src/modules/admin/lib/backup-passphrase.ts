/**
 * The backup passphrase as the app may show it: the file's text with the
 * trailing newline removed. Empty, oversized or multi-line contents are not a
 * passphrase the backup scripts would use, so nothing is shown.
 */
export function cleanBackupPassphrase(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.replace(/\r?\n$/, "");
  if (!value || value.length > 1024 || /[\r\n]/.test(value)) return null;
  return value;
}
