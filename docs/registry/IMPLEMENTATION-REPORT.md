# Universal Numbering and Administrative Registry — Implementation Report

Branch `claude/registry`, stacked on `claude/employment-config` (which is itself unmerged). Not merged, not deployed. Two commits:

- `79ba2a1`: engine, schema, migration, services, access rules and database tests.
- `0aca0e3`: Registry workspace and the Registry & Numbering settings.

The specification asked for a working numbering engine and a searchable Registry before the advanced workflows. That is what this branch delivers: phases 1–2 complete, plus the parts of phases 3, 4 and 7 that a usable register needs. Section 12 lists everything not yet built.

## 1. Existing functionality assessed

| Area | What we found | Decision |
|---|---|---|
| `core.numbering_sequences` | One row per counter (employee, contract, employment record, pay run, asset). It holds `currentNumber`, prefix, suffix and padding. Each module had its own copy of "lock row, increment, format". | Kept as the single sequence table. A new `kind` column separates the existing **SYSTEM** counters from the new **OFFICIAL** Registry sequences. The five copies of the allocator now call one shared function. |
| Administration → Numbering sequences | Edits SYSTEM counters (prefix, padding, next number). | Kept for SYSTEM counters, and now filtered to `kind = 'SYSTEM'`, so it can never edit an official sequence by mistake. |
| Sign-off / approval routes | Workflow engine with approval policies (`/settings/approvals`). | Not duplicated. The Registry adds no approval engine. Integration is deferred (section 12). |
| Dynamic field manager (employment config) | Typed custom values plus a versioned layout. | Not duplicated. The Registry adds no custom-field system. Integration is deferred. |
| Audit (`audit.audit_events`) | `recordAuditEvent(tx, …)` inside transactions. | Reused for every Registry and numbering change. |
| Domain settings (`core.domain_settings`) | Per-organisation feature settings. | Reused for the Registry on/off switch and display name (`registry.settings`). |
| Departments | Tree with `code` and kind (department, division …). | Reused for `{DEPT}`, `{DIV}`, departmental counters and issuing rights. |
| Command palette, New menu, sidebar, settings hub | Shared chrome. | The Registry plugs into each of them, behind its feature switch. |
| Collection components (DataTable, FilterBar, Pagination, record band, CalmCard) | Shared UI kit. | Used for every Registry screen. No new UI primitives. |

## 2. What was reused and consolidated

- **One allocator.** `allocateSystemSequenceValue` / `allocateSystemReference` in `src/modules/numbering/services/numbering-service.ts` replace the inline copies in:
  - `create-employment-contract.ts`
  - `manage-pay-run.ts`
  - `manage-asset.ts`
  - `pair-and-bulk.ts`
  - `save-employee.ts`

  The SQL, the formatting and the error messages are unchanged, so existing numbers continue exactly where they were. `employment-record-service.ts` already used a single path and was left alone.
- **One sequence table.** Official sequences are rows in `numbering_sequences` (`kind = 'OFFICIAL'`). Their versioned format, counters and issuance log live in three new tables that hang off that row.
- **One register.** `registry_records` is the only place an official reference is recorded. Search, the command palette, export and the record page all read it through one visibility filter.

## 3. Architectural decisions

- **SYSTEM and OFFICIAL sequences share one table but have separate rules.**
  - SYSTEM counters keep their simple `currentNumber`. Payroll, HR and assets depend on it, and the specification forbids changing their behaviour.
  - OFFICIAL sequences have versioned formats, period and scope counters, and a permanent issuance log.
- **Allocation is one atomic statement.** The counter row is created or incremented with `INSERT … ON CONFLICT DO UPDATE SET "lastValue" = "lastValue" + 1 RETURNING`.
  - Concurrent issuers queue on that row lock.
  - The whole generate operation runs in one transaction: record → allocate → issuance row → mark issued → activity → audit. If anything fails, the number is not consumed.
