# DB performance and normalization

Version context: app **0.6.0**. Postgres + Prisma 7 (`@prisma/adapter-pg` + `pg` pool). Dev on `:3100`.

> **Scope split:** **Performance** (indexes, N+1, pool) and **Schema / 3NF** (normalization inventory, safe FK hygiene, deferred rewrites) were parallel passes. Migration timestamps: perf `…30000…`, schema `…40000…`.

---

## Performance

### Baseline (verified)

| Check | Result |
| --- | --- |
| `prisma migrate status` | Up to date before and after this pass (111 → 112 migrations) |
| Prisma client reuse | `lib/prisma.ts` shares one client via `globalThis` + schema canary; production always reuses |
| Connection pool | `src/lib/database-pool-config.ts` — `DATABASE_POOL_MAX` (default 10), idle/connect timeouts, tx `maxWait`/`timeout` |
| `PRISMA_LOG_QUERIES` | Opt-in only (`=== "true"` in development); production logs `error` only |
| Proxy session | `proxy.ts` — HMAC cookie parse via `parseSessionTokenEdge` (no DB on the edge path) |
| Per-request `cache()` | Already patterned on `getCurrentUser`, `getUserCapabilities`, `getSessionOrganizationId`, `getAssetAttentionMetrics` |

Prior index hygiene (do not duplicate): `20261124094500_add_missing_foreign_key_indexes`, `20261124100000_rename_truncated_payroll_indexes`, `20261124101000_drop_redundant_indexes`, plus asset overdue index in `20261127020000_asset_supplier_and_loan_due`.

### Hot paths inspected

1. **Dashboard / Needs you** — `getOperationalHomeDashboard` → `getNeedsYouActions`. Parallel `Promise.all` for leave, contracts, probation, on-leave, assets, vacation warning; selective `select`s. Leave approval filters use `LeaveApprovalStep` (`approverUserId, status`).
2. **People list** — `getEmployees` / `searchEmployeeDirectoryLive`: paged (25), narrow `directoryEmployeeSelect`, parallel count/groupBy. Title resolution joins current assignment + live contract + current ACTIVE JD.
3. **Payroll readiness** — `getPayrollReadiness`: one employee `findMany` with nested bank accounts / allocations / profile / current contract; file completeness batched via `getOrgEmployeeFileCompleteness` (no per-employee loop queries).
4. **Paysheet** — `getPayRunPaysheet`: one pay-run query with payslip scalars + `snapshot` JSON (needed for employer NIS + coverage notes).
5. **Assets hub** — `getAssetRegister` (paged select + open assignment) and `getAssetAttentionMetrics` (status/warranty/overdue counts).
6. **Middleware/proxy** — edge cookie only; DB session work is request-cached in RSC via `getCurrentUser`.

### What shipped (this pass)

#### Migration: `20261127030000_hot_path_filter_indexes`

Additive `CREATE INDEX IF NOT EXISTS` only (rollback = `DROP INDEX`):

| Index | Table | Why |
| --- | --- | --- |
| `employment_contracts_isCurrent_status_probationEndDate_idx` | `hr.employment_contracts` | Needs you / dashboard probation window (`isCurrent` + `ACTIVE` + `probationEndDate`) |
| `position_job_descriptions_positionId_isCurrent_status_idx` | `hr.position_job_descriptions` | People directory title: current ACTIVE JD per position |
| `assets_organizationId_archivedAt_status_idx` | `assets.assets` | Hub / Needs you status tallies excluding archived |
| `assets_organizationId_archivedAt_warrantyEndsOn_idx` | `assets.assets` | Warranty-within-N on non-archived rows |
| `employee_bank_accounts_employeeId_isActive_archivedAt_idx` | `payroll.employee_bank_accounts` | Readiness nested filter: active + `archivedAt` null |

Schema `@@index` declarations mirror the SQL so Prisma stays in sync.

#### Query / client fixes

