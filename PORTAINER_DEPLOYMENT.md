# TURHC Connect — Portainer / Ubuntu Docker deployment

Production-compatible Docker stack for **TURHC Connect** (Q-NXUS / HR-Payroll App) on the Ubuntu testing host, independently of the Project Management stack.

| Item | Value |
|------|--------|
| App URL | **http://10.1.1.40:3002** |
| Host port | **3002** (maps to container `3000`) |
| Compose file | `docker-compose.production.yml` |
| Dockerfile | `Dockerfile` (repo root) |
| Env template | `.env.production.example` |
| Branch (recommended) | `deploy/ubuntu-portainer` |
| Git remote | `https://github.com/Devon-QD/HR-Payroll-App.git` |

## Coexistence with Project Management (do not touch)

| | Project Management | TURHC Connect |
|--|--------------------|---------------|
| Host port | **3001** | **3002** |
| Containers | `pm-tu-app`, `pm-tu-postgres` | `turhc-connect-app`, `turhc-connect-postgres` |
| Volumes | `pm-tu-pgdata`, `pm-tu-data` | `turhc-connect-pgdata`, `turhc-connect-data` |
| Network | PM stack network | `turhc-connect-net` |

**Never** stop, remove, recreate, rename, or share networks/volumes with `pm-tu-*`. Deploy TURHC Connect as a **separate** Portainer stack.

---

## Architecture notes

- **Runtime:** Next.js 16 (`output: "standalone"`), Node 22 bookworm-slim, **`linux/amd64`** (pinned in Dockerfile `FROM --platform` + compose `platform`). Build runs on the Ubuntu host via Portainer Git — not Mac-compiled artefacts.
- **Database:** PostgreSQL 16 via Prisma (schemas: `core`, `hr`, `payroll`, `notifications`, `audit`, `assets`). DB is **not** published to the host.
- **Files:** Uploads/ACH/exports under `/app/uploads` → volume `turhc-connect-data`.
- **Auth:** Custom signed cookies (`AUTH_SECRET`). Not NextAuth. For HTTP LAN, `AUTH_COOKIE_SECURE=false`.
- **Jobs:** Optional in-process scheduler (`ENABLE_BACKGROUND_JOBS=true`) with Postgres advisory lock — safe with one worker.
- **Payslip PDF ZIP:** Playwright Chromium inside the app image (`PLAYWRIGHT_DOCKER=true`, `shm_size: 256mb`).
- **Migrations:** Entrypoint runs `prisma migrate deploy` under `flock` on the uploads volume once per start.

---

## Portainer CE — exact Git deploy settings

Portainer CE on the Ubuntu host: **https://10.1.1.40:9443**

1. **Stacks → Add stack → Repository**
2. **Name:** `turhc-connect` (must not collide with PM stack name)
3. **Build method:** Repository
4. **Repository URL:** `https://github.com/Devon-QD/HR-Payroll-App.git`
5. **Repository reference:** `refs/heads/deploy/ubuntu-portainer` (or the deploy branch you push)
6. **Compose path:** `docker-compose.production.yml`
7. **Authentication:** GitHub credentials / deploy key if the repo is private
8. **Environment variables:** paste from `.env.production.example` with **real secrets** filled in (Portainer stack env — not committed)
9. **Skip TLS verification:** leave default unless your Git host requires otherwise
10. Deploy the stack

Compose already sets:

- `container_name` / volume / network names with `turhc-connect-*`
- `pull_policy: build` for the app image (`turhc-connect-app:local`) so Portainer builds locally instead of pulling a Hub tag
- `restart: unless-stopped`
- healthchecks on Postgres + app
- resource limits suitable for a shared ~16 CPU / 16 GB host

### After first deploy