- **Gaps are possible only through cancellation, never through failure.** A cancelled or voided reference keeps its row and its number. Numbers are never reused.
- **Idempotent submit.** Each Generate form carries a one-time key, unique per organisation in `number_issuances`.
  - If the form is submitted twice (double click, retry, network replay), the second submit rolls back and returns the first reference.
  - It does not issue a second number.
- **Periods follow the organisation's time zone** (`Organization.defaultTimeZone`, default America/Port_of_Spain). A reference generated at 23:30 on 31 December local time belongs to that year, whatever the server's UTC time.
- **Versioned formats.**
  - A format change is a draft until it passes a collision check and is published.
  - It can be scheduled for a future date (for example, the start of a financial year).
  - Issued references always keep the version and the text they were issued with.
- **Ambiguous formats are refused.** A format cannot be published if it could repeat a reference after a reset or across departments:
  - a yearly reset without a year token;
  - a financial-year reset without `{FY}`;
  - a monthly reset without a month and a year;
  - a departmental counter without `{DEPT}`.
- **Immutability is enforced in the database, not only in the app.**
  - Triggers stop any delete or rewrite of an issued reference.
  - Triggers stop deletion of a register record that holds a reference.
  - The app can only change an issuance's status (cancelled or voided).
- **The issuance status is separate from the administrative status.** "Issued" is not "submitted", and "submitted" is not "approved". The record keeps its own status, submission, decision and financial fields.
- **Off by default.**
  - The Registry is hidden until an administrator switches it on for the organisation.
  - Only SYSTEM_ADMINISTRATOR holds the new permissions.
  - No reference type, sequence, destination or record is created by the migration.

## 4. Database changes

Migration `prisma/migrations/20261227090000_registry_numbering/migration.sql`. Additive only.

| Object | Change |
|---|---|
| `core.numbering_sequences` | New columns: `kind` (default `'SYSTEM'`, so every existing row stays SYSTEM), `name`, `description`, `archivedAt`, `createdByUserId`. |
| `core.numbering_scheme_versions` | New table. Pattern, prefix, org code, suffix, padding, reset policy, FY start and format, scope, start value, status (DRAFT/PUBLISHED/SUPERSEDED) and `effectiveFrom`. |
| `core.numbering_counters` | New table. One row per (sequence, period, scope), holding `lastValue`. |
| `core.number_issuances` | New table. Permanent log of every reference. Unique per organisation on reference and on idempotency key, and unique per (sequence, period, scope, value). Status ISSUED/CANCELLED/VOIDED/IMPORTED; origin GENERATED/IMPORTED. Protected by the `number_issuances_immutable` trigger. |
| `core.registry_reference_types` | New table. Code, name, sequence, default destination and category, tracking mode, "description required", default confidentiality, issuing departments, active flag. |
| `core.registry_destinations`, `core.registry_categories` | New tables. Organisation-defined lists. |
| `core.registry_records` | New table. Reference (unique per organisation), subject, description, type, department, destination, category, officer, administrative date, confidentiality, issuance and administrative status, submission, decision and financial fields, notes, optimistic `version`, `archivedAt`. Protected by the `registry_records_no_delete` trigger. |
| `core.registry_record_activities` | New table. History of every change, note, status change, cancellation and import. |
| CHECK constraints | Valid values for statuses, confidentiality, tracking mode, reset policy and scope. |
| `core.permissions` | 9 new codes: `registry.generate`, `registry.view_department`, `registry.view`, `registry.view_confidential`, `registry.edit`, `registry.cancel`, `registry.export`, `registry.manage`, `registry.numbering.manage`. |
| `core.role_permissions` | These 9 codes granted to SYSTEM_ADMINISTRATOR only. |

No existing row is updated, and no data is invented.

### Rollback

Before deploying, take the usual `pg_dump` backup. The migration only adds objects, so it can be reversed without touching existing data. If references were issued after deployment, export the register first: rolling back deletes it.

