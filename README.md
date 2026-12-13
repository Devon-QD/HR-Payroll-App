# Q-NXUS

HR, payroll, and administration platform for Tobago Urban and Rural Housing Corporation (TURHC).

Remote: https://github.com/Devon-QD/HR-Payroll-App

## Clone and run

```bash
git clone https://github.com/Devon-QD/HR-Payroll-App.git
cd HR-Payroll-App
npm install
cp .env.example .env
# Edit .env — set DATABASE_URL and AUTH_SECRET (min 16 chars). Keep .env local; never commit it.
npx prisma migrate deploy
npx prisma generate
npm run seed:access   # optional: access roles
npx tsx prisma/seed.ts   # new, empty database only: creates the first sign-in
npm run dev
```

Open [http://localhost:3100](http://localhost:3100). Default admin (new installs only): user name `administrator`; password `Password123456`, unless `INITIAL_ADMIN_PASSWORD` (12+ characters) is set in your `.env` before the seed. First sign-in forces a password change and then asks for your organisation's name; re-running the seed never recreates it or changes existing data. New employees get an emailed set-password link (needs `APP_BASE_URL` + SMTP); there is no shared default employee password.

### Production (Ubuntu / Portainer)

Docker + Portainer Git deploy for **http://10.1.1.40:3002** (isolated from Project Management on :3001): see **[PORTAINER_DEPLOYMENT.md](./PORTAINER_DEPLOYMENT.md)**. Use `.env.production.example` for stack secrets — never commit real values.

### Checks

```bash
npm run typecheck
npm test
npm run build
```

### Payslip ZIP download (individual PDFs)

Batch “Download ZIP · individual PDFs” on a posted pay run uses Playwright Chromium to render each payslip print page. After `npm install`, install the browser once:

```bash
npx playwright install chromium
```

## Background jobs (ops)

Jobs cover email delivery, correspondence ack reminders, contract expiry, vacation forfeiture, and retention archives.

| Mode | How |
|------|-----|
| On demand | `npm run jobs:run` |
| In-process (15 min) | `ENABLE_BACKGROUND_JOBS=true` in `.env` (see `instrumentation.ts`) |
| External cron | Leave `ENABLE_BACKGROUND_JOBS` unset/false and schedule `npm run jobs:run` |

Single-job scripts also exist (`notify:vacation-forfeiture`, `archive:correspondence-retention`, etc.).

## Contributing

`main` is protected: use a feature branch and open a pull request (force-push and direct pushes to `main` are blocked for admins too).

## Smoke QA

Automated spine (activate, leave overrides/rebuild, payroll sync, forfeiture queue):

```bash
npx tsx scripts/smoke-hr-contract-spine.ts
# expects SMOKE_OK
```

Manual UI check after migrate/seed:

1. Sign in as admin
2. Create/activate a contract with vacation off for a short-term person
3. People → Leave → Balances → adjust vacation/sick entitlements
4. People → Leave → Workflow → confirm forfeiture recipients + email toggle
5. Activate a contract and confirm payroll readiness notification or auto-complete when ready

More domain notes live under `docs/`.
