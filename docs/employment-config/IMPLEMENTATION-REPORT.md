# Employment Configuration — Implementation Report

Branch `claude/employment-config` (based on `release/v0.61.0`). Not merged, not deployed. This report covers the main specification ("Configurable Organisation and Employment Profiles") and the supplementary one ("Dynamic Register, Quick Facts and Overview Presentation"). Both are built as one system: one configuration document, one field catalogue, one renderer.

## 1. Existing functionality assessed

| Area | What we found | Decision |
|---|---|---|
| Contracts (`hr.employment_contracts`) | Typed columns for type, dates, probation, salary, allowances, gratuity, leave years and document. Payroll, gratuity, leave and sign-off all read these columns. | Left unchanged. The new configuration sits beside the contract and never feeds payroll, gratuity or leave. |
| Contract types | `FIXED_TERM`, `PERMANENT`, `TEMPORARY`, `PART_TIME`, `INTERNSHIP`, `CONSULTANCY`, `SECONDMENT`, `OTHER` | Each contract is mapped to an employment model. Only unambiguous cases are mapped silently; every other contract is flagged for review. |
| Contract page | `RecordShell`, `RecordBand` chips, `QuickFacts`, `CalmCard`, `SpanBar`, amendment history, documents, lifecycle | Same components and look, now driven by configuration. TURHC's layout is reproduced field for field. |
| Contracts register | Active/Expired, List/Board, sort keys, summary line, attention chips | Kept as the "Contracts" view. Existing links and sort keys behave as before. |
| Permissions | Capability catalogue (`prisma/access-catalog.ts`), role templates, frozen legacy grants | New codes added. Today's access is preserved by an additive grant. |
| Numbering | `core.numbering_sequences` | A new `EMPLOYMENT_RECORD` counter assigns `ER-000001` and onwards. |

## 2. Architectural decisions

- **Two separate concepts.**
  - The **operating model** (Public Service, State Enterprise, Statutory Authority, Private Enterprise, Custom) is only a starting template for the organisation's configuration.
  - The **employment model** is chosen per record: Fixed-term, Permanent, Temporary, Acting, Indefinite, Other contractual, Custom, plus models an administrator creates.
  - Changing the operating model never reclassifies a record. The workspace shows an impact preview before any template is applied.
- **Schema extension, not JSON conversion.**
  - Core contract fields stay typed columns.
  - Custom values live in `hr.employment_field_values` as typed columns (text, number, date, datetime, boolean, list, reference id), never as JSON blobs.
  - Only the presentation and behaviour configuration is a versioned JSON document (`hr.employment_config_versions`).
- **An employment record beside each contract.**
  - `hr.employment_records` holds the model, an immutable internal reference (`ER-…`) and the custom values.
  - The contract stays the source of truth for pay, dates and status.
- **Acting appointments are their own records.**
  - An acting appointment is a `CONCURRENT` record linked to the substantive record.
  - It has no contract, so payroll, gratuity and leave are untouched.
  - The substantive contract is never overwritten.
- **One renderer for every surface.**
  - `resolve-display.ts` turns configuration plus values into sections, rows (1–4 fields per row) and Quick Facts groups.
  - The contract page, acting appointments and the live preview all use it, so the preview cannot drift from the real page.
- **Field access is enforced on the server.** Every field has an access level: `ALL`, `REMUNERATION` or `HR_ONLY`.
  - Restricted values are removed from the data before rendering, so they are never sent to the browser.
  - This applies to the overview, Quick Facts, register columns, the board payload, reports, exports and the download route.
- **Protected fields.** Fields that payroll, gratuity or legal records depend on (start date, base salary and others) cannot be hidden or made optional, whatever a layout says.
- **Versioned configuration.**
  - The lifecycle is draft → preview → validate → publish, and any earlier version can be restored.
  - Each publish is classified INITIAL, BEHAVIOUR or PRESENTATION and stores a snapshot of the fields.
  - There is one draft and one published version per organisation, enforced by partial unique indexes.

## 3. Database changes

Migration `prisma/migrations/20261226090000_employment_configuration/migration.sql` is **purely additive**:
- It creates no constraint on, and alters no column of, any existing table.
- Its only writes outside the new tables are inserts, each guarded by `ON CONFLICT DO NOTHING` / `NOT EXISTS`.

