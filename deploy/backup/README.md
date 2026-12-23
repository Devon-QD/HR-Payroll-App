# Backups and restore drills

> Installs made with `docker-compose.install.yml` run these scripts in their own
> `helper` service and need none of the setup below (see `deploy/install/README.md`).

Two scripts protect the production stack (`turhc-connect-postgres`, `turhc-connect-app`, volume `turhc-connect-data`). Both are **read-only against production**.

| Script | What it does | Schedule (host cron, UTC) |
|---|---|---|
| `hr-backup.sh` | Takes a `pg_dump` (custom format), archives uploads through a read-only mount, and saves the app's environment, a manifest of checksums and reference row counts. It encrypts the bundle (GPG AES-256), checks it decrypts, then applies retention. | `0 6 * * *` = 02:00 Trinidad |
| `hr-restore-drill.sh` | Restores the newest bundle into throwaway `hr-drill-*` containers on an internal network with no outbound access. It compares row and file counts, checks bank numbers decrypt with the backed-up key, and starts the app with email and jobs off to check health and migrations. Then it removes everything and writes a report. | `0 7 1 * *` = monthly, 1st at 03:00 Trinidad |
| `hr-backup-check.sh` | Morning check: alerts the administrators if no backup is newer than 26 h, or if the last attempt failed | `0 12 * * *` = 08:00 Trinidad |

Cron runs the installed copies in `~/.local/lib/hr-backup/`. After changing the scripts here, reinstall them:

```bash
install -m 700 deploy/backup/hr-backup.sh deploy/backup/hr-restore-drill.sh deploy/backup/hr-backup-check.sh deploy/backup/hr-backup-poll.sh deploy/backup/hr-restore.sh deploy/backup/hr-update.sh deploy/backup/hr-image-clean.sh ~/.local/lib/hr-backup/
install -m 600 deploy/backup/hr-backup-lib.sh deploy/backup/decrypt-share-password.mjs deploy/backup/rekey-restored.mjs ~/.local/lib/hr-backup/
```

## Install an update from the app

**Settings → Updates → Install** leaves a request that `hr-backup-poll.sh` picks up within 5 minutes and hands to `hr-update.sh`:
1. It checks that the version asked for is still the released one.
2. It makes a normal backup, and stops if that fails.
3. It waits for enough free memory (`UPDATE_MIN_MEM_MIB`, default 4096) and for any other build on the server to finish.
4. It starts the update, and waits for the app to report the new version.
5. It runs `hr-image-clean.sh`, which keeps only the running version on disk: earlier HR app images are removed and Docker's build cache is trimmed to `CLEAN_CACHE_KEEP` (default `10gb`, `off` to leave it). Images in use, newer builds, other apps' images, data and backups are kept. To go back to an earlier version, build it again from its tag. Run it with `--dry-run` to see what would go.

Installs made with `docker-compose.install.yml` need none of this: their `helper` service runs `hr-update.sh` itself (`UPDATE_REPO` + `UPDATE_PROJECT`, set by `helper/helper.sh`) and then restarts itself on the new version.

For a server's own cron (the TURHC production stack), set one of these in `backup.env`. Until one is set, the page shows the steps to do it by hand.
- `UPDATE_WEBHOOK_FILE`: a file (mode 600) holding the Portainer stack's webhook address. The app never sees it.
- `UPDATE_REPO` and `UPDATE_STACK_ENV`: a folder for the script's own copy of the code, and the install's `stack.env`, for an install without Portainer. `new-install.sh` writes these.

The log is `update.log` in `BACKUP_ROOT`. A build that fails leaves the running version in place.

## Off-server copies: USB (required) and NAS (optional)

After the local backup is verified, it is copied to:

- **USB drive.** Label the drive **`HRBACKUP`**; ext4 is preferred, exFAT also works.
  - Each night the script finds the drive by label, mounts it with `udisksctl` (no sudo), copies the bundle into `HRBACKUP/hr-payroll/{daily,weekly,monthly}`, checks its checksum, applies the same retention, then unmounts it so it is safe to unplug.
  - If the drive is missing, the backup still completes locally and the administrators get an in-app alert: "Backup USB drive not connected" (once a day).
  - Because the bundles are encrypted, a lost drive does not expose data. The passphrase is **not** stored on the drive.
  - If `udisksctl` isn't allowed to mount from cron (common on headless servers), mount the drive permanently once (needs sudo, done by an administrator), then set `USB_BACKUP_PATH="/mnt/hr-usb"` in `backup.env`:
    ```bash
    sudo mkdir -p /mnt/hr-usb && echo 'LABEL=HRBACKUP /mnt/hr-usb auto nofail,noatime,uid=1000,gid=1000 0 2' | sudo tee -a /etc/fstab && sudo mount -a
    ```
