# Plan: encrypt NIS, BIR and ID numbers at rest

Status: **release A built** on branch `claude/identity-encryption`, not yet
released. Step B (encrypting existing rows) not run anywhere. Written and
built 2026-12-23.

Owner's choices (2026-12-23): key derived from the bank key; posted payslips
and old change requests are encrypted too; owner picks when step B runs on
production.

## As built

- `src/modules/hr/lib/identity-crypto.ts`: format, key, deep walk.
- `src/lib/prisma-identity-encryption.ts`, wired innermost in `lib/prisma.ts`:
  every write's `data` / `create` / `update` on **every model** is walked and
  each string beneath a `nisNumber` / `birNumber` / `idNumber` key is
  encrypted; every result is walked and decrypted. One rule covers the
  Employee and Payslip columns, nested writes and every JSON copy (payslip
  snapshots, change requests' `{ from, to }`, audit values). No per-file
  changes were needed. Masked values (`••••1234`) are left alone.
- Unreadable values are returned as stored, never null, so re-saving a form
  can't blank a number.
- `scripts/identity-numbers.mjs`: step B. Dry run by default, then `--apply`,
  `--decrypt` to undo, `--rotate`. It scans every text column with those names
  and every JSON column in the database. One transaction, read-back check,
  counts only.
- `scripts/rotate-bank-account-key.mjs` rotates identity numbers in the same
  transaction (it imports `identity-numbers.mjs`).
- `deploy/backup/rekey-restored.mjs` re-keys identity numbers on restore;
  `hr-restore-drill.sh` checks they decrypt; `deploy/staging/rekey-bank.mjs`
  swaps production-encrypted numbers for fictional ones on staging.
- Server copies of `rekey-restored.mjs` and `hr-restore-drill.sh` under
  `~/.local/lib/hr-backup/` must be reinstalled from the repo once this is
  released (deploy/backup/README.md).
- Verified against a throwaway Postgres with every migration: create,
  nested include, interactive and batch transactions, `{ set }`, upsert,
  legacy plain rows, a JSON column; script dry run/apply/rerun/wrong
  key/rotate/undo (values identical after undo); restore re-key; drill
  check; staging swap.

Not covered: letters (correspondence) that merged a NIS/BIR number into
their body text keep it as prose.

## Step B on production (when the owner says go)

1. Take a backup and run the restore drill.
2. Dry run: `docker exec -i <app> node --input-type=module - < scripts/identity-numbers.mjs`
3. Read the counts, then repeat with `--apply`.
4. To undo: the same with `--decrypt`.

---

The original plan follows.

## Goal

Anyone who gets a copy of the database (a stolen disk, a leaked backup, someone
with database access) sees ciphertext instead of NIS, BIR and national ID
numbers. People using the app see no difference: the numbers stay masked with
the audited Reveal, and payslips, TD4, NIS return and exports print the real
number exactly as they do today.

Method: the same AES-256-GCM used for bank account numbers
(`src/modules/payroll/lib/bank-account-crypto.ts`).

## What the survey found

| Where | Field(s) | Today |
|---|---|---|
| `Employee` (schema.prisma:1604–1608) | `nisNumber`, `birNumber`, `idNumber` | plain text, the source of truth |
| `Payslip` (schema.prisma:4994) | `nisNumber`, `birNumber` | plain-text copy, frozen per payslip |
| `Payslip` snapshot JSON | `nisNumber`, `birNumber` inside the frozen preview | plain text, authoritative once POSTED |
| `EmployeeChangeRequest.changes` / `previousValues` (JSON) | new and old identity numbers | plain text |
| Audit log | identity fields | already redacted to last four (`redact-identity.ts`), no change needed |

Good news for the design:

- **No query filters, sorts, searches or matches on these fields**, and there is
  no unique index on them. Encrypting them breaks no lookup, so no "blind index"
  hash column is needed now.
- No raw SQL reads them. Every read goes through Prisma.
- About 50 files read them (payslips, TD4, NIS return, IR exports, readiness,
  profile, change requests, `/me/export`). The design below keeps those files
  unchanged.

## Design

1. **New helper** `src/modules/hr/lib/identity-crypto.ts`, a copy of the bank helper's shape:
   - stored form `id1:<base64url(iv|tag|ciphertext)>`, its own prefix so it is never confused with bank `v1:` values
   - `encryptIdentity()` returns an already-encrypted value unchanged
   - `decryptIdentity()` passes legacy plain text through, so old and new rows work side by side during the move
   - fails closed in production when the key is missing; never logs values

2. **Key: no new setting to fill in.** Derive the identity key from the
   existing `BANK_ACCOUNT_ENCRYPTION_KEY` with its own context
   (`sha256("identity:" + key)`). That gives a separate key without adding a
   new required environment variable. A new required variable would stop every
   existing install from starting after an in-app update until someone edited
   the Portainer stack. (Alternative: a dedicated `IDENTITY_ENCRYPTION_KEY`.
   It is more separation but needs a stack edit on every install. See the decisions below.)

3. **One place encrypts and decrypts, in `lib/prisma.ts`.** The client is
   already wrapped with `$extends` for deleted employees. Add:
   - a `result` extension on `employee` and `payslip` that decrypts the three
     fields on every read, including nested `include`/`select`
   - a `query` extension that encrypts these fields on `create`, `update`,
     `upsert` and `createMany` for those two models
   - nested writes (an employee created inside another model's create) are
     not caught by the query extension, so first grep for any and encrypt them
     explicitly or add a test proving none exist
   - check the Prisma 7 docs in `node_modules/@prisma/client` (and the
     AGENTS.md rule for Next) before writing it: result-extension overrides of
     an existing field name and their behaviour on nested reads must be
     confirmed, not assumed

4. **JSON copies.** The change-request JSON and payslip snapshot JSON hold
   identity keys inside them. Use a small `encryptIdentityKeysInJson()` /
   `decryptIdentityKeysInJson()` pair at the code paths that write and read
   them (`employee-change-requests.ts`, `build-pay-run-snapshots.ts` and the
   snapshot loaders). Values stay inside the same JSON shape, only the string
   changes.

5. **Restore, staging and key rotation.** `deploy/backup/rekey-restored.mjs`,
   `deploy/staging/rekey-bank.mjs` and `scripts/rotate-bank-account-key.mjs`
   re-encrypt bank numbers when keys change. Add the identity fields
   (columns plus JSON keys) to each, or a restored backup from another install
   would show unreadable numbers. Add the identity domain to the restore drill
   (`hr-restore-drill.sh`) so it is checked every time.

## Moving the existing rows

This rewrites stored values (the meaning stays the same, the bytes change), so
it follows the rule that existing data is never changed without the owner's OK:

1. Take a fresh backup and confirm it restores (restore drill) before anything runs.
2. Script `scripts/migrate-encrypt-identity.ts`, modelled on
   `migrate-encrypt-bank-accounts.ts`:
   - `--dry-run` (default) prints counts only: rows to encrypt per table, rows already encrypted
   - `--apply` encrypts in one transaction, then decrypts every row back and
     compares it to the original before committing; any mismatch rolls back
   - prints counts only, never values
   - idempotent: a second run changes nothing
3. A matching `--decrypt` mode that puts every value back to plain text, so the
   change can be undone.
4. Order: staging first (full e2e including payslip, TD4, NIS return, change
   request, `/me/export`), then production only after the owner says go.

Because the app reads both plain and encrypted values, the release can go out
first and the existing rows can be encrypted afterwards, at a time the owner chooses.

## Tests

- helper: round trip, wrong key fails, legacy plain text passes through, empty or null values, already-encrypted input left alone
- Prisma extension: write then raw-read shows `id1:`, normal read shows plain, nested include decrypts
- JSON helpers: change request and payslip snapshot round trip
- rekey script: values readable after a key change
- e2e: profile Reveal, payslip print, TD4 print, NIS return export, `/me/export` show the real numbers

## Releases

1. **Release A**: helper, Prisma extension, JSON helpers, rekey/rotate/drill
   updates. New writes are encrypted, old rows still read fine. No migration.
2. **Step B**: run the existing-row script on staging, then on production
   once the owner approves. No new image needed.

## Decisions for the owner

1. **Key**: derive from the bank key (recommended, no stack edits) or a new dedicated key?
2. **Posted payslips**: also encrypt the NIS/BIR copies inside already-posted
   payslips and their frozen snapshots (recommended, since otherwise the old
   numbers stay readable in the database), or leave posted payslips exactly as stored?
3. **Old change requests**: encrypt identity numbers in decided and pending
   change requests too (recommended)?
4. **When** to run the existing-row encryption on production.

## Not covered here

Date of birth, salary and pay amounts stay plain: the app calculates with them
and sorts by them. Their protection is keeping people out of the database
(no public port, which is already true), full-disk encryption on the server,
and access control in Portainer.
