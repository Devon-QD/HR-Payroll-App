# Backup download & restore — plan

Status: **B1 + B2 built on branch `claude/backup-restore`, not released** · 2026-12-09

## Goal

An administrator can take all of the app's data — every record, every uploaded file,
the user accounts and the keys — and load it into a clean install later, to move the app
to another server or rebuild it after a failure.

## Built on the existing backup system

The app already had (since v0.44.0) a nightly backup on the server
(`deploy/backup/hr-backup.sh`, 02:00 Trinidad):

- `pg_dump` of the whole database, a tar of the uploads volume, and the app's
  environment (including its encryption keys), checksummed and GPG-encrypted with the
  backup passphrase.
- 14 daily, 8 weekly and 12 monthly copies, plus copies to a USB drive and/or a network
  share chosen in **Settings → Backups**.
- A monthly restore drill into throwaway containers.

So this work adds the two missing pieces instead of a second backup system.

## Decisions (2026-12-09)

1. **System administrators only.**
2. **MFA step-up kept:** downloads need an authenticator code from the last 15 minutes.
3. **No extra password to download.** The bundle itself stays encrypted with the
   existing backup passphrase, because it carries the encryption keys; the passphrase
   is only needed to restore.
4. **Off-site location is the administrator's choice:** download to the local device,
   or the existing USB / network-share copies.
5. **Build on the existing system** (owner's choice over a separate in-app backup).
6. **Restore runs on the server**, into a new install only. The app can't set its own
   encryption keys or replace the database it's running on.

## B1 — Download (Settings → Backups → Download a backup)

- Lists every bundle in `daily/`, `weekly/` and `monthly/`, one row per backup.
- `GET /settings/backups/download/<name>`: system admins only, recent MFA, name must
  match `hr-payroll-<stamp>.tar.gpg` (no paths), streams the file, audits
  `EXPORT BackupFile`.
- Production stack mounts only the three bundle folders read-only at `/app/backups`;
  `hr-backup.sh` makes them `755` and bundles `644` (uid 1001 must read them). Logs,
  locks and the passphrase stay private.
- Installs without the mount show "backups can't be downloaded here".

## B2 — Restore into a new install (`deploy/install/restore-install.sh`)

1. Decrypts and checks every checksum.
2. Refuses a backup newer than the code (its last migration must exist).
3. Runs `new-install.sh` with the backup's keys (`AUTH_SECRET`, bank, MFA, messages,
   SMTP, optional previous-messages and backup keys), `FIRST_RUN_SETUP=false`,
   `ENABLE_BACKGROUND_JOBS=false`.
4. Starts only the new database, `pg_restore --single-transaction`, restores uploads into
   the new uploads volume, compares row and file counts, stops the database.
5. The admin deploys the stack, signs in with a backup account, checks, then turns
   background jobs on.

Refuses if the install folder, its volumes or containers already exist.

## Later

- Nightly backups for new installs (the TURHC script covers only TURHC).
- Anonymised copies for demos/tests (staging already has `deploy/staging/anonymize.sql`).