- **NAS (optional).** Set `NAS_TARGET` to a mounted folder (copied and verified like the USB) or an rsync target such as `user@nas:/volume1/hr-backups`.

## Settings → Backups (v0.44.0)

From v0.44.0 the off-server copies are chosen in the app: **Settings → Backups**.
- **USB drive:** on or off, and the drive's label. Off means no copy and no "drive not connected" alert.
- **Network folder (Windows share / NAS):** the shared folder (`\\nas\backups`), a folder inside it, a user name, the password (stored encrypted in the app, never in a file on the server) and an optional domain.
  - Copies go through the small `hr-backup-smb:1` helper image (Alpine + `smbclient`). The server needs no mounts, sudo or packages.
  - Each copy is read back and its checksum checked. Retention matches the server's, and only this script's own `hr-payroll-*.tar.gpg` files are ever pruned.
- **Test drive and share** and **Back up now** are picked up by `hr-backup-poll.sh` within 5 minutes.
- Every run, nightly or requested, is listed on the page from `core.backup_runs`.
- Settings saved in the app win over `backup.env`. Until they are saved, `backup.env` behaves as before.

One-time server setup for v0.44.0 (needs the owner's approval):

```bash
~/.local/lib/host-guard/safe-build.sh -- -q -t hr-backup-smb:1 deploy/backup/smb
install -m 700 deploy/backup/hr-backup.sh deploy/backup/hr-backup-check.sh deploy/backup/hr-restore-drill.sh deploy/backup/hr-backup-poll.sh ~/.local/lib/hr-backup/
install -m 600 deploy/backup/hr-backup-lib.sh deploy/backup/decrypt-share-password.mjs ~/.local/lib/hr-backup/
( crontab -l; echo '*/5 * * * * /home/devon/.local/lib/hr-backup/hr-backup-poll.sh >> /home/devon/backups/hr-payroll/poll.log 2>&1' ) | crontab -
```

## Download a backup from the app

**Settings → Backups → Download a backup** lists every bundle kept on the server (daily, weekly and monthly) and downloads one to the administrator's computer, a USB stick or a network drive.
- **System administrators only.** Each download needs a two-step verification code from the last 15 minutes, and is recorded in the audit trail as `EXPORT BackupFile`.
- **Downloads stay encrypted.** You need the backup passphrase to open or restore one. It is never put in the download: pressing **Download** also opens a window with the passphrase (hidden until asked for, with Copy), and **Show passphrase** under Saved backups opens it on its own. System administrators only, after a recent two-step check; every view is in the audit trail.
- **How the app gets the passphrase:** `hr-backup-poll.sh` (every 5 minutes) copies `PASSPHRASE_FILE` into the app's `/app/backup-secret` volume (`turhc-connect-backup-secret`; `backup-secret` on installs), owned by the app's user, mode 400, through stdin and only when it changed. That volume is not in the backups. Until the first poll after the app starts, the window says the server hasn't shared it yet.
- **How the app reads the files:** the production stack mounts only `daily/`, `weekly/` and `monthly/` into the app, read-only, at `/app/backups` (`BACKUP_FILES_DIR`). The logs, locks and passphrase file are never mounted (the app gets its own copy of the passphrase, above).
- **Permissions:** the app runs as uid 1001, so `hr-backup.sh` makes the three folders `755` and each bundle (and its `.sha256`) `644`. The root folder stays `700`.
- **Restoring a downloaded bundle** on a new server: see "Restoring a backup into a new install" in `deploy/install/README.md`.

One-time server setup for this release (needs the owner's approval):

```bash
install -m 700 deploy/backup/hr-backup.sh ~/.local/lib/hr-backup/
chmod 755 ~/backups/hr-payroll/daily ~/backups/hr-payroll/weekly ~/backups/hr-payroll/monthly
find ~/backups/hr-payroll/daily ~/backups/hr-payroll/weekly ~/backups/hr-payroll/monthly -maxdepth 1 -type f -name 'hr-payroll-*.tar.gpg*' -exec chmod 644 {} +
```

After that, redeploy the stack so the app gets the new mounts.

## Restore from a backup (in the app)

**Settings → Backups → Saved backups** lists every backup kept on the server once, with its result, where copies went, and **Download** and **Restore**. Restore on a saved backup asks for the passphrase and the organisation's name; the request names the file as `saved:<tier>/<name>` and `hr-restore.sh` reads it from `BACKUP_ROOT` (nothing is uploaded; the app's mount stays read-only). Tests, restores and unfinished backups are under **Other activity**.

**Restore from a file** (a bundle from another install, a USB drive or a computer). For system administrators, with a two-step code from the last 15 minutes:
1. Choose a bundle (`hr-payroll-<stamp>.tar.gpg`). It uploads in 8 MB pieces into the `turhc-connect-restore` volume (`/app/restore-incoming`).
2. Type the backup passphrase, and type the organisation's name to confirm.
3. `hr-backup-poll.sh` starts `hr-restore.sh` within 5 minutes. The page shows each step.

What `hr-restore.sh` does:
- It clears the encrypted passphrase from the database as soon as it reads it.
- It decrypts the bundle and checks every checksum.
- It refuses a backup newer than the running app.
- It takes a normal backup of the **current** data first. If that fails, it stops.
- It loads the backup into `<db>_restoring` while the app keeps running, and compares row counts. It unpacks the files into `.restore-new` in the uploads volume.
- It stops the app, then:
  - renames the live database to `<db>_pre_restore_<stamp>` (kept until you drop it) and the restored one into its place;
  - swaps the files;
  - runs the image's `--migrate-only`;
  - converts encrypted fields with `rekey-restored.mjs` if the backup's keys differ (bank numbers, NIS/BIR/ID numbers, two-step secrets, message keys, SMTP and share passwords; recovery codes can't be converted);
  - signs everyone out;
  - pauses jobs and email (`core.operation_holds`);
  - records the result, starts the app and checks its health.