| New table (`hr`) | Purpose |
|---|---|
| `employment_models` | Per-organisation models (system and admin-created): record kind, has end date, legacy contract type |
| `employment_field_definitions` | Custom field catalogue: 17 types, options, validation, access level, default section, library flag |
| `employment_records` | One per contract, or a standalone acting record. Holds model, `ER-` reference, review flag and reason, classification source, plus concurrent-only columns |
| `employment_field_values` | Typed custom values, unique per (record, field) |
| `employment_config_versions` | DRAFT / PUBLISHED / SUPERSEDED documents, with version number, change class and field snapshot |
| `employment_register_user_views` | Users' saved register views |

The migration also inserts:
- system models for every organisation;
- inactive reference-library fields (personnel file, establishment, board approval, salary scale, increments, pension, retirement);
- one employment record per existing contract;
- the `EMPLOYMENT_RECORD` counter;
- four permissions:
  - `contracts.remuneration.view`
  - `employment_config.view`
  - `employment_config.manage`
  - `employment_config.publish`

Grants that keep today's behaviour:
- `contracts.remuneration.view` goes to every role holding `contracts.view`, `contracts.manage` or `people.manage`.
- `employment_config.view` goes to roles that manage contracts.

### Rollback

Use this only before anyone has entered data that must be kept. Take a backup first. In order:

```sql
BEGIN;
DROP TABLE "hr"."employment_register_user_views", "hr"."employment_config_versions",
           "hr"."employment_field_values", "hr"."employment_records",
           "hr"."employment_field_definitions", "hr"."employment_models";
DELETE FROM "core"."numbering_sequences" WHERE "sequenceCode" = 'EMPLOYMENT_RECORD';
DELETE FROM "core"."role_permissions" WHERE "permissionId" IN (
  SELECT "id" FROM "core"."permissions" WHERE "code" IN
  ('contracts.remuneration.view','employment_config.view','employment_config.manage','employment_config.publish'));
DELETE FROM "core"."permissions" WHERE "code" IN
  ('contracts.remuneration.view','employment_config.view','employment_config.manage','employment_config.publish');
DELETE FROM "public"."_prisma_migrations" WHERE "migration_name" = '20261226090000_employment_configuration';
COMMIT;
```

Then redeploy the previous image. No existing row is changed by the migration, so nothing else needs restoring.

## 4. Migration results

Tested on a restored copy of the anonymised staging backup in a throw-away Postgres container:
- The migration applied cleanly.
- A second run was a no-op (no errors, no duplicates).
- `npm run check:employment-records` (new, read-only) reported:

| Check | Result |
|---|---|
| Contracts / employment records | 24 / 24 |
| Mapping | FIXED_TERM → Fixed-term: 22; TEMPORARY → Temporary: 2 |
| Flagged for review | 0 (every contract was fixed-term or temporary with an end date) |
| Structural issues | none (no missing or duplicate records, references unique, counter ahead) |
| Roles that open contracts but lack remuneration access | 0 (7 grants) |

When other data has contracts that are unclear, they are flagged rather than guessed:
- permanent with no end date;
- fixed-term without an end date;
- any other type.

Nothing is invented: no dates, references, scales or approvals. The flagged records are counted on the Models tab of the workspace, and the record page shows a review note.

## 5. New configuration capabilities

**Settings → Employment configuration** (`/settings/employment`) opens the workspace. Tabs:

- **General**
  - Operating-model template, with an impact preview before it is applied.
  - Organisation defaults.
  - Identification mode (Internal / Automatic / Manual / Hybrid). The internal `ER-` reference is immutable whichever mode is chosen.
  - Empty-field display.
  - Register summary.
  - Milestone windows and terminology.
- **Models**: system and admin-created models, with record and review counts. A new model is offered on forms only after it is published.
- **Fields**
  - Custom field manager: 17 types, options, validation, access level, default section and date window.
  - Label overrides for standard fields.
- **Display**: a matrix of field × model, with visibility (hidden / optional / required), read-only on the form, and show-when conditions.
- **Layouts**, per model:
  - header chips;
  - Quick Facts groups, independent of the overview;
  - overview sections and rows, 1–4 fields per row.

  Fields move by drag and drop, with arrow buttons as the keyboard alternative. A live preview uses the real renderer on synthetic data, with toggles for viewer (HR / staff), empty values and viewport.
- **Register**:
  - organisation views (State Enterprise / Public Service / Combined / custom), a default view, and whether users may save personal views;
  - columns (up to 12) with heading overrides, model filter, inclusion of acting appointments, and an initial sort.
- **History**: published versions with their change class. Any version can be restored into the draft.

## 6. Updated interfaces

