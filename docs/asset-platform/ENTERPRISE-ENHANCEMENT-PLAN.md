# Enterprise asset management enhancement: audit and plan

Status: phase A live in v0.64.0 (7 Dec 2026); phase B released as v0.65.0. Later phases need approval.
Source: the "EdgeConnect — Enterprise Asset Management Enhancement" brief (sections 1–43).
Baseline: production v0.62.0 (asset platform phase 1 plus the redesign).

## 1. What already exists and is kept

| Area | Today | Verdict |
| --- | --- | --- |
| Master record | One `assets.assets` row per asset; `assetNumber` unique per organisation and immutable; kits (`parentAssetId`) | Keep. Every new view reads this row. |
| Configurable types | Nested `AssetCategoryDefinition`, owned by a management group; `AssetFieldDefinition` (text, number, date, select, yes/no; required; help text) with values in `Asset.attributes` | **This becomes "Asset Profiles".** Extend, do not add a second field system. |
| Custody | `AssetAssignment` ledger: one open row per asset, employee **or** location custodian, loan due date, condition at issue/return, receipt acknowledgement | Keep as the custody history. Extend (below). |
| Self-service | Employees see their assets; acknowledge receipt; report damage (`AssetEssReport`) | Keep; add missing / maintenance / return requests. |
| Clearance | Open custody blocks or flags separation (`employee-open-custody-policy`); Board holders | Keep; no automatic deductions (already the case). |
| Locations | Tree, types, codes, former names, aliases, duplicate flag, merge with redirect, QR labels | Keep unchanged. |
| Departments | Tree, name history, custodians and alternates, responsible department on assets | Keep unchanged. |
| Verification | Campaigns with a snapshot per line; observation never edits the asset; explicit reconcile | Keep; widen scope and methods. |
| Registration control | New assets are drafts approved by a second person (`RecordDraft`) | Keep for Standard and Advanced Add. |
| Disposal | Dispose / lost / stolen with confirmation; `archivedAt` | Keep as the lifecycle path; separate from deletion. |
| Access | Scoped grants (person, role, group × category, group, location, department) enforced in one place | Keep; add new actions to the same catalogue. |
| Documents | `AssetDocument` on `StoredFile` (receipt, photo, handover, other) | Keep; add kinds (warranty, approval, disposal, service report). |
| Reports | Register, outstanding returns, unassigned, warranty | Keep; add reports in phase I. |
| Audit | `AuditEvent` on every asset write | Keep; add the new event types. |

Live data is small: 7 assets (all assigned), 15 custody rows, no asset tags, no verification lines yet. Migration risk is low, but every migration stays additive.

## 2. Being built elsewhere (reuse, do not duplicate)

- **Universal Numbering Engine and Administrative Registry**: branch `claude/registry` (session "EdgeConnect Administrative Registry and Numbering", in progress, not merged). It has `NumberingSchemeVersion`, `NumberIssuance`, `RegistryRecord` (Board Note, Executive Council Note, …) and a registry search API. Asset numbering and asset ↔ registry links wait for it to land.
- **Field and display configuration**: the same branch has *employment* configuration (field definitions, display matrix, layout designer, register views). It is employment-specific, not a shared "Dynamic Field Manager". See decision D1.
- **Approvals and sign-off**: `ApprovalPolicyVersion` with the workflow engine, and the sign-off module. Disposal approval, transfers and custody acknowledgement use these.

## 3. Gaps against the brief