| Change | Impact |
| --- | --- |
| `getAssetAttentionMetrics` — one `groupBy(status)` instead of three `count`s | Hub + dashboard: −2 round-trips per load |
| `getOperationalHomeDashboard` wrapped in React `cache()` | Dedupes if layout/page/stream share the loader in one request |
| `getVacationForfeitureWarningForEmployee` — no longer calls `reconcileEmploymentContractsForEmployee` | Home Needs you: removes write/audit fan-out from a read banner (jobs + contract edit paths still reconcile) |
| Dashboard pending leave — scoped with `organizationId` | Correctness + less cross-tenant over-fetch |
| On-leave tally — `groupBy(employeeId)` instead of `findMany` + `Set` | Count without loading every distinct id row |
| Notification bell — skip extra unread URL query when inbox window covers unread | Common case: 2 queries instead of 3 |
| Pool / client / query logging | Confirmed already correct; no change required |

### Top speed wins (summary)

1. **Hot-path filter indexes** (probation, JD title, asset archived+status/warranty, bank accounts) — fewer seq scans on dashboard, people list, assets hub, payroll readiness.
2. **Asset attention `groupBy`** — fewer COUNT queries on every assets-capable home/hub load.
3. **Request-scoped dashboard cache** — avoids duplicate parallel home loads within one RSC tree.
4. **Already-good foundations** — client reuse, env-sized pool, edge session without DB, selective selects on people/readiness/paysheet.

### Deferred (perf) — do not block this release

| Item | Why deferred |
| --- | --- |
| Denormalize `Payslip.nisEmployerAmount` (and maybe coverage note) | Paysheet still parses full `snapshot` JSON per slip; column + backfill is a schema/write-path change (sibling / Phase-next) |
| Partial indexes (`WHERE archived_at IS NULL`) | Prisma `@@index` cannot express partials cleanly; raw SQL OK later if EXPLAIN still shows filter cost |
| Drop redundant `assets(organizationId, status)` once archived composite proves sufficient | Needs production EXPLAIN + traffic; keep both for now |
| Contract list gratuity policy lookups | `get-employment-contracts` already caches policy-by-date; remaining work is CPU not N+1 |
| Notification bell: merge unread URL query into inbox select | Minor; `[userId, status]` already indexed |

### How to verify

```bash
npx prisma migrate status          # expect up to date
npx prisma migrate deploy          # applies pending, including hot_path_filter_indexes
npm run typecheck
npm test
# Optional query log (dev only):
PRISMA_LOG_QUERIES=true npm run dev
```

Manual smoke on `:3100`: home (Needs you), `/people` directory + typeahead, payroll readiness directory, a pay-run paysheet, `/assets` hub filters (`status`, `warranty=90`, `loan=overdue`).

Rollback indexes only (data unchanged):

```sql
DROP INDEX IF EXISTS "hr"."employment_contracts_isCurrent_status_probationEndDate_idx";
DROP INDEX IF EXISTS "hr"."position_job_descriptions_positionId_isCurrent_status_idx";
DROP INDEX IF EXISTS "assets"."assets_organizationId_archivedAt_status_idx";
DROP INDEX IF EXISTS "assets"."assets_organizationId_archivedAt_warrantyEndsOn_idx";
DROP INDEX IF EXISTS "payroll"."employee_bank_accounts_employeeId_isActive_archivedAt_idx";
```

---

## Schema / 3NF

Owned by the schema normalization pass (this section). Performance indexes live above; migration timestamps are coordinated so index-only SQL (`…30000…`) and FK hygiene (`…40000…`) never fight.

### Inventory (96 models, six Postgres schemas)

| Schema | Models (count) | Role |
| --- | --- | --- |
| `core` | Organization, User, Role, UserRole, Permission, RolePermission, BusinessUnit, Location, ReferenceDataSet/Value, FeatureControl, DomainSetting, NumberingSequence, ModuleStatus (~13) | Tenant, identity, config EAV |
| `hr` | Employee, Department, Position, Assignment, JD + criteria, Leave*, Correspondence*, Credentials/Training/Quals, File pack/checklist, Lifecycle cases, EmploymentContract*, StoredFile, Appraisals (~40) | People + contracts + leave + files |
| `payroll` | Tax profiles / YTD / overrides / projections, PayrollProfile, Banking*, Statutory configs, PayRun / Payslip / LineItem, Payments / ACH, Gratuity*, Recurring components (~35) | Calc + payment + statutory |
| `notifications` | Notification, NotificationRecipient, EmailDelivery, EmailDeliveryAttempt (4) | In-app + SMTP queue |
| `audit` | AuditEvent (1) | Append-only trail |
| `assets` | Asset, AssetAssignment, AssetDocument (3) | Register + custody |

