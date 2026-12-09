# Records & Governance — Release R1 report (engine and register)

Branch `claude/records-governance` (cut from `release/v0.75.0`). Not deployed to production; per the owner's decision D2 it waits for approval after staging.

R1 extends the existing Registry (numbering engine, register, settings). It does not add a second numbering system.

## What R1 delivers (complete)

| Area | What works now |
|---|---|
| Reference sources | Every record says where its number came from: **Generated** by the app, **Manual** (an internal number given by hand), **External** (issued by another authority) or **Historical** (from an earlier register). |
| Issuing authorities | Authorities (Executive Council, Cabinet, Board, Ministry…) are configured under *Settings → Registry → Authorities and categories*. Each has a kind and a duplicate rule: exactly as typed, ignore case and spaces, or also ignore `/ - . _`. Changing the rule re-checks that authority's existing numbers. |
| Namespaces and duplicates | Uniqueness is per organisation and namespace: our own numbers are one namespace, and each authority has its own. The same text from two authorities is two references, and the same number typed with other separators is a duplicate. The database enforces this with a unique index. A live check warns while typing and never reveals a confidential subject. |
| External reference types | A type can be marked *Another authority issues these numbers*. It then needs no numbering, can never be generated, and is registered as typed. |
| Register existing | The new *Register existing* tab on *New reference*. Registration creates no issuance row, so the internal counter is untouched. Generation skips any number already registered by hand. |
| Reserve and batch | Reserve 1–50 numbers for up to 90 days, or issue several at once, in one transaction with retry-safe idempotency. A reservation is used (it becomes issued) or released. Unused reservations lapse through a nightly job. Released and lapsed numbers are retired, never reissued. |
| Scopes and tokens | New tokens `{LOC}`, `{BRANCH}`, `{DD}`. New scopes: per location and per branch / business unit. Location, branch and tags are captured on generate. |
| Status axes | Reference status, approval status (not required → … → approved / rejected / deferred / withdrawn / expired) and implementation status are separate. Issuing a number never implies approval. |
| Recycle bin (D1) | Delete moves a record to the recycle bin. It disappears from the register, search and exports, its number stays retired, and it can be restored. Permanent removal, which hands the number back, is allowed only for a record under 24 hours old with no links, documents or legal hold. |
| Legal hold | Blocks delete and removal for everyone, including administrators. The service checks it, and so does a database trigger. |
| Supersede and correct | Supersede issues a replacement and links the two both ways. Correct fixes a mistyped registered number; generated numbers cannot be "corrected". |
| Documents | Files attached to a record use the shared stored-file service (type sniffing, malware scan, retention). Downloads are permission-checked; downloads from confidential records are audited. Removing a document keeps it under retention. |
| Bulk actions | Select rows in the register to archive, unarchive, move to the bin, or set approval status, implementation status or department. Up to 200 at a time; each record is checked individually. |
| Register UI | Status badges, Reserved and Recycle bin tabs, filters for source, authority, approval status and tag. Search also covers normalised numbers, tags and authority names. |
| Permissions | Eight new rights: `registry.register`, `reserve`, `correct`, `delete`, `restore`, `legal_hold`, `import`, `audit.view`. They are granted additively to roles that already had generate or manage. |
| Audit | Every action is written to the existing audit trail with its reason, and record history shows the new events. |

## Migration

`prisma/migrations/20270101090000_records_governance_r1` is additive:
- It adds columns, a table, indexes, checks and permissions, and backfills the new columns from existing values.
- It replaces only the old `(organisation, referenceNumber)` unique key with the namespace-aware one.
- No existing data is changed or removed.

The migration was tested on a restored copy of the staging dump:
- It applied cleanly.
- A second run was a no-op.
- `prisma migrate diff` shows no drift for the registry tables.

## Testing actually executed

- **Typecheck** (`tsc --noEmit`): clean.
- **Lint** of every changed file: clean.
- **Unit suite**: 2,673 passed, 50 skipped (the skips are DB-only suites), 0 failed.
- **Registry and numbering DB tests** on a throw-away Postgres: 117 passed. These include:
  - 100 simultaneous requests on one sequence, giving 100 distinct consecutive numbers;
  - 3 departments × 30 concurrent requests, giving independent counters;
  - two organisations issuing the same text concurrently;
  - 10 simultaneous submissions of one form, giving one reference;
  - a failed transaction consuming no number;
  - calendar-year, financial-year and monthly rollovers under concurrency;
  - a format change mid-stream;
  - external registration per authority;
  - manual numbers being skipped;
  - no confidential leak through the duplicate check;
  - batch idempotency;
  - the reservation lifecycle;
  - the recycle bin;
  - legal hold in both the service and the database;
  - the 24-hour removal rule;
  - supersede and correct;
  - location scope;
  - external type setup.
- **Performance at 100,000 records** in one organisation (`registry-perf.db.test.ts`, opt-in), timed after one warm-up run:

| Operation | ms |
|---|---|
| Register, first page | 43 |
| Register, department officer | 48 |
| Search, reference fragment | 238 |
| Search, subject words | 224 |
| Filter type + approval | 34 |
| Authority filter | 9 |
| Page 500 | 40 |
| Recycle bin | 6 |
| Live search box | 5 |
| Duplicate check | 1 |
| Record page | 34 |
| Issue a new number (skipping taken ones) | 11 |
| Export 10,000 rows | 257 |

- **Production build** through the host guard (`turhc-connect-app:rg-r1`): ok in 161 s, no OOM kills. pm-tu-app was paused only during each build, with the owner's OK.
- **Staging** was refreshed from today's production backup (anonymised). The R1 migration applied cleanly to a fresh copy of production data.
- **Registry e2e on staging**: 15/15 passed (`staging-registry.spec.ts` 9, new `staging-registry-r1.spec.ts` 6).
  - The first R1 run found a real bug: the settings list called an external type "Not in use". It was fixed, rebuilt and re-run green.
  - Screenshots are in `~/hr-baselines/20261209T144722Z/registry-r1-*.png`.
- **Full staging regression** (default suite): 143 passed, 15 failed, 14 not run.
  - All 15 failures are outside the Registry and follow from `staging-mfa-switch` turning site-wide two-step verification back on. After that, the staging admin, who has no authenticator, sees "Page not found" on admin pages.
  - The same specs fail the same way on the released **v0.75.0** image with today's data (control run), so this is not caused by R1.

## Known minor points

- On the record page, the title column gets narrow when all eight lifecycle buttons show. This is cosmetic.
- Released and lapsed reservations share one status. Its label is now "Reservation not used"; this label change is in the next image.

## Partially delivered in R1

- Import is still the existing CSV import. It now maps to sources, but the upgraded mapping and preview UI is R4.
- Location and branch scopes are chosen on the numbering page (advanced format). The engine is tested; the page's scope list was widened after the staging image was built, so it is in the next image. The simple type form still offers organisation, department or year.

## Not in R1 (planned, per the staged plan)

- **R2**:
  - links between records and other modules (HR, payroll, assets, departments, finance, procurement, EdgeProjects), with cards on those pages;
  - optional payroll validation against approvals;
  - global search;
  - notifications.
- **R3**:
  - requisitions, correspondence, meetings and decisions;
  - action tracker;
  - approval processes on the existing workflow engine;
  - reports.
- **R4**:
  - profile picker and the ~120-type library (D3);
  - templates;
  - import upgrade;
  - financial tracking;
  - integration API;
  - saved views.