- If anything fails after the app stops, it puts back the previous database and files and restarts the app.
- The nightly backup skips while a restore is running.
- Log: `~/backups/hr-payroll/restore.log`.

After checking the restored data, press **Resume jobs and email** on the page. Queued emails that were waiting in the backup then go out.

One-time server setup (v0.89.0):

```bash
install -m 700 deploy/backup/hr-backup.sh deploy/backup/hr-backup-poll.sh deploy/backup/hr-restore.sh ~/.local/lib/hr-backup/
install -m 600 deploy/backup/rekey-restored.mjs ~/.local/lib/hr-backup/
```

To free the space of an old pre-restore database once you're sure: `docker exec turhc-connect-postgres dropdb -U turhc_connect turhc_connect_pre_restore_<stamp>`.

## Alerts

- Problems are posted as in-app notifications to every active System / Super Administrator: backup failed, USB missing, USB or NAS copy failed, no recent backup.
- Each alert is sent at most once per day per issue. The scripts only **add** notification rows; they never change or delete data.
- Email delivery of these alerts will follow once production SMTP is configured.

## Files

- `~/backups/hr-payroll/{daily,weekly,monthly}/hr-payroll-<UTC>.tar.gpg` (+ `.sha256`)
  - Retention goes by date, not by number of files: the last backup of each of 14 days, 8 Sundays (`weekly/`) and 12 months (`monthly/`, made on the 1st). `daily/` also keeps the newest 14, so several releases in one day never push older days out. `KEEP_DAILY`, `KEEP_WEEKLY`, `KEEP_MONTHLY` and `KEEP_RECENT` in `backup.env` change this.
  - Weekly and monthly copies are hard links, so they take no extra space.
  - Pruning only removes `hr-payroll-*.tar.gpg` files inside those three folders. Other files in `~/backups` are never touched.
- `~/backups/hr-payroll/last-status.json` holds the latest result. Logs are in `backup.log` and `drill.log`, and both scripts also write to syslog (tags `hr-backup` and `hr-restore-drill`).
- `~/backups/hr-payroll/drills/drill-<UTC>.md` holds each drill's evidence: timings and counts only.
- `~/.config/hr-backup/passphrase` (mode 600) is the encryption passphrase. **Keep a copy off this server** (for example in a password manager), or the backups can't be opened if the server is lost.
- `~/.config/hr-backup/backup.env` holds optional settings, for example `OFFSITE_TARGET="user@nas:/path"` for an rsync copy off the server.

## Restoring for real

To move the app to a new server, or rebuild it after a failure, restore into a **new install** with `deploy/install/restore-install.sh`. The steps are in `deploy/install/README.md`. Restoring over a running install is not supported.

Restoring into production replaces live data, so it needs a separate approval. To inspect a bundle first:

```bash
gpg --pinentry-mode loopback --passphrase-file ~/.config/hr-backup/passphrase -d BUNDLE.tar.gpg | tar -xf - -C /some/empty/dir
```

The bundle contains:
- `db.dump`, for `pg_restore`
- `uploads.tgz`, which goes back into the uploads volume
- `app-env.json`, the stack environment, including the bank encryption key
- `counts.txt`, `info.txt` and `manifest.sha256`
