# Releasing to production

**Golden rules**
- Production only ever runs a **tagged commit on `deploy/ubuntu-portainer`**.
- Every release goes through **staging first**.
- Every release has **your explicit approval**.
- **No release may overwrite or delete existing data.** Migrations are additive only. Any change to existing rows needs its own approval.

## Branches

| Branch | Purpose |
|---|---|
| `feature/*`, `fix/*` | Day-to-day work, one topic each |
| `feature/tt-paye-phases` | Integration branch; feature branches merge here |
| `release/<name>` | A release candidate, cut from integration (or from a feature branch for an urgent statutory fix) |
| `deploy/ubuntu-portainer` | **What Portainer builds.** Fast-forwarded to an approved, tagged release. Never committed to directly. |

**Hotfix:** cut `fix/<name>` from the current release tag, then staging → tag → deploy as below. Afterwards merge it back into the integration branch.

## Release checklist

1. **Prepare**
   - Version bump in `package.json` and the root of `package-lock.json`.
   - Write `release.json` at the repo root: `{"tag": "vX.Y.Z"}`. Portainer builds have no `.git`, so the app shows this tag as its build identifier.
   - Release notes: what changed, migrations (must be additive), new environment variables, manual steps, rollback. The **What's in it** section is what users see in Settings → What's new, so write it for them.
   - Add the `vX.Y.Z (candidate)` row to the release log below, then `npm run changelog` (regenerates `src/modules/admin/data/changelog.generated.json`; `npm test` fails while it is stale).
2. **Verify in code**
   - `npm test`, `npm run typecheck` and `npm run lint` pass.
   - The migration list is reviewed for anything other than `CREATE` / `ADD COLUMN … DEFAULT` / `INSERT … WHERE NOT EXISTS`.
3. **Verify on staging**
   - Build the candidate image through the host guard (one build at a time, memory check, logged): `~/.local/lib/host-guard/safe-build.sh -- -t turhc-connect-app:staging .` (see deploy/host-guard/README.md). Never run a plain `docker build` on this server.
   - Refresh staging: `deploy/staging/refresh-staging.sh` (fresh anonymised copy; migrations run on start).
   - `deploy/staging/run-e2e.sh`: all critical-path tests pass.
   - For payroll or statutory changes: replay a recent period on the restored copy and compare with the posted payslips.
4. **Back up** production: `~/.local/lib/hr-backup/hr-backup.sh` (the result appears in `~/backups/hr-payroll/last-status.json`).
5. **Approve.** The product owner approves the release notes.
6. **Tag and publish**
   - `git tag -a vX.Y.Z -m "…"`
   - Push the tag and fast-forward `deploy/ubuntu-portainer` to it: `git push origin <tag>^{commit}:deploy/ubuntu-portainer`
7. **Deploy.** In Portainer, stack **hr-app** → **Pull and redeploy**.
8. **Smoke test**
   - `/api/health` shows the new version and commit.
   - Sign in, open a pay run and the ACH preview, and check one payslip PDF.
9. **Record.** Turn the candidate row in the release log below into the deployed entry, then `npm run changelog` again.

## Rollback

- **Application only** (no migration in the release): redeploy the previous tag by fast-forwarding `deploy/ubuntu-portainer` back to it.
  - This needs `--force-with-lease`, and only with your approval.
  - Alternatively, set the Portainer stack to the previous image.
- **The release ran migrations:** they are additive, so the previous version keeps working alongside them. Roll back the application as above.
- **Restore from backup:** only with your approval, since it replaces data entered after the backup. Use the encrypted bundle and the steps in `deploy/backup/README.md`. Do a restore drill first.

## Release log