```sql
BEGIN;
DROP TABLE IF EXISTS "core"."registry_record_activities";
DROP TABLE IF EXISTS "core"."registry_records";
DROP TABLE IF EXISTS "core"."registry_reference_types";
DROP TABLE IF EXISTS "core"."registry_destinations";
DROP TABLE IF EXISTS "core"."registry_categories";
DROP TABLE IF EXISTS "core"."number_issuances";
DROP TABLE IF EXISTS "core"."numbering_counters";
DROP TABLE IF EXISTS "core"."numbering_scheme_versions";
DROP FUNCTION IF EXISTS "core"."number_issuances_immutable"();
DROP FUNCTION IF EXISTS "core"."registry_records_no_delete"();
-- Official sequences are rows in the shared table; remove them while the
-- "kind" column still exists. SYSTEM rows (employee, contract, pay run,
-- asset counters) are untouched.
DELETE FROM "core"."numbering_sequences" WHERE "kind" = 'OFFICIAL';
ALTER TABLE "core"."numbering_sequences"
  DROP COLUMN IF EXISTS "kind",
  DROP COLUMN IF EXISTS "name",
  DROP COLUMN IF EXISTS "description",
  DROP COLUMN IF EXISTS "archivedAt",
  DROP COLUMN IF EXISTS "createdByUserId";
DELETE FROM "core"."role_permissions"
 WHERE "permissionId" IN (SELECT "id" FROM "core"."permissions" WHERE "code" LIKE 'registry.%');
DELETE FROM "core"."permissions" WHERE "code" LIKE 'registry.%';
DELETE FROM "core"."domain_settings" WHERE "settingCode" = 'registry.settings';
DELETE FROM "public"."_prisma_migrations" WHERE "migration_name" = '20261227090000_registry_numbering';
COMMIT;
```

Audit events about the Registry are left in place as history. After the SQL, redeploy the previous image.

## 5. Numbering algorithms

- **Pattern tokens:** `{ORG}` `{PREFIX}` `{TYPE}` `{DEPT}` `{DIV}` `{YYYY}` `{YY}` `{FY}` `{MM}` `{SEQ}` `{SUFFIX}`, plus literal letters, digits and `/ - . _` and space. Unknown tokens are refused.
  - `{DIV}` is the nearest ancestor department of kind DIVISION.
  - `{SEQ}` is zero-padded to the configured width. A longer value is never truncated.
- **Reset policies.**

  | Policy | Period key |
  |---|---|
  | Continuous | `ALL` |
  | Calendar year | `Y2026` |
  | Financial year (any start day and month) | `FY2026-1001` |
  | Monthly | `M2026-03` |

- **Financial-year labels:** `2026/2027`, `2026-2027`, `FY2027` or `26/27`.
- **Scope.** The scope key is `ORG` for one organisation-wide counter, or `DEPT:<id>` for a separate counter per department.
- **Opening number.** Each new period or scope starts at `startValue`. An administrator can set the next number to continue a manual register, with these safeguards:
  - a reason of at least 5 characters;
  - a confirmation checkbox;
  - it is refused when the value is at or below the highest already issued in that period and scope;
  - it is refused when the resulting reference already exists.
- **Shared counters.** Several reference types may point at one sequence and then share its counter.
- **Effective version** at a given moment is the latest PUBLISHED or SUPERSEDED version whose `effectiveFrom` has passed.
- **Preview** uses the same parser and renderer as issuance. It only reads the counter, and the screen labels it "Preview only — not issued".
- **Publish check** renders the next sample references and refuses publication if any of them:
  - already exists in the register (including imported references), or
  - has the same shape as another sequence's format, which could collide.

## 6. Configuration capabilities

Settings → **Registry & Numbering**:

| Screen | Permission | What it does |
|---|---|---|
| Overview | `registry.manage` or `registry.numbering.manage` | Switch the Registry on or off, rename it ("Administrative Registry", "Correspondence Register" …), see set-up progress. |
| Reference types | `registry.manage` | Create and edit types. Assign a sequence, tracking mode (numbering only / tracking / workflow), defaults, "description required", default confidentiality and issuing departments. Add from 15 starting templates; templates arrive switched off. |
| Numbering sequences | `registry.numbering.manage` | Format builder with token chips and a live preview. Draft → check → publish, optionally scheduled. Version history, next number per counter, set next number, suspend or reactivate, recently issued references, change history. |
| Destinations and categories | `registry.manage` | Organisation-defined authorities and categories, with optional suggested lists. Entries are switched off, never deleted. |
| Import an earlier register | `registry.manage` | CSV check, then import. All rows or none. Rows are stored as given and marked Imported; counters are not moved. |