| Brief § | Gap | Fix |
| --- | --- | --- |
| 13 | One `status` (AVAILABLE, ASSIGNED, IN_REPAIR, RETIRED, LOST, STOLEN) mixes lifecycle, operation and assignment | Add `lifecycleStatus` and `operationalStatus`. Derive assignment status from the custody ledger and verification status from verification lines. Keep `status` in step during the transition. |
| 13 | Condition only NEW/GOOD/FAIR/POOR | Add EXCELLENT, DAMAGED, BEYOND_REPAIR, NOT_ASSESSED (enum values only). |
| 8 | Dates are exact or empty; empty is ambiguous | A precision column beside each historical date: EXACT, MONTH, YEAR, ESTIMATED, UNKNOWN, NOT_APPLICABLE. Existing filled dates stay EXACT; existing empty dates become "not recorded", never invented. |
| 8, 11 | `assignedAt` defaults to now, so a historical assignment looks newly issued | Add the original assignment date plus its precision. `createdAt` remains the date it was recorded. |
| 8, 15 | `purchaseCost` empty means both unknown and not entered | `costCertainty`: KNOWN, ESTIMATED, UNKNOWN, CONFIRMED_ZERO, NOT_APPLICABLE. Reports never sum unknown as 0. |
| 6 | No usage, mobility or custody classification | Three small configurable lists per organisation; profile defaults. |
| 7 | `locationId` is the only place | `locationId` = administrative home. Add recorded whereabouts (at home location, with custodian, authorised off-site, in transit, external repair, storage, not verified). |
| 4, 5 | One form; field definitions have no Standard/Advanced or section placement | Per-field flags: Standard Add, Advanced Add, section, order, width, Quick Facts, register column. Per-profile section and tab visibility. |
| 10 | Specifications only through custom fields | Ship profile templates (laptop, printer, AC, vehicle, licence, …) as definitions, not code. Add field types: unit, multi-select, secret-free validation. |
| 20 | Serial number unique but not normalised; tag not checked | Normalised identifier columns; unique where meant to be unique; similarity warnings at entry and import. |
| 21, 22 | No delete, void or restore | Dependency check, then hard delete (no protected history), void (soft) or restore. A deletion record keeps identity and reason. Numbers are never reused. Plus a "Deleted & voided records" page. |
| 17 | No maintenance records (only IN_REPAIR) | `AssetMaintenanceRecord` (scheduled, fault, repair, service report, cost, downtime). Last/next/total are derived. |
| 15, 16 | Purchase cost, warranty date and supplier only | Acquisition, financial and warranty/support fields. **No depreciation until the accounting policy is set (Q4).** |
| 18 | No risk or security fields | Optional profile fields, restricted by access. |
| 19 | Campaign scope is location, built-in category or type | Add department, custodian, usage and single asset; method per usage; custody confirmation kept distinct from physical sighting; portable assets not marked missing by room counts. |
| 24–28 | Asset page is one long detail view | Blue header with context actions, Quick Facts sidebar, tabs (Overview, Custody, Financials, Maintenance, Verification, Documents, History) shown by profile. Each fact shown in one place. |
| 31 | Register columns fixed; no saved views | Configurable columns and default views (assigned, workstation, personal issue, pooled, under repair, verification outstanding, historical). |
| 32 | Bulk receive form only | CSV/Excel import with mapping, preview, duplicate check, location/department reconciliation. |
| 33 | No registry links | Asset ↔ registry record links (many to many) once `claude/registry` is merged. |

## 4. Delivery plan (one release per phase, staging first, additive migrations)