Indexes/uniques already dense (hundreds of `@@index` / `@@unique`); Nov 24–27 added missing FK/actor indexes, dropped redundant singles, Restrict on posted payroll history, audit actor FKs, StoredFile versioning, asset supplier/loan due.

### Assessment vs 3NF / BCNF

Overall shape is **relation-heavy and largely 3NF**. Remaining gaps are either **intentional historical snapshots** or **tenant/query caches** that would cost more to “purify” than they save.

#### Intentional denormalization (keep)

| Area | What | Why it stays |
| --- | --- | --- |
| **Payslip** | Frozen `snapshot` JSON + scalar copies (`employeeName`, `jobTitle`, `departmentName`, `nisNumber`, `birNumber`, statutory amounts, `baseSalary`, …) | Posted slips are immutable audit artifacts; YTD/report sums avoid reloading JSON |
| **PayRun totals** | `employeeCount`, `totalGross`, `totalDeductions`, `totalNet` | Aggregate cache for run list/detail |
| **PayrollPayment / Allocation** | Frozen bank destination fields (masked/encrypted account, bankName, branch, …) | Calc ≠ Payment; live accounts may change after post |
| **ACH batch detail** | Snapshot of payment lines + validation JSON | Bank file reproducibility |
| **Employee current seat** | `Employee.departmentId` / `positionId` cache of current `EmployeeAssignment` | Hot directory/readiness paths; writers sync in-tx (`assertCurrentSeatMatchesAssignment`) |
| **Asset current custody** | `Asset.assignedEmployeeId` / `locationId` | Hub filters without open-assignment join every time |
| **EmploymentContract document meta** | `documentStorageKey` / fileName / mime / size **plus** `storedFileId` | Dual-write during StoredFile spine adoption; see deferred |
| **Contract arrangement fields** | `jobTitle`, `positionId`, `departmentId` on the contract term | Term snapshot; assignment remains authoritative for current seat |
| **EmployeeBankAccount.bankName** | Display name even when `financialInstitutionId` set | “Other” institutions + frozen labels; payment snapshots copy it |
| **organizationId on child rows** | Repeated beside `employeeId` / `payRunId` | Tenant scoping without join; not a pure 3NF win to strip |
| **Transitive FKs** | e.g. `PayrollLineItem` / `PayrollPayment` carry `organizationId`, `payRunId`, `employeeId` when `payslipId` implies them | Query convenience + Restrict delete paths |

Payslip snapshots and frozen payment instructions are **correct** denorm for payroll history — do not explode into live Employee/Department joins for posted rows.

#### Violations / smell inventory (document, mostly defer)

| Smell | Tables / columns | Severity | Notes |
| --- | --- | --- | --- |
| Dual boolean + enum | `EmployeeBankAccount.isVerified` ↔ `verificationStatus` | Low (in sync in current DB) | Convenience flag; drop needs wide code rewrite |
| Dual declared flag + enum | `EmployeeTaxProfile.previousEmploymentDeclared` ↔ `previousEmploymentStatus` | Low | Derived in sync service; keep until UI stops reading both |
| Dual tax flags | `PayrollComponentDefinition.isTaxable` + `taxTreatment` | Low | Documented Phase-6 layering |
| Dual user flags | `User.status` + `isActive` | Low | Lifecycle vs quick gate |
| Contract signed dates | `signedDate` vs `employeeSignedAt` / `orgSignedAt` | Medium | Overlapping semantics; needs product rule before merge |
| File meta outside StoredFile | Credential / training / leave / correspondence attachment storageKey columns | Medium | Incomplete spine migration |
| JSON EAV / blobs | `DomainSetting`, payslip `snapshot`, projection `calculationSnapshot`, ACH validation JSON | Accept / defer | Settings EAV and historical JSON are deliberate |
| Missing FK (fixed this pass) | `EmailDelivery.notificationId` was untyped string | Fixed | See shipped migration |
| Cascade on maker-checker history (fixed) | Statutory + earning-treatment overrides deleted with Employee | Fixed | Aligns with Nov 24 Restrict payroll history |

