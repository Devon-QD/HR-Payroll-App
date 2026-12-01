# Backups and restore drills

Two scripts protect the production stack (`turhc-connect-postgres`, `turhc-connect-app`, volume `turhc-connect-data`). Both are **read-only against production**.

| Script | What it does | Schedule (host cron, UTC) |
|---|---|---|
| `hr-backup.sh` | Takes a `pg_dump` (custom format), archives uploads through a read-only mount, and saves the app's environment, a manifest of checksums and reference row counts. It encrypts the bundle (GPG AES-256), checks it decrypts, then applies retention. | `0 6 * * *` = 02:00 Trinidad |
| `hr-restore-drill.sh` | Restores the newest bundle into throwaway `hr-drill-*` containers on an internal network with no outbound access. It compares row and file counts, checks bank numbers decrypt with the backed-up key, and starts the app with email and jobs off to check health and migrations. Then it removes everything and writes a report. | `0 7 1 * *` = monthly, 1st at 03:00 Trinidad |

Cron runs the installed copies in `~/.local/lib/hr-backup/`. After changing the scripts here, reinstall them:

```bash
install -m 700 deploy/backup/hr-backup.sh deploy/backup/hr-restore-drill.sh ~/.local/lib/hr-backup/
```

## Files

- `~/backups/hr-payroll/{daily,weekly,monthly}/hr-payroll-<UTC>.tar.gpg` (+ `.sha256`)
  - Retention is 14 daily, 8 weekly (Sundays) and 12 monthly (the 1st).
  - Weekly and monthly copies are hard links, so they take no extra space.
  - Pruning only removes `hr-payroll-*.tar.gpg` files inside those three folders. Other files in `~/backups` are never touched.
- `~/backups/hr-payroll/last-status.json` holds the latest result. Logs are in `backup.log` and `drill.log`, and both scripts also write to syslog (tags `hr-backup` and `hr-restore-drill`).
- `~/backups/hr-payroll/drills/drill-<UTC>.md` holds each drill's evidence: timings and counts only.
- `~/.config/hr-backup/passphrase` (mode 600) is the encryption passphrase. **Keep a copy off this server** (for example in a password manager), or the backups can't be opened if the server is lost.
- `~/.config/hr-backup/backup.env` holds optional settings, for example `OFFSITE_TARGET="user@nas:/path"` for an rsync copy off the server.

## Restoring for real

Restoring into production replaces live data, so it needs a separate approval. To inspect a bundle first:

```bash
gpg --pinentry-mode loopback --passphrase-file ~/.config/hr-backup/passphrase -d BUNDLE.tar.gpg | tar -xf - -C /some/empty/dir
```

The bundle contains:
- `db.dump`, for `pg_restore`
- `uploads.tgz`, which goes back into the uploads volume
- `app-env.json`, the stack environment, including the bank encryption key
- `counts.txt`, `info.txt` and `manifest.sha256`
