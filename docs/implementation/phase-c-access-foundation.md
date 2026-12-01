# Phase C — access foundation (bypass removal, MFA, board = payroll only)

Covers HR Rebuild roadmap Phase C items 1, 4 and 6 (risks R-05, R-06, R-24, R-26).

## 1. No silent administrator bypass (R-05)

- `can` / `canAny` (server `getUserCapabilities`, client `AuthProvider`) and the
  pure helpers in `src/modules/auth/lib/capability-check.ts` read RolePermission
  grants only. `SYSTEM_ADMINISTRATOR` gets its access through explicit grants
  (`npm run seed:access`, plus migration `20261201130000_system_admin_explicit_grants`).
- `isSystemAdmin` is still exposed as a role flag for identity rules (privilege
  ceiling, demo-data reset, admin-only settings links). It no longer grants
  permissions.
- `findUsersWithPermission` no longer adds every system administrator to
  notification pools; it uses grants too.
- Workflow steps (leave approval and acknowledgement) can be acted on by:
  - the **assigned** person;
  - the **pool** for an unassigned step (HR confirmation → `leave.manage`, or the
    pipeline step's configured capability);
  - otherwise an **override**: needs `leave.manage` *and* a written reason
    (≥ 10 characters). It writes its own `AuditEvent` (`action = OVERRIDE`) with
    the reason and the original assignee. The UI shows a required
    "Override reason" field.
- `src/modules/auth/lib/admin-grants-complete.test.ts` fails if code checks a
  permission that the seed catalog (`prisma/access-catalog.ts`) doesn't define.

## 2. Two-step verification (R-06)

Authenticator app (TOTP, RFC 6238, ±1 step) + 10 single-use recovery codes. No SMS/email codes.

- **Required** for roles with admin, HR, payroll/accounts, finance or audit
  powers (`MFA_REQUIRED_ROLE_CODES` plus any `payroll.*`, `identity.*`,
  `administration.*`, `audit.*`, `people.manage`, `contracts.manage`,
  `leave.manage` permission). Optional for everyone else.
- **Sign-in:** a correct password for an enrolled user issues a 5-minute signed
  challenge cookie (`qnxus_mfa_challenge`, path `/login`); no session exists
  until `/login/mfa` accepts a code. Attempts are rate-limited per user.
- **Grace:** a required user without MFA is sent to `/account/security?prompt=1`
  at each sign-in. The grace clock starts at the first prompt
  (`users.mfaGraceStartedAt`); after `MFA_ENROLMENT_GRACE_DAYS` (default 7) their
  privileged permissions are withheld (self-service only) until they enrol.
- **Enrolment:** `/account/security` (QR via `qrcode`). Confirming signs the user
  out on other devices. Also in the command palette ("Security & two-step
  verification").
- **Step-up (MFA within 15 minutes, `requireRecentMfa`)** before:
  - pay-run approval (`approveDraftPayRun`) and ACH batch approval
    (`approvePayRunPaymentBatch`);
  - bank-detail changes (payroll profile save when destinations actually
    change, payment-instruction import, deactivating an instruction);
  - role/permission changes (assign/revoke role, save/delete/duplicate role);
  - unmasking bank numbers: the bank-file downloads (`bank-export`,
    `bank-export-xlsx`, `ach-export?batchId=`, batch `download`,
    `fcb-worksheet`) redirect to `/account/security/verify?next=…`.
  The app has no ID-number unmask screen yet; apply `requireRecentMfa` when the
  field-access tiers (Phase C, §2.2) add one.
- **Admin reset:** Administration → Access → user → "Reset two-step
  verification". Needs `administration.manage` or `identity.user.update`, the
  privilege ceiling, a reason, and the admin's own step-up. Revokes the factor
  and codes, signs the user out everywhere, audited as `MFA_RESET`. Factors and
  codes are revoked, never deleted.
- Audit actions: `LOGIN_MFA_CHALLENGE`, `LOGIN` (with method), `LOGIN_FAILED`
  (`mfa_*`), `MFA_ENROLLED`, `MFA_STEP_UP`, `MFA_STEP_UP_FAILED`,
  `MFA_RECOVERY_CODES_REGENERATED`, `MFA_RESET`.

## 3. Board = payroll only (R-24, R-26)

- `src/modules/hr/lib/hr-managed-workforce.ts` (`hrManagedEmployeeWhere`) excludes
  `workforceCategory = BOARD` from: leave accrual, carry-forward, balance
  creation and rebuild, leave-cycle realignment, probation / appraisal /
  contract-expiry / vacation-forfeiture reminders, the leave workspace queues
  and counts, leave balances search, the leave balance roster report, and
  dashboard HR counts. Leave requests for board members are refused. Existing
  board leave rows stay in the database and are ignored.
- DomainSetting `payroll.workforce_statutory_defaults` (JSON; default
  `{"BOARD": {"exemptFromNis": true, "exemptFromHealthSurcharge": true, "exemptFromPaye": false}}`)
  pre-fills the exemption checkboxes of **new** payroll profiles only. Payroll
  readiness shows a non-blocking warning when a profile differs from its
  category default. Existing profiles are never changed.

## New environment variables

| Variable | Required | Notes |
|---|---|---|
| `MFA_ENCRYPTION_KEY` | **Yes, in production** (≥ 32 chars) | Encrypts TOTP secrets and keys recovery-code hashes. Without it MFA fails closed: no enrolment, and enrolled users cannot complete sign-in. Generate with `openssl rand -base64 48`. Do not rotate without re-enrolling users. Outside production a key derived from `AUTH_SECRET` is used. |
| `MFA_ENROLMENT_GRACE_DAYS` | No (default 7, 0–90) | Days a required user may postpone enrolment after the first prompt. |

## Migrations (all additive)

1. `20261201130000_system_admin_explicit_grants`: inserts missing catalog
   permissions and grants every active permission to `SYSTEM_ADMINISTRATOR`
   roles (`ON CONFLICT DO NOTHING`). Other roles, including
   `SYSTEM_ADMINISTRATOR_CUSTOM`, are untouched.
2. `20261201140000_user_mfa`: new enums, `core.user_mfa_factors`,
   `core.user_mfa_recovery_codes`, nullable `core.users.mfaGraceStartedAt` and
   `core.user_sessions.mfaVerifiedAt`.
3. `20261201150000_workforce_statutory_defaults_setting`: inserts the setting
   row for organisations that don't have it (`ON CONFLICT DO NOTHING`).

## Manual steps at deploy

1. Set `MFA_ENCRYPTION_KEY` in the production environment *before* deploying.
2. `prisma migrate deploy`, then `npm run seed:access` (optional; the migration
   already grants administrators).
3. Tell admin, HR and payroll users they'll be asked to set up an authenticator
   app at next sign-in. They can't approve pay runs or ACH batches, change bank
   details or roles, or download bank files until they do.
4. Make sure at least two administrators enrol, so one can reset the other.