- **Contract form** (create / edit / amend / renew):
  - model selection;
  - configured custom fields with conditional visibility, enforced again on the server;
  - FILE uploads.

  Amendment controls are unchanged.
- **Contract page** — header chips, Quick Facts, overview sections and milestones all come from the configuration:
  - the timeline shows no bar when there is no end date;
  - the gratuity section appears only when it applies;
  - allowances are unchanged;
  - leave entitlement is shown when there are leave years;
  - FILE values link to an access-checked download.
- **Acting appointments**: create, edit, close and view under the employee's Contracts tab. They are listed beside contracts and linked to the substantive record.
- **Contracts register**:
  - a view switcher with organisation and personal views, plus a Customise panel;
  - configured columns, including custom fields;
  - a milestone badge;
  - a summary line that adapts to the organisation type.

  List/Board and Active/Expired work in every view. The "Contracts" view is the existing register.
- **Contract history, amendment tabs and contract expiry report** (page, print, export): pay columns are removed for viewers without remuneration access.

## 7. Security controls

| Control | Where |
|---|---|
| `employment_config.view` / `manage` / `publish` | Workspace page and every configuration action (server-side `requireActor`) |
| `contracts.remuneration.view` | Overview, Quick Facts, register columns and board payload, contract history, amendment tabs, contract expiry report (page, print, export). Values are removed on the server. Employees always see their own pay. |
| Field access level (`ALL` / `REMUNERATION` / `HR_ONLY`) | Capture (a user is never asked for a field they may not read), display, register columns (dropped, not blanked), FILE download route |
| Organisation scoping | All loaders, actions and reference checks; reference values are validated against the organisation |
| Board staff-only rule | Employee reference pickers and name resolution use `staffOnlyEmployeeWhere()` |
| Downloads | `/people/employees/:id/employment-records/:recordId/files/:fieldKey`: record access and field access are both checked, anything else returns 404, and each download is audited |
| Audit | Every configuration change, publish, restore, model and field change, record value change and acting-appointment action. Sensitive values are logged as "(recorded)". |
| Hiding never deletes | Hiding a field or section never removes stored values. A hidden value with a stored entry is kept and shows again when re-enabled. |

## 8. Tests performed and results

- **Unit tests**: `npx vitest run` passed **2548 / 2548** across 365 files. This includes 45 employment-configuration tests:
  - `lib/employment-config.test.ts`
  - `lib/presentation.test.ts`
- **Typecheck**: `tsc --noEmit` is clean.
- **Lint**: clean on every changed file, except two warnings that were already present in `employment-contract-form.tsx`.
- **Migration**: applied twice on the staging data copy (see §4), then applied by the app on staging at start-up (24 / 24 records).
- **Production image**: built through the host guard (`turhc-connect-app:employment-config`, 210 s) and deployed to staging on refreshed, anonymised data.
- **Staging E2E**, on 2026-12-06:
  - **Default suite:** 143 passed. Two navigations failed with `net::ERR_TOO_MANY_RETRIES` (edge proxy connection drops, not assertions); both spec files then passed in full (15 / 15).
  - **New spec** `e2e/staging-employment-config.spec.ts` (5 / 5):
    - the workspace and register List/Board views work;
    - a custom field is created, captured for fixed-term contracts and published;
    - a value entered on a contract persists after reload;
    - hiding the field removes it from the page and keeps the value, which shows again when the field is re-enabled;
    - the file route returns 404 for an unknown record.

    It is now part of the default suite.
  - **Asset specs**, run separately:
    - asset-platform: 5 / 5;
    - departments and locations: 10 / 10;
    - classify, alone on a fresh staging: 2 passed and 1 failed. The failing test needs assets without a responsible department, and the latest backup has none ("0 without one") because production's assets are already classified. The failure comes from the data, not this change.
- **Guard tests**: several existing repository guards (frozen role grants, Board staff-only, read-only boxes, settings hub) initially failed and now pass. The new grants are declared as later additive grants, following the existing precedent.

### Main specification scenarios

