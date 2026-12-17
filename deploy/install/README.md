# Installing the app for a new organisation

Each organisation gets its **own install**: its own database, uploads, virus
scanner, HTTPS address and encryption keys. Nothing is shared between installs,
so one organisation can never see another's people or payroll. Several installs
can run on one server, each on its own ports.

The existing TURHC install (`docker-compose.production.yml`) is separate and is
not affected by anything here.

## What a new install starts with

- Every table, empty: no employees, payroll, assets or messages.
- Trinidad and Tobago statutory tables (PAYE, NIS, Health Surcharge, gratuity
  policy), the standard roles and permissions, leave types, allowance
  categories, local banks, and default settings.
- One organisation with no name yet, and one sign-in:

  | User name | Password |
  |---|---|
  | `administrator` | `Password123456` |

  The first sign-in must set a new password, then name the organisation.

Payroll rules are built for Trinidad and Tobago. Organisations elsewhere would
need different statutory tables.

## Requirements

- A Linux server with Docker and Portainer (or `docker compose`), about 4 GB of
  free memory for the stack and more while it builds.
- Outbound internet for the first build and for virus-definition updates.
- `openssl` on the server.

## Steps

1. **Prepare the install** on the server that will run it, from a copy of this
   repository:

   ```bash
   deploy/install/new-install.sh acme 10.0.0.5
   ```

   - `acme`: a short id for the organisation (lowercase letters, digits, dashes).
   - `10.0.0.5`: the server's IP address or DNS name, as people will type it.
   - For a second install on the same server, add ports:
     `deploy/install/new-install.sh beta 10.0.0.5 8443 8080`. Avoid ports
     already in use (Portainer itself uses 9443 and 9000).

   This writes `~/hr-installs/acme/`:

   | File | What it is |
   |---|---|
   | `stack.env` | Settings and fresh secrets for this install only |
   | `tls/server.crt`, `tls/server.key` | Its HTTPS certificate |
   | `tls/ca.crt` | The certificate to trust on the organisation's devices |
   | `ca/ca.key` | The certificate authority's private key: keep it private |

   It never overwrites an existing folder.

2. **Create the stack in Portainer:** Stacks → Add stack.
   - Name: `hr-acme`.
   - Build method: Repository. Use this repository, reference
     `refs/heads/deploy/ubuntu-portainer` (the released version), compose path
     `docker-compose.install.yml`.
   - Environment variables → **Load variables from .env file** →
     `~/hr-installs/acme/stack.env`.
   - Deploy.

   Without Portainer:

   ```bash
   docker compose -f docker-compose.install.yml --env-file ~/hr-installs/acme/stack.env up -d --build
   ```

3. **Wait for the first start.** The build takes several minutes. Then the app
   creates its tables and defaults; the app log shows
   `[first-run] New install ready`. The virus scanner needs a few more minutes
   to download its definitions, and uploads wait for it.

4. **Trust the certificate** on the organisation's PCs and phones: install
   `tls/ca.crt` as a trusted root (Windows: double-click → Install Certificate →
   Local Machine → Trusted Root Certification Authorities). Until then browsers
   show a warning.

5. **Sign in** at the address `new-install.sh` printed (e.g. `https://10.0.0.5`)
   as `administrator` with the password `Password123456`.
   1. Set a new password.
   2. Enter the organisation's name (and an optional short name).
   3. Set up two-step verification when asked.
   4. In Settings → Users & Access → Users, change the administrator's sign-in to a real email
      address, and upload the organisation's logo in Settings → Organization → Appearance.

## Updates

Every install built from `deploy/ubuntu-portainer` gets the same releases.
Database changes apply on start and only ever add to the data.

**From the app:** Settings → Updates → **Check for updates**, then **Install**.
Nothing needs setting up: the stack's `helper` service does it. A system
administrator (with a recent two-step check, when that is switched on) presses
Install, and within a minute the helper:
1. backs up the install, and stops if that fails;
2. waits until the server has about 4 GB of free memory;
3. downloads the release from GitHub (`deploy/ubuntu-portainer`) into its own
   volume and builds it, while the app keeps running;
4. restarts the app and the HTTPS entry point on the new version, and waits
   until it answers;
5. removes earlier versions' images, then restarts itself on its new version.

Settings → Updates shows each step. When the server can't start yet (short of
memory, Docker Hub's download limit, GitHub out of reach), the request waits and
is tried again by itself for 3 hours. A build that fails leaves the running
version in place. The helper's log is `update.log` in the stack's `backups`
volume.

**Installs made before v0.169.0** have a helper that can't do this yet. Update
those once by hand (below); from then on Install works from the app.

**By hand:** open the install's stack in Portainer and choose **Pull and redeploy**.

## Backups