1. Confirm containers: `turhc-connect-app`, `turhc-connect-postgres` are healthy.
2. Open **http://10.1.1.40:3002/api/health** → `{"status":"ok","db":"up",...}`.
3. Seed access roles (optional but recommended for empty DB) from a **one-off** Node container on `turhc-connect-net` (runtime image is migrate/app-focused; seeds need the full repo + `tsx`):

```bash
# From a checkout of this repo on the Ubuntu host:
docker run --rm --network turhc-connect-net \
  -e DATABASE_URL="postgresql://turhc_connect:PASSWORD@turhc-connect-postgres:5432/turhc_connect" \
  -e DATABASE_SSL_ALLOW_INSECURE=true \
  -e AUTH_SECRET="same-as-stack" \
  -v "$(pwd)":/work -w /work node:22-bookworm-slim \
  bash -lc "npm ci && npx prisma generate && npx tsx prisma/seed-access-roles.ts"

# Full demo org/admin seed — only on empty/test DBs:
# ... same command ending with: npx tsx prisma/seed.ts
```

Default admin on a new install (after `prisma/seed.ts` on an empty database): user name `administrator`; the password is the `INITIAL_ADMIN_PASSWORD` environment value (12+ characters) or, if that is not set, a random one printed once in the seed output. First sign-in forces a password change, then asks for the organisation's name. Re-running the seed never creates it again or changes existing data.

---

## Generate secrets on Ubuntu (do not commit)

Run on the server (or any secure machine), then paste into Portainer env:

```bash
# AUTH_SECRET (session signing)
openssl rand -base64 48

# BANK_ACCOUNT_ENCRYPTION_KEY (required in production)
openssl rand -base64 48

# Optional SMTP_ENCRYPTION_KEY
openssl rand -base64 48

# POSTGRES_PASSWORD — use hex so DATABASE_URL needs no URL-encoding
openssl rand -hex 32
```

Store these in Portainer / a password manager only. Rotate bank encryption only with a re-encrypt plan (`scripts/migrate-encrypt-bank-accounts.ts`).

---

## Environment reference

See **`.env.production.example`** for every key. Critical production values:

| Variable | Required | Notes |
|----------|----------|--------|
| `APP_BASE_URL` | yes | `http://10.1.1.40:3002` |
| `POSTGRES_PASSWORD` | yes | URL-safe hex recommended |
| `AUTH_SECRET` | yes | min 16 chars |
| `AUTH_COOKIE_SECURE` | yes on HTTP | `false` for this LAN URL |
| `BANK_ACCOUNT_ENCRYPTION_KEY` | yes | min 16 chars |
| `DATABASE_SSL_ALLOW_INSECURE` | set by compose | `true` for internal Postgres |
| `ENABLE_BACKGROUND_JOBS` | recommended | `true` for single-worker schedule |

Compose builds `DATABASE_URL` pointing at service hostname `postgres` on the internal network.

---

## Data persistence

| Data | Volume | Path in container |
|------|--------|-------------------|
| PostgreSQL | `turhc-connect-pgdata` | `/var/lib/postgresql/data` |
| Uploads, ACH files, attachments | `turhc-connect-data` | `/app/uploads` |

Survives container restart, image rebuild, and Portainer Git redeploy **as long as volumes are not deleted**.

---

## Migrate / seed

### Automatic (every app start)

Entrypoint waits for Postgres, then:

```text
flock uploads/.migrate.lock → prisma migrate deploy → node server.js
```

Single worker + flock prevents concurrent migrate races.

### Manual migrate

```bash
docker exec -it turhc-connect-app ./node_modules/.bin/prisma migrate deploy
```

### Seed (empty database)

Prefer `seed-access-roles` then create users via UI, or full `prisma/seed.ts` on disposable test DBs only.

---

## Migrating data from Mac (dev) → Ubuntu (Portainer)

Do this **after** the Portainer stack is healthy on **http://10.1.1.40:3002**. Transfer only a DB dump + uploads tarball — never Mac `node_modules`, `.next`, or compiled binaries. Keep `pm-tu-*` untouched.