### What shipped (schema / 3NF)

#### Migration: `20261127040000_restrict_override_history_and_email_notification_fk`

Coordinates after perf’s `20261127030000_hot_path_filter_indexes` (no overlapping DDL).

| Change | Detail |
| --- | --- |
| `employee_payroll_statutory_overrides.employeeId` | `ON DELETE CASCADE` → **`RESTRICT`** |
| `employee_earning_treatment_overrides.employeeId` | `ON DELETE CASCADE` → **`RESTRICT`** |
| `email_deliveries.notificationId` | Add FK → `notifications.notifications(id)` **`ON DELETE SET NULL`** (SMTP history survives bell purge) |

Code: `deleteEmployeePayrollHistory` now clears statutory + earning-treatment overrides before employee delete (demo reset / hard-delete path). Unit test updated.

Rollback (reverts integrity only; data unchanged):

```sql
ALTER TABLE "payroll"."employee_payroll_statutory_overrides" DROP CONSTRAINT "employee_payroll_statutory_overrides_employeeId_fkey";
ALTER TABLE "payroll"."employee_earning_treatment_overrides" DROP CONSTRAINT "employee_earning_treatment_overrides_employeeId_fkey";
ALTER TABLE "notifications"."email_deliveries" DROP CONSTRAINT "email_deliveries_notificationId_fkey";

ALTER TABLE "payroll"."employee_payroll_statutory_overrides" ADD CONSTRAINT "employee_payroll_statutory_overrides_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payroll"."employee_earning_treatment_overrides" ADD CONSTRAINT "employee_earning_treatment_overrides_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- notificationId FK intentionally omitted on rollback
```

### Deferred breaking rewrites (Phase-next)

Do **not** ship these without backfill plans, dual-read windows, and rollback notes.

1. **Contract PDF dual storage → StoredFile-only**  
   Drop `documentStorageKey` / `documentFileName` / `documentMimeType` / `documentSize` once every writer/reader uses `storedFileId` + version chain (`docs/stored-file-versioning.md`). Current DB may still have nulls on both sides during adoption.

2. **Strip transitive FKs / orgId from payslip children**  
   Remove `PayrollLineItem.payRunId` / `employeeId` / `organizationId` (and similar on `PayrollPayment`) only after query + Restrict-delete audit. Large code blast radius.

3. **Employee seat cache → assignment-only reads**  
   Drop `Employee.departmentId` / `positionId` only with proven join performance and a single write path. High risk for directory/readiness.

4. **Asset custody cache → open assignment only**  
   Same as seat cache; hub filters currently depend on `assignedEmployeeId`.

5. **Collapse `isVerified` into `verificationStatus`**  
   Code + import/export + ACH readiness all read the boolean; migrate behind a helper then drop column.

6. **Collapse tax previous-employment dual fields**  
   Keep enum as SoT; stop writing `previousEmploymentDeclared`; then drop.

7. **Credential/training/leave attachments → StoredFile**  
   Replace inline storageKey columns; versioning + retention follow employee-file patterns.

8. **DomainSetting JSON EAV → typed tables**  
   Only when a setting family stabilizes (avoid premature schema churn).

9. **Explicit `onDelete` on core org children**  
   Many `User`/`Department`/`Location` relations omit `onDelete` (DB already Restrict/NoAction). Cosmetic schema clarity only — optional follow-up, no behavior change.

10. **Payslip employer NIS scalar** (also noted under Performance)  
    Optional denorm column for paysheet speed — product of perf+schema if still needed after EXPLAIN.

### How to verify (3NF)

```bash
npx prisma migrate status   # includes 20261127040000_…
npx vitest run src/modules/payroll/lib/delete-pay-run-dependents.test.ts
```

```sql
-- Expect RESTRICT on override employee FKs and SET NULL on email notification FK
SELECT conrelid::regclass, conname, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE contype = 'f'
  AND conname IN (
    'employee_payroll_statutory_overrides_employeeId_fkey',
    'employee_earning_treatment_overrides_employeeId_fkey',
    'email_deliveries_notificationId_fkey'
  );
```
