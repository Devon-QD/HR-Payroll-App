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
  | `administrator` | the `INITIAL_ADMIN_PASSWORD` value in this install's `stack.env` |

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
   as `administrator` with the `INITIAL_ADMIN_PASSWORD` value from `stack.env`.
   1. Set a new password.
   2. Enter the organisation's name (and an optional short name).
   3. Set up two-step verification when asked.
   4. In Settings → Users & Access → Users, change the administrator's sign-in to a real email
      address, and upload the organisation's logo in Settings → Organization → Appearance.

## Updates

Every install built from `deploy/ubuntu-portainer` gets the same releases.
After a release, open each install's stack in Portainer and choose **Pull and
redeploy**. Database changes apply on start and only ever add to the data.

## Backups

Each install needs its own backups of its database volume
(`hr-<id>_pgdata`) **and** of `~/hr-installs/<id>/`. The encryption keys in
`stack.env` are required to read bank details and messages from a backup; a
database backup without them is unreadable. The TURHC backup script does not
cover new installs.

## Safety notes

- First-start setup only runs on an empty database (or while the only
  organisation is still unnamed). It never changes an install that is in use.
  To turn it off entirely, set `FIRST_RUN_SETUP=false`.
- The first password is unique to the install (`INITIAL_ADMIN_PASSWORD` in
  `stack.env`; if that line is missing, a random one is printed once in the
  app log). Sign in and change it as soon as the install is up, before
  sharing the address.
- Never copy `stack.env` from one organisation to another.