### A. Database (Mac → Ubuntu)

On the **Mac** (source `DATABASE_URL` in local `.env`):

```bash
# Custom-format dump (schemas included)
pg_dump "$DATABASE_URL" -Fc -f turhc-connect-$(date +%Y%m%d).dump
scp turhc-connect-YYYYMMDD.dump user@10.1.1.40:~/
```

On **Ubuntu**, restore into the TURHC Postgres container (**replaces DB contents**):

```bash
docker cp ~/turhc-connect-YYYYMMDD.dump turhc-connect-postgres:/tmp/restore.dump

docker exec -it turhc-connect-postgres \
  pg_restore -U turhc_connect -d turhc_connect --clean --if-exists --no-owner --role=turhc_connect \
  /tmp/restore.dump
```

Keep `AUTH_SECRET` / `BANK_ACCOUNT_ENCRYPTION_KEY` **identical** to the Mac source if existing sessions / encrypted bank numbers must decrypt. Prefer rotating the session secret after cutover; the bank key must match ciphertext or re-encrypt (`scripts/migrate-encrypt-bank-accounts.ts`).

### B. Documents / uploads (Mac → Ubuntu)

On the **Mac**, archive the local `uploads/` tree (employee files, ACH exports, etc.):

```bash
tar -czf turhc-uploads-$(date +%Y%m%d).tgz -C /path/to/q-nxus uploads
scp turhc-uploads-YYYYMMDD.tgz user@10.1.1.40:~/
```

On **Ubuntu**, extract into the named volume (not into the Git checkout):

```bash
docker run --rm \
  -v turhc-connect-data:/data \
  -v "$HOME":/backup \
  alpine sh -c "cd /data && tar -xzf /backup/turhc-uploads-YYYYMMDD.tgz --strip-components=1"
```

Confirm files under the volume and open an employee attachment in the UI. Then `docker restart turhc-connect-app` if needed and re-check `/api/health`.

---

## Backup / restore

### Backup

```bash
# Database
docker exec turhc-connect-postgres \
  pg_dump -U turhc_connect -d turhc_connect -Fc \
  > turhc-connect-db-$(date +%Y%m%d).dump

# Uploads volume
docker run --rm \
  -v turhc-connect-data:/data \
  -v "$(pwd)":/backup \
  alpine tar -czf /backup/turhc-connect-uploads-$(date +%Y%m%d).tgz -C /data .
```

Store backups off-box. Do not commit dumps to Git.

### Restore

1. Stop **only** the TURHC app container (leave PM alone):  
   `docker stop turhc-connect-app`
2. Restore DB with `pg_restore` (see migration section).
3. Restore uploads tar into `turhc-connect-data`.
4. `docker start turhc-connect-app` and hit `/api/health`.

---

## Local smoke test (isolated; does not touch pm-tu-*)

From the repo root (Docker required):

```bash
# Use a unique project name and optional alternate host port if 3002 is busy
export POSTGRES_PASSWORD="$(openssl rand -hex 32)"
export AUTH_SECRET="$(openssl rand -base64 48)"
export BANK_ACCOUNT_ENCRYPTION_KEY="$(openssl rand -base64 48)"
export APP_BASE_URL="http://127.0.0.1:3002"
export AUTH_COOKIE_SECURE=false

docker compose -p turhc-connect-test \
  -f docker-compose.production.yml \
  up -d --build
```

Checks:

```bash
curl -fsS http://127.0.0.1:3002/api/health
docker compose -p turhc-connect-test -f docker-compose.production.yml ps
# Restart persistence
docker compose -p turhc-connect-test -f docker-compose.production.yml restart app
curl -fsS http://127.0.0.1:3002/api/health
```

Tear down **test** stack only (never use these names against PM):

```bash
docker compose -p turhc-connect-test -f docker-compose.production.yml down
# Add -v only if you intend to destroy turhc-connect-* volumes created by this project name.
```