| Version | Date | Commit | Notes |
|---|---|---|---|
| v0.8.1 | 2026-12-01 | `bd2a2a8` | NIS 2026/2027 verified against NIBTT; guard for periods straddling a rate change; Class Z version in payslip snapshots; encrypted nightly backups. No migrations. Signed off by the administrator. **Deployed 2026-12-01 ~16:20 UTC** (stack hr-app). Note: a first redeploy at 15:30 left the database stopped because of a leftover container from the old `turhc-connect` project; database restarted, old container removed, redeployed cleanly. |
| v0.9.0 (candidate) | 2026-12-01 | `release/v0.9.0` | UI foundations, MFA, no admin bypass, board payroll-only, backups to USB, staging. 3 additive migrations. **Not deployed:** waiting for v0.8.1 and approval. See docs/releases/v0.9.0.md. Shipped as part of v0.10.0. |
| v0.10.0 | 2026-12-01 | `bb9d37e` | Includes v0.9.0 (MFA, no admin bypass, board payroll-only, UI foundations), plus the modern look, shared list pages, the role catalogue (approval-gated, not yet applied) and payroll settings. 5 additive migrations applied; 19 employees intact. Backup taken first (local only; USB not yet connected). **Deployed 2026-12-01 ~19:10 UTC.** The first deploy lacked the MFA key (the compose file didn't pass it through: fixed in bb9d37e, and the Portainer variable needed saving and then redeploying); the key was confirmed in the app at 19:17 UTC. |
| v0.10.1 | 2026-12-01 | `482cdc4` | Position sync grants Supervisor (same rights as Leave Approver); the unused custom admin role is retirable. Unblocks the role clean-up. No migrations. Backup taken first. **Deployed 2026-12-01 ~20:00 UTC**; MFA key confirmed, 19 employees and 24 role assignments unchanged. |
| v0.11.0 | 2026-12-01 | `f49769a` | Leave workflow engine (shadow mode), inbox, announcements, record page v2 with profile photos, Next.js 16.4.6. 3 additive migrations applied; 19 employees, 7 pay runs and 31 role assignments intact; MFA key confirmed. Backup taken first (local only). **Deployed 2026-12-01 ~23:00 UTC.** |
| v0.11.1 (candidate, shipped in v0.12.0) | 2026-12-01 | `release/v0.11.0` | HTTPS through the edge proxy; `:3002` and `http://` redirect. No migrations. Needs the office CA on PCs and two Portainer variables. See docs/releases/v0.11.1.md and deploy/tls/README.md. |
| v0.12.0 | 2026-12-02 | `fe16c1d` | HTTPS live at https://10.1.1.40 (edge proxy; :3002 and http redirect; TLS 1.2+; cert verified against the office CA). Help desk; direct messages shipped OFF. 2 additive migrations applied; 19 employees, 7 pay runs, 67 payslips, 31 role grants intact; MFA key confirmed. Backup taken first (local only). Host build lock held during Portainer's build. **Deployed 2026-12-02 ~01:40 UTC.** Open items: MESSAGES_ENCRYPTION_KEY did not reach the app (Messages stays unavailable until it does); the edge container reports "unhealthy" because it inherits the app's port-3000 healthcheck (cosmetic). |
| v0.12.1 (candidate, shipped in v0.13.0) | 2026-12-02 | `release/v0.12.0` | Edge container gets its own healthcheck (HTTPS through the proxy to /api/health) instead of the app's port-3000 one. Compose only; no migrations. See docs/releases/v0.12.1.md. |
| v0.13.0 | 2026-12-02 | `8076eb5` | Delete/withdraw (announcements, help desk, messages), live chat and per-item counts, bigger bell, record pages round 4, edge healthcheck. No migrations; 19 employees, 7 pay runs, 67 payslips intact (32 active role grants; one added since v0.12.0 through the app). Edge container now healthy. MFA key confirmed; MESSAGES_ENCRYPTION_KEY still not reaching the app (Messages stays unavailable). Backup taken first (local only); build lock held during Portainer's build. **Deployed 2026-12-02 ~03:21 UTC.** |
| v0.14.0 | 2026-12-02 | `7ca1c44` | Unified Messages, Board members payroll-only, HTTPS edge keep-alive fix. No migrations; 19 employees, 7 pay runs, 67 payslips, 32 role grants, 2 help requests intact; MFA and messages keys confirmed; edge healthy. Backup taken first (local only); build lock held during Portainer's build. **Deployed 2026-12-02 ~05:23 UTC.** Board logins: the 6 accounts were deactivated (isActive=false, DISABLED, audited) on owner approval at ~05:33 UTC; the 8 Board employees and payroll profiles are unchanged. |
| v0.15.0 | 2026-12-02 | `1f28c43` | Notifications To do tab replaces Inbox, no pop-up for the open chat, Messages opens newest, archive/bulk delete; area colours + high-res scaling; account menu restyle and What's new; Board members can hold assets. One additive migration (core.user_archives, new table only; applied on start, 0 rows). 19 employees, 7 pay runs, 67 payslips, 32 active role grants intact; 3 help requests (one added through the app since v0.14.0). MFA and messages keys set; app, edge and database healthy. Backup taken first (local only, USB missing); build lock held during Portainer's build. **Deployed 2026-12-02 ~10:50 UTC.** |
| v0.16.0 | 2026-12-02 | `7c2d8ee` | My leave fill meters; Who's Out calendar with spanning leave bars; list search bars without Search button (Filters / Saved views in ⋯); Messages views behind ⋯; floating cards and nav; nav panel takes the area colour; v0.15.0 notes shipped. No migrations. 19 employees, 7 pay runs, 67 payslips, 32 active role grants, 3 help requests intact; 3 archive rows (added through the app since v0.15.0). MFA and messages keys set; app, edge and database healthy. Staging: one intermittent ERR_TOO_MANY_RETRIES on the ACH preview in the first full run, clean on re-run. Backup taken first (local only, USB missing); build lock held during Portainer's build. **Deployed 2026-12-02 ~12:10 UTC.** |
| v0.17.0 | 2026-12-02 | `38b272c` | "Get ready for 2027" checklist with draft 2027 tax profiles (additive; none started yet in production); Messages survive an undecryptable conversation; staging drops copied DMs; edge connection-problem logging. No migrations. 19 employees, 7 pay runs, 67 payslips, 3 help requests, 15 tax profiles (2026) intact; 33 active role grants (one added through the app since v0.16.0). MFA and messages keys set; app, edge and database healthy. Edge log shows TLS 'certificate unknown' from a client without the office CA. Backup taken first (local only, USB missing); build lock held during Portainer's build. **Deployed 2026-12-02 ~13:35 UTC.** |
| v0.18.0 | 2026-12-02 | `57b7603` | A4 payslips (Letter-safe) on one shared layout; Download PDF / ZIP fixed (internal render origin, reachable: 200); Asset Officer Assets-only with holder page; navigation follows page access. Migration 20261206090000 applied: ASSET_OFFICER no longer has people.directory.view (no other change). 19 employees, 7 pay runs, 67 payslips, 33 active role grants, 3 help requests, 15 tax profiles intact. MFA and messages keys set; app, edge and database healthy. Backup taken first (local only, USB missing); build lock held during Portainer's build. **Deployed 2026-12-02 ~15:03 UTC.** |
| v0.19.0 | 2026-12-02 | `eef8720` | Leave approval notice states days deducted and days left (after HR verification); away cover (alternate, else next up the org chart) when the engine decides routing; read-only `check:leave-routing`. No migrations. Production routing check: 44 routes, 40 identical, 4 explained (GM fallback), 0 unexplained; leave routing still SHADOW (owner to switch). 19 employees, 7 pay runs, 67 payslips, 33 active role grants, 3 help requests, 15 tax profiles intact. MFA and messages keys set; app, edge and database healthy. Backup taken first (local only, USB missing); build lock held during Portainer's build. **Deployed 2026-12-02 ~19:23 UTC.** |
| v0.20.0 | 2026-12-02 | `8a39a00` | Record tabs keep the header (body-only transition, tab loading cue, Payroll tab under the People record); My Profile keeps the HR colour on every tab; either party deletes a request from their own side (confidential included; open requests of the requester are withdrawn). Migration 20261207090000 applied (core.user_deleted_items, empty). 19 employees, 7 pay runs, 67 payslips, 33 active role grants, 3 help requests intact; tax profiles 15 (2026) intact + 19 draft 2027 profiles started by the owner after deploy. Leave routing still SHADOW. MFA and messages keys set; app, edge and database healthy. Backup taken first (local only, USB missing); build lock held during Portainer's build. **Deployed 2026-12-02 ~20:41 UTC.** |
| v0.21.0 | 2026-12-02 | `f5de587` | Payroll hub header stays (body-only transition, nav loading cue); away cover job for waiting leave steps (alternate, else next up; engine-routed only); History shows training, qualifications, certificates, finished appraisals; routing-mode script; opt-in payroll year-end trial. No migrations. Leave routing AUTHORITATIVE (switched 2 Dec ~20:51 UTC, audited). 19 employees, 7 pay runs, 67 payslips, 33 active role grants, 3 help requests, 34 tax profiles (15 for 2026 + 19 draft 2027) intact; 2027 PAYE / Health Surcharge versions not yet entered. MFA and messages keys set; app, edge and database healthy. Backup taken first (local only, USB missing); build lock held during Portainer's build. **Deployed 2026-12-02 ~21:18 UTC.** |
| v0.21.1 | 2026-12-02 | `cb130aa` | Pay run tabs keep the band (page transition keyed on the pay run; body-only transition and tab loading cue). No migrations. 19 employees, 7 pay runs, 67 payslips, 33 active role grants, 3 help requests, 34 tax profiles intact; leave routing AUTHORITATIVE. MFA and messages keys set; app, edge and database healthy. Backup taken first (local only, USB missing); build lock held during Portainer's build. **Deployed 2026-12-02 ~21:53 UTC.** |
| v0.22.0 | 2026-12-03 | `1010e6f` | Settings → About → What's new: changelog built from the release notes, running version marked. No migrations. 19 employees, 7 pay runs, 67 payslips, 33 active role grants, 3 help requests, 34 tax profiles intact; leave routing AUTHORITATIVE. MFA and messages keys set; app, edge and database healthy. Backup taken first (local only, USB missing); build lock held during Portainer's build. **Deployed 2026-12-03 ~00:53 UTC.** |
| v0.23.0 | 2026-12-03 | `6bfa24a` | Fluent 2 redesign (tokens, Light/Dark/Match system themes, calmer shell, controls); sidebar highlights the current page; asset and job description forms default to today's Trinidad date. No migrations. Staging 61 + 3 + 8 (Board sign-in skipped). 19 employees, 7 pay runs, 67 payslips, 33 active role grants, 3 help requests, 34 tax profiles intact; leave routing AUTHORITATIVE. MFA and messages keys set; app, edge and database healthy. Backup taken first (local only, USB missing); build lock held during Portainer's build. **Deployed 2026-12-03 ~01:27 UTC.** |
| v0.23.1 | 2026-12-03 | `5e95940` | ACH / PDF download redirects stay on the browser's address (step-up verify was sent to 0.0.0.0:3000); ACH stale-file check compares each file line with its allocation, so manual payees no longer cancel files (PAY-000019's November file stays INVALIDATED as a record; owner to regenerate); pay run review flags PAYE/NIS/HS start, stop or jump; sidebar account row shows the name only. No migrations. Staging 61 + 3 + 8. 19 employees, 7 pay runs, 67 payslips, 33 active role grants, 3 help requests, 34 tax profiles intact; leave routing AUTHORITATIVE. MFA and messages keys set; app, edge and database healthy. Backup taken first (local only, USB missing); build lock held during Portainer's build. **Deployed 2026-12-03 ~02:17 UTC.** |
| v0.24.0 (candidate) | 2026-12-03 | — | Employee change requests (contacts direct; personal details to HR; bank to payroll after 3 working days); field tiers on the record; access review; drafts approved by a second person for new people and assets; notes with attachments; ClamAV upload scanning (new clamav container); logo; compact layout; Organisation overview / Board pack; Download my data. Migrations: 3 additive (employee_change_requests, record_drafts, record_comments). |