| # | Scenario | Coverage |
|---|---|---|
| 1 | TURHC fixed-term | Built-in configuration reproduces the existing page (unit). The migration maps all 24 staging contracts as fixed-term or temporary. |
| 2 | Permanent appointment | Template hides expiration, gratuity and contract number. Salary scale and increments are shown when recorded (unit). |
| 3 | Mixed models | Each record resolves its own model layout (unit) |
| 4 | Acting appointment | Overlap guard; substantive record untouched; separate pages. **No E2E yet.** |
| 5 | Custom field (Cabinet Minute Reference) | Required for one model, optional for another (unit). Created, published, entered and persisted after reload (staging E2E). |
| 6 | Hide a field with data | Hidden, value kept, shown again when re-enabled (staging E2E) |
| 7 | Required validation | Front end and back end (unit for the back end) |
| 8 | Permissions | Server-side removal on all surfaces listed in §7; download route 404s |
| 9 | Historical integrity | The migration changes no existing row. Publishing never rewrites records. |
| 10 | Regression | Full unit suite and the staging E2E suites pass (see above) |

### Supplementary tests 1–20

Covered by unit tests: 1, 2, 3, 5, 6, 7, 8, 10, 11, 13, 18 (register, overview, Quick Facts and expiry report).

By construction, these areas' code is unchanged: 14 (leave), 15 (allowance amendments), 16 (gratuity) and 17 (payroll). Nothing in them reads the new tables.

Covered by staging E2E: 9, 10, 12 (List/Board), 20 (existing suites over the real anonymised records).

Not yet covered by an automated browser test: 4 (acting appointments) and 19 (responsive layout: container queries at 44rem and 22rem). Both need a manual check on staging.

## 9. Remaining limitations

- **No production change has been made.** Production deployment needs explicit approval.
- **Still to check by hand on staging:** acting appointments (create, overlap guard, close), narrow screen widths, and a viewer without remuneration access.
- **Acting allowance is display-only.** Payroll does not pay it; it still has to be entered as a payroll allowance.
- **Salary scale and increments are reference-only.** Increments are not applied automatically.
- **Pension is display-only.** There is no estimate or eligibility check.
- **Leave presentation only.** The leave section shows existing entitlements. Alternative accrual modes (for example public-service annual accrual) are not calculated.
- **Document-expiry milestones** are supported by the milestone engine, but there is no source data yet.
- **Custom fields are not in reports, exports or global search yet.** They appear on the record, Quick Facts and register only. Because of this they cannot leak through those channels, but they cannot be reported on either. The field's `filterable` flag is stored, but register filtering on custom fields is not built yet.
- **Data entry:** a role holding only `contracts.view` still cannot open contract pages (existing behaviour, unchanged). Remuneration was granted to it anyway, for consistency.

## 10. Unsupported employment rules needing implementation or verification

- Paying an acting allowance through payroll, and its tax and NIS treatment.
- Automatic salary-scale increments and incremental-point progression.
- Pension eligibility, contributions and retirement calculations. The scheduled retirement date is recorded, not calculated.
- Public-service leave accrual rules, and leave for indefinite or permanent staff without contract years.
- Confirmation of appointment after probation. A probation end date in the past is shown as "probation ended", never as "confirmed".
- Gratuity rules for models other than fixed-term (currently driven only by the contract's existing gratuity flag).

---

## Supplementary requirements: summary

**Implemented:**
- Configurable register views: organisation views, a default view, personal views, columns, model filter, acting appointments and initial sort.
- Quick Facts configured independently of the overview.
- A reusable row renderer with 1–4 fields per row.
- The display configuration matrix.
- A layout designer with drag and drop, keyboard alternatives and a live preview through the real renderer.
- Conditional sections:
  - the timeline never fabricates an expiry;
  - leave is shown only when there are leave years;
  - allowances are unchanged;
  - gratuity appears only when it applies;
  - salary scale and pension are recorded only.
- Universal milestones (upcoming / due soon / overdue / completed / none) with configurable terminology. An expired probation is not shown as a confirmation.
- Configurable header chips.
- A register summary that adapts to the organisation type.
- Custom fields on the record, Quick Facts and register.
- Configuration precedence: protected rules, then model layout, then organisation defaults.
- An operating-model impact preview that never reclassifies records.
- Amendment controls kept.
- Settings consolidated under one workspace.
- TURHC backward compatibility.

**Components reused:**
- `RecordShell`, `RecordBand` and `RecordBandChip`, `QuickFacts` and `QuickFactsGroup`, `CalmCard`, `SpanBar`
- the `.nx-dl-item` styles
- `DataTable`, the existing register cells and sort keys, the Kanban board
- `ContractGratuityPanel` and the leave entitlement card
- capability helpers, audit metadata, the numbering sequences and the stored-file helpers

**Database changes:** see §3 (one additive migration).

**Regression results:** see §8. Unit tests, typecheck, lint, the production build and the staging E2E suites pass. The one classify failure is caused by the data.

**Outstanding limitations:** see §9 and §10.