If port 3002 is occupied, temporarily change the host mapping in an override file (do not commit machine-specific overrides with secrets).

---

## Testing checklist (verify on Ubuntu)

| Area | How to verify |
|------|----------------|
| Health | `GET /api/health` → ok |
| Auth / session | Login over **http://** with `AUTH_COOKIE_SECURE=false` |
| RBAC | Admin vs employee routes |
| Modules | People, Payroll, Assets, Admin navigation |
| DB R/W | Create/edit employee; survives restart |
| Uploads | Upload + download employee file; survives restart/rebuild |
| Notifications / jobs | With `ENABLE_BACKGROUND_JOBS=true`, queue/process or wait for interval |
| Reports / exports | XLSX export; payslip PDF ZIP (Chromium) |
| Persistence | Restart + Portainer redeploy without `-v` |
| Concurrent ops | Keep **one** app replica |
| Resources | `docker stats turhc-connect-app turhc-connect-postgres` |
| PM untouched | `docker ps` still shows `pm-tu-app` / `pm-tu-postgres` on :3001 |

---

## Migration note (fresh empty databases)

Folder `prisma/migrations/20260719165000_lifecycle_case_enrichment` must run **after** `20260719160000_hr_contract_file_spine` (it ALTERs onboarding/offboarding case tables created there). Older checkouts named that enrichment migration `20260719140000_*`, which fails on empty DBs. If you already have a failed `_prisma_migrations` row for the old name, drop the TURHC volumes (not `pm-tu-*`) and redeploy, or `prisma migrate resolve` appropriately.

---

## Known limitations / blockers

1. **HTTP only on :3002** — session cookies require `AUTH_COOKIE_SECURE=false`. Prefer TLS (reverse proxy) before internet exposure; then set `APP_BASE_URL=https://...` and `AUTH_COOKIE_SECURE=true`.
2. **Internal DB without TLS** — `DATABASE_SSL_ALLOW_INSECURE=true` is required for Docker-bridge Postgres. Acceptable on a private host network; not a substitute for encrypting traffic off-host.
3. **Single worker** — do not scale `app` replicas until upload locking, PDF browser singleton, and job scheduler are validated for multi-process.
4. **Seed tooling** — full seed scripts need a one-off Node container with the repo mounted; migrate runs in-image.
5. **Playwright / Chromium** — image is larger; payslip ZIP needs `shm_size` (set in compose). First PDF after idle may be slower while Chromium starts.
6. **Portainer Git credentials** — private repo needs a deploy key or PAT in Portainer; never store PATs in the compose file.
7. **Interrupted first migrate** — if the app crashes mid-`prisma migrate deploy`, Prisma may record `P3009` (failed migration). On an **empty** test DB only: recreate `turhc-connect-pgdata` (never delete `pm-tu-*`). On a DB with real data: use `prisma migrate resolve` after fixing the SQL.
8. **Ubuntu `10.1.1.40` E2E** — validate auth/RBAC/uploads/reports on the server after Portainer deploy; local agent smoke covers build/migrate/health/login/restart only.
9. **Do not delete volumes** named `pm-tu-*` or stop PM containers when troubleshooting TURHC Connect.

---

## File map

| Path | Purpose |
|------|---------|
| `Dockerfile` | Multi-stage production image |
| `docker-compose.production.yml` | Portainer stack definition |
| `.env.production.example` | Env/secrets template (no secrets) |
| `.dockerignore` | Lean build context |
| `deploy/docker-entrypoint.sh` | Wait DB → migrate-once → start |
| `deploy/wait-for-db.mjs` | Postgres readiness probe |
| `app/api/health/route.ts` | Health/readiness JSON |
| `PORTAINER_DEPLOYMENT.md` | This document |

Local development continues to use `npm run dev` on port **3100** and `.env.example` — no production compose required for day-to-day work.