| Phase | Content | Depends on |
| --- | --- | --- |
| **A. Foundation** (no visible change beyond labels) | Status split (lifecycle and operational status are derived from `status` in `asset-state.ts`, not stored, until phase C lets operations change them independently); condition values; date precision; historical assignment date; cost certainty; whereabouts; normalised identifiers; derived assignment and verification status; tests that nothing existing moved | — |
| **B. Registration** (v0.65.0) | Built: per-field Standard/Advanced Add and units; Standard/Advanced switch on one form and one service, no loss on switching; date precision and cost certainty inputs; record-history flag and source; duplicate serial/tag warning while typing and refusal at submit; seven field templates. Original scope: Profiles (extended categories) with Standard/Advanced flags; Standard Add and Advanced Add on one form and one service; switching without loss; unknown/approximate date and cost inputs; duplicate detection at entry; starter profile templates | A, D1 |
| **C. Classification and custody** | Usage, mobility and custody lists; Assignments tab (issue, loan, workstation, pool, department, external repair, transfer, return); historical assignments; off-site permission; accessories; ESS requests; clearance view | A |
| **D. Asset overview** | Header, Quick Facts, profile-driven tabs, duplication review | B, C, D3 |
| **E. Correction** | Dependency check, hard delete, void, restore, deleted and voided records page, duplicate merge | A |
| **F. Maintenance, finance, warranty, risk** | Maintenance records and schedules; acquisition, financial and warranty/support sections; risk fields; reminders | B; depreciation needs Q4 |
| **G. Verification** | Wider scopes, method per usage, custody confirmation, evidence, history-derived summary | C |
| **H. Registry and numbering** | Asset numbering through the engine; registry links on assets, acquisition and disposal | `claude/registry` merged |
| **I. Import, reports, data quality** | CSV/Excel import; the reports in §34; a data-quality workspace for unknown and missing information | B, C |

### Phases C and D combined (owner, 7 Dec 2026)

Built together as one release:

- **Classification lists** per organisation: usage (personal issue, shared, workstation, departmental, loan pool, infrastructure), mobility (fixed, portable, travels off-site, vehicle) and ownership (owned, leased, rented, donated, borrowed). Suggested values in one click; administrators rename, add and retire. A category can set defaults; the asset form preselects them.
- **Historical custody**: the assign form says how certain the start date is (exact, month, year, estimated, unknown). The record keeps when it was entered separately; days held are only counted from an exact date.
- **Asset overview** (the owner's concept): blue header with icon, name, "number · category", operational status and one ⋮ menu; tabs Overview, Custody, Financials, Verification, Documents, History; a plain Quick Facts column (serial, condition, usage, location, department, custodian, last verified); Overview cards Asset particulars, Technical specifications and Attention required. Each fact in one place. Self-service keeps a reduced view.

Left for a later C2: new assignment kinds (pool, department, external repair), off-site permission, accessories, employee requests, the clearance view, per-category tab layout and duplicate review.

Security, organisation isolation and regression suites run in every phase, not only at the end. The earlier phase-2 plan (workstations, movement approval, relocation programme) folds into C and G. The relocation programme stays parked until Q2 is answered.

## 5. Decisions needed

- **D1. One field system.** Assets already has category-based field definitions; employment configuration is a second, employment-only system. Options: (a) extend the asset one now and merge both later; (b) first generalise employment configuration into a shared field manager, then build assets on it. Recommendation: (b) for the *display/layout* part, which is generic; keep asset field definitions as the data part, to avoid a third system. This needs agreement with the session building employment configuration.
- **D2. First release scope.** Recommendation: A, then B.
- **D3. Overview concept (answered 6 Dec 2026).** The owner shared the concept. It is the target for phase D:
  - breadcrumb Assets / Register / AST-…;
  - a blue header with the type icon, the name, then "number · category", the operational status in plain text, and one ⋮ menu for the context actions;
  - tabs: Overview, Custody, Financials, Maintenance, Verification, Documents, History;
  - a plain Quick Facts column on the left (serial, condition, usage, location, department, custodian, last verified), with no cards;
  - on the right, white cards of two-column label/value rows: Asset particulars (manufacturer, model, ownership, mobility), Technical specifications (from the profile), and Attention required (for example "Original issue date is unknown. Current custody has been recorded separately.").
  
  Facts shown in Quick Facts are not repeated in the Overview cards.
- **D4. Hard delete.** Allowed in production at all, and for which role? Recommendation: organisation administrators only, never with protected history, always with a reason and a retained deletion record.
- **Q4 (open since phase 1).** Capitalisation threshold, depreciation method and useful-life defaults. Until then, financial fields record values and certainty but do no calculations.