Nothing to set up. The stack's `helper` service makes an encrypted backup every
night at 02:00 Trinidad time (`BACKUP_HOUR_UTC` changes the hour) and carries
out what is asked for in **Settings → Backups**: Back up now, Test, Download and
Restore. Backups are kept in the stack's `backups` volume, on this server, so
also switch on a network folder in Settings → Backups, or download copies. (A
USB drive needs the server's own scripts; see `deploy/backup/README.md`.)

**The backup passphrase** opens the backups. It is in
`~/hr-installs/<id>/backup-passphrase` (and `BACKUP_PASSPHRASE` in `stack.env`).
Keep a copy of `~/hr-installs/<id>/` off the server: without the passphrase,
that install's backups can't be opened by anyone. If `stack.env` has no
`BACKUP_PASSPHRASE` (made by an older version), the helper makes one; read it with:

```bash
docker exec hr-acme-helper-1 cat /state/passphrase
```

The helper uses the server's Docker socket, because a restore has to stop and
start the app and an update builds and starts the new version. It has no ports, and the app itself has no access to the socket.

The same helper installs updates (Updates, above).

## Restoring a backup into a new install

A backup holds **all** of an install's data: people, contracts, leave, payroll
and payslips, assets, messages, documents and photos, sign-ins and roles, and
everything set in Settings. It does not carry what belongs to the server: the
address and HTTPS certificate, the backup passphrase, and mail server details
that were typed into the stack's environment instead of Settings.

Two ways:

- **From the app** (the usual way):
  1. Install normally (Steps above), at the same version as the old install or newer.
  2. Sign in as `administrator`, set a password, name the organisation and set
     up two-step verification.
  3. **Settings → Backups → Restore from a file**: choose the
     `hr-payroll-….tar.gpg` file, type the **old** install's backup passphrase
     and the organisation's name.
  4. A window shows each step and the percentage. It carries on by itself while
     the app restarts.
  5. Sign in with a user name and password **from the backup**. The new
     install's `administrator` account is replaced along with everything else.
  6. Check people, payroll and documents, then press **Resume jobs and email**
     in Settings → Backups.

  The new install's own data is backed up first, and is put back if anything
  fails. Encrypted details are converted to the new install's keys.
- **From the server**, as below. This keeps the old install's keys.

Use this to move the app to another server, or to rebuild it after a failure.
It takes a backup bundle (`hr-payroll-<stamp>.tar.gpg`) and builds a new
install that holds all of the backup's data: people, payroll, documents,
assets, sign-ins and settings.

1. **Get the bundle onto the server.** Either:
   - download it in **Settings → Backups → Download a backup**, then copy it over; or
   - use the old server's `~/backups/hr-payroll/daily/`, or the USB drive or
     network share.

   You also need the **backup passphrase** (`~/.config/hr-backup/passphrase` on
   the old server). Without it, the bundle can't be opened.

2. **Restore** from a copy of this repository on the new server, at the same
   version as the old server or newer:

   ```bash
   deploy/install/restore-install.sh ~/hr-payroll-20261209T060000Z.tar.gpg turhc2 10.0.0.5
   ```

   Ports work the same as for `new-install.sh`. The script:
   - reads the passphrase from `~/.config/hr-backup/passphrase`, or asks you for it;
   - checks every file's checksum;
   - refuses a backup from a newer version than this code;
   - writes `~/hr-installs/turhc2/` with the backup's encryption keys, so bank
     details, two-step setups and messages still open;
   - restores the database and the uploaded files into the new install's
     volumes;
   - compares the row and file counts with the backup.

   It only ever writes into a **new** install. It stops if that install's
   folder or volumes already exist, and it never touches another install.

3. **Deploy the stack** `hr-turhc2` as in step 2 of "Steps" above, with
   `~/hr-installs/turhc2/stack.env`. The app applies any newer database
   changes when it starts.

4. **Trust the certificate.** Install `~/hr-installs/turhc2/tls/ca.crt` on the
   PCs that will use the new address.

5. **Sign in with an account from the backup.** Passwords and authenticator
   apps work as before. No first-run administrator is created.

6. **Check the install, then switch jobs on.** It starts with background jobs
   off (`ENABLE_BACKGROUND_JOBS=false`), so no reminders run and no queued
   emails are sent. Check people, payroll, documents and bank details. Then
   set `ENABLE_BACKGROUND_JOBS=true` in the stack and redeploy.

If the restore stops part-way, it prints what to remove before you try again.

`stack.env` holds the same keys as the old install. Keep `~/hr-installs/turhc2/`
as private as the old server's settings.

## Safety notes

- First-start setup only runs on an empty database (or while the only
  organisation is still unnamed). It never changes an install that is in use.
  To turn it off entirely, set `FIRST_RUN_SETUP=false`.
- The first password is the same on every new install, so anyone who can reach
  the address could use it. Sign in and change it as soon as the install is
  up, before sharing the address. An `INITIAL_ADMIN_PASSWORD` line in an older
  `stack.env` is ignored and can be deleted.
- Never copy `stack.env` from one organisation to another.