Nothing is hard-coded for TURHC. Every name, code, format and list is organisation data.

## 7. UI changes

- **Registry workspace** (`/registry`). Shown only when the Registry is switched on and the user has a registry permission.
  - Tabs: Register, My references, My department, Cancelled & voided, Archived.
  - Search across reference, subject, description, officer, decision, minute, agenda and budget references, and the names of type, department, destination and category.
  - Filters: type, year, department, destination, category and date range. Sortable columns, 25 per page.
  - CSV export, with spreadsheet formulas neutralised and every export audited.
- **Generate reference** (`/registry/new`). The basic flow the specification asks for: type → subject → description → Generate.
  - "More details" reveals department, destination, category, officer, date and confidentiality.
  - The result panel shows the reference with Copy, View record, Add details and Generate another.
- **Record page** (`/registry/[id]`). Reference band and quick facts; description, particulars, submission and decision, financial and numbering cards; activity history with an "Add update" form; Cancel/Void and Archive actions.
- **Edit particulars** (`/registry/[id]/edit`). Changing an issued subject or description needs a reason. The previous wording is kept in the history.
- **Global chrome.**
  - The sidebar shows the Registry item, under its configured name.
  - The header's New menu gains "Generate reference".
  - The command palette (Cmd+K) gains a References group. It shows normal-confidentiality records only, at most 8.

## 8. Integrations

- **Built.**
  - Shared allocator for the HR, payroll and asset numbers.
  - Audit trail.
  - Domain settings.
  - Department tree.
  - Command palette, New menu, sidebar and settings hub.
- **Not yet built** (section 12):
  - Sign-off and workflow routing;
  - documents and attachments;
  - notifications;
  - reports hub;
  - cross-module links;
  - Employment Authorisation.

## 9. Security

- **Checks on the server.** Every page, action, search route, export route and palette query applies the same visibility filter (`recordVisibilityWhere`). Hiding links is never the only check.
  - The creator always sees their own records.
  - `registry.view_department` sees records of the user's own department.
  - `registry.view` sees the whole organisation.
  - Confidential and restricted records also need `registry.view_confidential`. They are never shown in Cmd+K.
- **Issuing rights.**
  - A type may be limited to issuing departments.
  - `registry.manage` bypasses that limit.
  - Suspended sequences and inactive types cannot issue.
- **Organisation isolation.** Every lookup includes the organisation id. Linked rows (sequence, destination, category, department) are checked against the organisation before saving.
- **Audit.** Every generate, edit, cancel, void, archive, import, export, format change, publish, next-number change, suspension and settings change is audited. Confidential field values are audited as "(recorded)", not in clear.
- **Edits.** Optimistic `version` checks stop silent overwrites between two editors.
- **Guard tests.** The new action modules are registered with the server-action auth audit. The one employee lookup (the signed-in user's own department) carries the Board-guard annotation.

## 10. Migration results

- The migration was tested on a throw-away Postgres 16 container restored from a **staging** dump. Production was not touched.
  - It applied cleanly.
  - Running it again was a no-op.
  - `prisma migrate diff` shows no drift. The only remaining difference is an index rename in td4 that predates this branch.
- Existing SYSTEM sequences kept their values and are all `kind = 'SYSTEM'`.
- The payroll counts checked before and after (line items, payslips) were unchanged.
- No TURHC historical references were imported or invented.
  - Historical Board Note numbers, minute numbers and decisions must be imported only from the real earlier register, by an authorised administrator, through the import screen.
  - The opening number for any sequence should be set from that register's last issued number.

## 11. Tests performed and results

| Suite | Result |
|---|---|
| `npm run typecheck` | Clean |
| ESLint on all new and changed files | Clean (0 errors, 0 warnings) |
| Full unit suite (`npx vitest run`) | 2,599 passed, 21 skipped (the database suite, which needs a database) |
| Numbering format unit tests (`numbering-format.test.ts`) | 51 passed |
| Database tests (`registry-service.db.test.ts`, against the staging-restored container) | 21 passed |

The 21 database tests cover:

1. A reference is issued and found by search.
2. **40 concurrent generations**: 40 distinct, consecutive numbers with no duplicates.
3. Idempotent double submit returns the same reference.
4. Calendar-year reset at the local-time year boundary.
5. Financial-year reset (1 October start) with FY labels.
6. Monthly reset.
7. Continuous numbering across years.
8. Opening number continues a manual register; values at or below those issued are refused.
9. Two types sharing one counter.
10. Departmental counters with `{DEPT}`, and issuing rights.
11. Preview does not consume a number.
12. A published format change does not alter issued references.
13. Ambiguous formats are refused.
14. Cancel and void keep the number; the number is not reused.
15. The database refuses to delete or rewrite an issuance.
16. Amendments are recorded with their previous values.
17. An imported reference blocks a generated duplicate.
18. Organisations are isolated.
19. Visibility for own, department, organisation-wide and confidential records.
20. Payroll, contracts and employees are untouched by Registry activity.

**Not yet run:**

- A full production build (`next build` / Docker image). The host had 7 GiB free against the build guard's 8 GiB gate, so I deferred it rather than stop running services.
- Staging end-to-end tests of the new screens.
- Manual click-through in a browser.

Run all three on staging before any release.

## 12. Remaining limitations (deferred phases)

Each of these is planned and none is partly hidden in this branch:

1. **Sign-off and workflow integration** (phases 3–4). The "Workflow" tracking mode is stored, but records are not yet routed through the existing approval engine.
2. **Documents and attachments** on records (phase 3). This should reuse the stored-file versioning service.
3. **Custom fields** per reference type through the existing dynamic field manager (phase 3).
4. **Saved views** through the shared register-view infrastructure (phase 4).
5. **Cross-module links** (`RegistryRecordLink`) to employees, contracts, assets and pay runs (phase 4).
6. **Notifications** for follow-up dates and decisions received (phase 4).
7. **Reports hub** entries for the register (phase 4).
8. **Employment Authorisation** (phase 5): authorisations, allocations and contracts generated from them. Per the specification, it must not be made mandatory without an authorised organisational configuration.
9. **Document templates and formatted exports** (phase 6). Today's export is CSV only.
10. **`{LOC}` (location) token.** There is no location model to draw it from yet.
11. **Scheduled-version UI.** A scheduled version can be published and is honoured, but the screen has no "cancel the scheduled change" button yet. Publishing a new draft supersedes it.
12. **Bulk actions** on the register (multi-select cancel or archive) are not built.

## 13. Deployment considerations

- **Branch order.** This branch is stacked on `claude/employment-config`, which is not merged. Either merge employment-config first, or rebase this branch onto the release branch. Its migration (`20261227090000`) follows employment-config's (`20261226090000`).
- **Before release:**
  1. Run the production build through the host build guard.
  2. Run the staging e2e suite.
  3. Click through the new screens on staging.
- **Backup.** Take a `pg_dump` immediately before `prisma migrate deploy`. The rollback SQL is in section 4.
- **No test data in production.**
  - The migration creates no sequences, types or records.
  - Do not generate test references on production sequences. Use staging, or a sequence created for the test and then suspended.
- **Switching on (TURHC).** After deployment the Registry stays off. An administrator then:
  1. creates the sequences and publishes their formats;
  2. sets each opening number from the real earlier register;
  3. creates the types and destinations;
  4. grants `registry.*` permissions to the right roles (only SYSTEM_ADMINISTRATOR has them at first);
  5. optionally imports the earlier register;
  6. switches the Registry on.

  Every step is audited.
- **Existing numbers.** Employee, contract, employment record, pay run and asset numbers continue from their current values. The refactor kept their SQL and formatting unchanged.
