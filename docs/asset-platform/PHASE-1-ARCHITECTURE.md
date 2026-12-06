# EdgeConnect Asset Platform — Phase 1 assessment and architecture

**Date:** 2026-12-06
**Baseline inspected:** `origin/feature/tt-paye-phases` (v0.55.0)
**Status:** Design only. Nothing in this document is implemented yet, and no test results are claimed.
**Companions:** [`../asset-modernization-assessment.md`](../asset-modernization-assessment.md), [`../asset-modernization-roadmap.md`](../asset-modernization-roadmap.md), [`../authz-matrix.md`](../authz-matrix.md)

This covers deliverables 1–8 of the brief (assessment, audit, gaps, data model, management groups,
authorization, departments and locations, migration). It adds one requirement the brief did not
spell out: **the organisation may move to a new building where the spaces have different names,
and rooms in the current building may be renamed or renumbered.** Section 7 designs for that.

---

## 1. Existing architecture (what we build on)

| Layer | Today | Verdict |
| --- | --- | --- |
| App | Next.js 16 modular monolith; `app/assets/**`, `src/modules/assets/{actions,data,lib,services,components}` (~160 files) | Keep and extend |
| Data | Postgres via Prisma 7; schemas `core`, `hr`, `assets`, `audit` | Keep; all changes additive |
| Register | `assets.Asset` with fixed enums `AssetCategory` (5 values) and `AssetType` (10 ICT values) | Enhance — enums are the main ICT lock-in |
| Custody | `AssetAssignment`: one open row per asset, employee **xor** location; advisory lock `asset-custody`; integrity script `npm run check:custody` | Keep as the custody ledger; widen |
| Kits | `Asset.parentAssetId` (desktop + monitors) | Keep; becomes a component link inside a Workstation |
| Locations | `core.Location`: flat, `code` + `name` + free-text `locationType`; `EmployeeWorkLocation` (announcements) | Enhance — no hierarchy, no name history |
| Org | `hr.Department` (flat, no manager / cost centre), `hr.Position` (unique per `department + title`), `EmployeeAssignment` (effective-dated, `isCurrent`, `isActing`) | Enhance; reuse assignments as the holder history |
| Dormant | `core.BusinessUnit` (hierarchical, effectively unused) | Do **not** build on it — avoid a second org tree |
| AuthZ | Roles → permissions; `assets.view` / `assets.manage` are org-wide; `ASSET_OFFICER` role; feature flag `assets` | Enhance — needs scoped grants |
| Workflow | `WorkflowDefinition/Instance/Task/Delegation`, `ApprovalPolicyVersion` (processKey routes), backup approvers | Reuse for transfer / disposal approvals |
| Documents | `StoredFile` (retention, legal hold, versions) + `AssetDocument` (4 kinds) | Reuse; widen kinds and attach targets |
| Audit | `audit.AuditEvent` with old/new JSON | Reuse; add a relationship ledger for "as of" reporting |
| Jobs / notify | Warranty expiry, overdue loans, Board returns, monthly count snapshots | Reuse; route by management group |
| ESS | `/me/assets`, receipt acknowledgement, damage report (`AssetEssReport`) | Keep; extend to faults and corrections |
| Lifecycle | Onboarding `ASSIGN_EQUIPMENT`; offboarding `RETURN_ASSETS` hard-blocks while custody is open | Keep; make the block distinguish custody from location/position assets |
| Reports | Register, outstanding returns, unassigned, warranty (screen, print, Excel) | Keep; apply the new scope filter |
| Labels | QR encodes an opaque lookup URL (not the name) | Good foundation for renames — keep |

## 2. Capability audit

| Capability | State | Notes |
| --- | --- | --- |
| Asset registration | Fully implemented (ICT) | New, edit, bulk receive, auto numbers via `NumberingSequence` |
| Asset categories | Requiring enhancement | Hard-coded enums; no subcategories; no per-category fields |
| Technical specifications | Partially implemented | `computerName`, manufacturer, model only |
| Serial numbers | Requiring correction | `@@unique([organizationId, serialNumber])` is fine but optional serials must stay optional for furniture (they are) |
| Brands and models | Partially implemented | Free text, no catalogue |
| Warranty | Partially implemented | `warrantyEndsOn`, supplier text, expiry job; no provider/terms/claims |
| Assignments | Requiring enhancement | Single "holder" concept conflates use, custody and location |
| Employee profiles | Fully implemented | Assets tab, ESS page |
| Employment contracts | Fully implemented | Not asset-relevant beyond separation date |
| Departments | Requiring enhancement | Flat; no parent, manager, custodians, cost centre, name history |
| Job positions | Requiring enhancement | Title-per-department; may have several holders, so it is not a unique seat (see open question Q1) |
| User accounts / auth | Fully implemented | MFA policy exists |
| Roles and permissions | Requiring enhancement | No category / department / location scope; no field-level control |
| Approval workflows | Requiring integration | Engine exists; assets don't use it |
| Notifications | Requiring integration | Asset jobs notify `assets.manage` holders org-wide, not the responsible group |
| Document storage | Requiring integration | `AssetDocument` only on assets; no transfer/verification/location attachments |
| Audit trail | Partially implemented | Events exist; no effective-dated relationship history for "as of" reports |
| Reporting | Partially implemented | Four reports; no scope filtering beyond org |
| Employee self-service | Fully implemented (custody) | Needs "uses vs holds vs office" distinction |
| Financial information | Partially implemented | `purchaseCost` + currency only; sits on the main row (cannot be field-restricted structurally) |
| Maintenance | Missing | Only `status = IN_REPAIR` |
| Verification | Partially implemented | Campaigns with snapshot + observe ≠ reconcile; scope only by location/enum |
| Locations | Requiring enhancement | Flat; duplicates possible; no aliases, merge, name history, QR |
| Workstations | Missing | Kit parent/child approximates it |
| Duplicated | `BusinessUnit` vs `Department` (two org trees) | Pick `Department`, leave `BusinessUnit` dormant |

## 3. Gap summary (ranked by what blocks everything else)

1. **Scoped authorization** — every other feature (furniture officer, ICT officer, passports, QR, reports) depends on one server-side scope filter. Today a viewer sees everything.
2. **Configurable categories and management groups** — needed before any non-ICT asset can be registered sensibly.
3. **Location hierarchy with stable identity, name history and relocation** — needed before furniture/facilities, and before any building move.
4. **Independent relationships** — split "holder" into custody, authorised use, location, workstation, position, department.
5. **Department hierarchy and custodians.**
6. Everything in brief phases 3–6 (association engine, passports, maintenance, finance, replacement, AI) builds on 1–5.

---

## 4. Proposed data relationship model

Principles: one `Asset` row per physical item; every relationship is **effective-dated** and kept;
current values on `Asset` are a **cache** of the open relationship rows, written in the same
transaction (the same pattern `Employee.departmentId/positionId` already uses with
`EmployeeAssignment`). All new tables are additive; no existing column is renamed or overwritten.

```
Organization
 ├─ Department (+ parentId, kind DIVISION|DEPARTMENT|UNIT|SECTION|TEAM, costCentre, managerPositionId)
 │   ├─ DepartmentName (effective-dated name/code history)
 │   └─ DepartmentAssetRole (custodian | alternate | asset officer | tech authority → employee, effective-dated)
 ├─ Position (existing) ── PositionResourceProfile → ResourceEntitlement lines
 ├─ Location (+ parentId, kind, lifecycleStatus)            ← physical, stable identity
 │   ├─ LocationName (effective-dated)      ← renames / renumbering
 │   ├─ LocationAlias (search + duplicate detection)
 │   └─ LocationRedirect (merge of duplicate records)
 ├─ Space (functional designation, e.g. "General Manager's Office")
 │   └─ SpaceOccupancy (Space → Location, effective-dated)   ← survives building moves
 ├─ RelocationProgramme → RelocationSpaceMap → RelocationAssetPlan
 ├─ Workstation (→ Location, Space?, Position?, Department) ── WorkstationUse (employee, effective-dated)
 ├─ AssetManagementGroup ── AssetGroupMember
 ├─ AssetCategoryDefinition (tree; owning group; defaults) ── AssetFieldDefinition
 ├─ AssetAccessGrant (subject → actions × scope)
 └─ Asset (existing + new FKs)
     ├─ AssetAssignment (existing custody ledger, + custodyKind)
     ├─ AssetRelationship (effective-dated: GROUP|DEPARTMENT|LOCATION|WORKSTATION|POSITION|AUTHORISED_USER)
     ├─ AssetFinancialProfile (1:1, separate so it can be withheld structurally)
     ├─ AssetMovement → AssetMovementLine (transactions that change relationships)
     ├─ AssetDocument (existing, widened)
     └─ AssetVerificationLine (existing)
```

### 4.1 New columns on `Asset` (all nullable or defaulted; backfilled, never overwriting)

| Column | Purpose |
| --- | --- |
| `categoryDefinitionId` | Configurable category (replaces enum over time; enums kept read-only until retired) |
| `managementGroupId` | Managing authority. Defaults from category; changing it is a controlled transaction |
| `responsibleDepartmentId` | Accountable department |
| `homeLocationId` | Registered location (existing `locationId` keeps meaning "current custody location" until Phase 2 cut-over) |
| `workstationId`, `positionId` | Cache of open relationship rows |
| `trackingMode` | `INDIVIDUAL` · `QUANTITY` · `CONSUMABLE` |
| `assignmentModel` | `LOCATION` · `WORKSTATION` · `POSITION` · `PERSONAL` · `DEPARTMENT` · `POOL` · `LOAN` · `STORAGE` |
| `mobility` | `FIXED` · `STATIONARY` · `PORTABLE` · `MOBILE` |
| `offsitePolicy` | `ON_SITE_ONLY` · `NEEDS_APPROVAL` · `AUTHORISED` · `TEMPORARY` · `PROHIBITED` · `NOT_SET` |
| `physicalStatus` | `AT_LOCATION` · `RELOCATED_TEMP` · `CHECKED_OUT` · `OFF_SITE` · `IN_TRANSIT` · `UNDER_REPAIR` · `IN_STORAGE` · `UNCONFIRMED` |
| `lastVerifiedLocationId`, `lastVerifiedAt` | Confirmed vs assumed location — never shown as confirmed unless verified |
| `attributes` (JSONB, GIN) | Category-specific fields, validated server-side against `AssetFieldDefinition` |
| `sensitivity` | `STANDARD` · `RESTRICTED` (e.g. executive ICT) |

`AssetAssignment` gains `custodyKind`: `PERSONAL_CUSTODY` · `AUTHORISED_USE` · `LOAN` · `LOCATION` · `DEPARTMENT` · `POOL`.
Only `PERSONAL_CUSTODY` and `LOAN` create return obligations. The "one open row per asset"
invariant applies to exclusive kinds; `AUTHORISED_USE` may coexist with a location assignment.

---

## 5. Asset management groups

`AssetManagementGroup(code, name, description, responsibleDepartmentId, primaryOfficerEmployeeId, isActive)`
`AssetGroupMember(groupId, userId, memberRole PRIMARY|ALTERNATE|OFFICER|VIEWER, effectiveFrom, effectiveUntil, delegatedByUserId)`

- Seeded: ICT, Furniture & Office Equipment, Facilities, Fleet, Health & Safety. Admins add more in the UI.
- Each `AssetCategoryDefinition` has exactly one owning group. An asset's group defaults from its category.
- Membership alone grants nothing; it is a convenient **subject** for grants (section 6). This keeps
  "an officer can't automatically manage everything in their own department" true.
- Notification routing (warranty, maintenance, onboarding requirements) targets the group's
  primary + alternates, not every `assets.manage` holder.

## 6. Authorization design

### 6.1 Grant model

```
AssetAccessGrant
  subject:  userId | roleId | managementGroupId (members)
  actions:  set of ACTION codes (below)
  scope:    categoryIds[]? groupIds[]? departmentIds[]? locationIds[]? (null = any; locations include subtree)
  fieldTiers: CORE | TECHNICAL | TECHNICAL_SENSITIVE | FINANCIAL_READ | FINANCIAL_WRITE | CUSTODY_PERSONAL
  includeRestricted: boolean   (may see sensitivity = RESTRICTED)
  effectiveFrom / effectiveUntil, delegatedFromGrantId?, reason
```

Actions: `view`, `register`, `edit`, `edit_technical`, `assign`, `manage_workstations`,
`authorise_offsite`, `transfer`, `receive`, `verify`, `maintain`, `view_cost`, `edit_financial`,
`manage_depreciation`, `recommend_replacement`, `recommend_disposal`, `approve_disposal`,
`report`, `export`, `manage_documents`, `configure_categories`, `manage_permissions`,
`manage_locations`, `run_relocation`.

### 6.2 Evaluation rules

1. **Deny by default.** No grant → no access, including counts.
2. **Within a grant, AND:** action ∈ actions **and** category ∈ scope **and** group ∈ scope **and** department ∈ scope **and** location ∈ subtree scope.
3. **Across grants, OR per action:** a user's effective permission for an action is the union of grants that contain that action. Grants are never merged into one wider grant (a furniture-anywhere grant plus an ICT-in-Finance grant does **not** give furniture-in-Finance-only plus ICT-anywhere).
4. **Restricted assets** need `includeRestricted` on the matching grant.
5. **Field tiers** are evaluated per asset using only the grants that already matched that asset.
6. **Moves across scope** (category, group, department, location changes) require the action in **both** the source and target scope. That closes the "reclassify it into my scope" bypass.
7. **Employee self-grant** is implicit and narrow: assets where the employee holds open `PERSONAL_CUSTODY`/`LOAN`, is an `AUTHORISED_USE` user, or uses the workstation — tiers `CORE` + their own custody record only.
8. **Delegation** creates a child grant no wider than the parent and ending no later than it; revoking the parent revokes children.
9. Grant creation, change, delegation and revocation write `AuditEvent` rows with old/new values.

### 6.3 One enforcement point

`src/modules/assets/authz/asset-scope.ts` compiles a user's grants into a Prisma `where` per action
(`assetScopeWhere(caps, "view")`). Every list, detail, search, count, sum, export, report, QR lookup,
passport and bulk action uses it; field tiers are applied by a single `projectAsset(row, tiers)`.
A unit test fails the build if any `prisma.asset.*` call outside the module's data layer skips it.
Financial data lives in `AssetFinancialProfile`, so a query that forgets the projection still
cannot leak cost — it was never selected.

### 6.4 Backward compatibility

On migration, current `assets.view` holders get an all-scope `view` grant and `assets.manage` holders
an all-scope full grant. Day-one behaviour is unchanged; administrators then narrow grants.
`requireAssetsViewAccess` keeps working as the coarse gate in front of the scoped filter.

---

## 7. Departments, locations — and moving building

### 7.1 Department hierarchy

`Department` gains `parentId`, `kind`, `costCentre`, `budgetRef`, `managerPositionId`.
Renames go to `DepartmentName` (effective-dated) instead of overwriting history.
Custodians/officers live in `DepartmentAssetRole` (employee, role, dates) — an employee may hold
roles in several departments. Deactivation and merges never cascade into asset rows; assets keep
their `AssetRelationship(DEPARTMENT)` row until an explicit transfer.

### 7.2 Physical location registry

`Location` becomes a tree: Site → Building → Floor → Zone → Room/Office → Workstation area/Storage.

- `id` is the identity. `code` is unique per org and **never reused**; the human name is not part of identity.
- Name uniqueness is per parent, so "Conference Room" can exist on two floors; the UI always shows the path
  (`HQ › Level 3 › Conference Room`).
- Creation is controlled (`manage_locations`); others raise a location request. Duplicate detection
  checks name, aliases and room number within the same parent before insert.
- Merge of true duplicates (same physical room recorded twice) moves relationships to the survivor in
  one transaction and keeps a `LocationRedirect`; old IDs, links and QR codes resolve to the survivor.

### 7.3 Three different things that look like "the room changed"

The design separates them because each needs different handling:

| Situation | What it really is | How it is recorded | Asset rows touched? |
| --- | --- | --- | --- |
| Room renamed or renumbered in the same building ("Room 204" → "Finance Suite B") | Same physical place, new label | New `LocationName` row (effective-dated); old name kept as an alias | **No** |
| Two records found for one room | Data error | Location merge with redirect | Relationships repointed, history kept |
| Organisation moves to a new building | Different physical places | New `Location` records + a **Relocation programme** | Yes, but only through movement transactions |

The rule that makes this safe: **a location record is never renamed to point at a different physical place.**
If the old building's "Board Room" were simply renamed "Level 5 Boardroom" in the new building,
every historical report would claim past assets were in a building they never entered.

### 7.4 Functional spaces (why a move does not break positions and passports)

Positions and departments are linked to a **Space** — "General Manager's Office", "Server Room",
"Central Store" — not directly to a room. `SpaceOccupancy` says which physical `Location` serves
that space, with dates:

```
Space "General Manager's Office"
  2019-03-01 → 2027-04-30   Old HQ › Floor 3 › Room 301
  2027-05-01 → (open)       New Tower › Level 8 › Suite 8A
```

So after a move the GM position still points at "General Manager's Office", the passport resolves
to Suite 8A, and an "as of 2026" report shows Room 301. Space names can also be renamed (name history)
without touching anything else.

### 7.5 Relocation programme

```
RelocationProgramme(name, fromLocationIds[], toLocationIds[], status DRAFT|PLANNED|IN_PROGRESS|COMPLETED|CANCELLED,
                    plannedStart, plannedEnd, waves[], ownerUserId)
RelocationSpaceMap(programmeId, fromLocationId, toLocationId?, mapping ONE_TO_ONE|SPLIT|MERGE|NO_SUCCESSOR,
                   spaceId?, defaultDisposition)
RelocationAssetPlan(programmeId, assetId, disposition MOVE|STAYS|STORE|DISPOSE|DECIDE_LATER,
                    targetLocationId?, targetWorkstationId?, wave, decidedByUserId, status PLANNED|PACKED|IN_TRANSIT|RECEIVED|EXCEPTION)
```

Flow:

1. **Model the new building** — create its locations (or import a floor/room CSV). Nothing points at them yet.
2. **Map spaces** — old room → new room. Supports one-to-one, split (one open-plan area becomes three rooms),
   merge (two offices become one) and no successor (storeroom closed). Each mapping can also move a functional
   Space, so "General Manager's Office" re-points on the go-live date.
3. **Plan assets** — the system proposes a disposition per asset from mapping + mobility:
   `FIXED` → `STAYS` (installed HVAC, fixtures, owned by the building or landlord); `STATIONARY`/`PORTABLE`
   → `MOVE` to the mapped room; workstation components follow their workstation; `MOBILE` items in
   personal custody are **not** moved (custody doesn't change, only the base office does). Each management
   group confirms only the assets in its own scope; proposals are never applied unreviewed.
4. **Move day** — scanning a packed asset sets `physicalStatus = IN_TRANSIT`; scanning it at the destination
   room's QR creates the `AssetMovement` and closes/opens the `LOCATION` relationship rows. Location is not
   changed until receipt is confirmed.
5. **Destination verification** — a verification campaign scoped to the programme lists what is expected per
   new room; anything unscanned becomes a discrepancy, not a silent assumption.
6. **Close** — old rooms go to `VACATED` (never deleted). Assets that stayed behind are either transferred
   with the premises (a disposal method `TRANSFER_WITH_PREMISES`, with approval) or kept on the register at
   the vacated location if still owned.

Supported variations: phased waves, partial moves (some departments stay), temporary decant space,
moving back, and old and new buildings both active during overlap.

### 7.6 Labels and QR across a move

- Location QR codes encode an opaque location ID → a **rename never requires relabelling**.
- New building rooms get new labels (new physical places).
- Scanning an old-building label after the move shows "Vacated — succeeded by Suite 8A" using the space
  map, still subject to the scanner's permissions.
- Asset numbering conventions (`ICT-LAP-2026-0001`) are category-based and never embed a room or building,
  so a move never forces retagging.

### 7.7 Search and reports after a move or rename

- Search matches current names, past names and aliases: "Room 301" still finds the GM's office (labelled
  "formerly").
- "As of" reports resolve the location name that was in effect on the report date, with the current name in
  brackets when it differs.
- Department relocation (brief scenario F) is the same mechanism with a single department in scope.

---

## 8. Existing data migration plan

Constraint: additive only — no existing value is changed or deleted (hand-entered data is preserved).

| Step | Action | Data change |
| --- | --- | --- |
| M1 | Create new tables and nullable columns | Schema only |
| M2 | Seed management groups and category definitions; map enums: `COMPUTER_EQUIPMENT`/`MOBILE_DEVICES` → ICT, `FURNITURE` → Furniture, `OFFICE_EQUIPMENT`/`OTHER` → **review queue** | Writes new columns only |
| M3 | Locations: existing flat rows become children of a placeholder site/building awaiting confirmation; current names copied into `LocationName` as the first name row | New rows only |
| M4 | Custody: existing open employee assignments get a **proposed** `custodyKind` (laptop/phone/tablet → `PERSONAL_CUSTODY`; desktop/monitor/dock/keyboard/mouse → `AUTHORISED_USE` + workstation candidate) flagged *unconfirmed*; location assignments → `LOCATION` | Proposal columns; nothing is treated as confirmed custody until reviewed |
| M5 | `offsitePolicy = NOT_SET` for all existing assets — no laptop is auto-authorised off-site | New column |
| M6 | Kits: each parent with children becomes a workstation **candidate** | Proposal rows |
| M7 | Grants: map current `assets.view` / `assets.manage` holders to all-scope grants | New rows |
| M8 | Classification wizard (UI): officers confirm or correct proposals in bulk, scoped to their groups | Writes confirmed values + audit |

Each step is a separate migration plus an idempotent script with a dry-run report. Rollback: the new
tables/columns can be dropped without touching original data; the app reads the enums until M8 is complete.
Run on staging with a production copy first; `npm run check:custody` before and after.

---

## 9. Delivery plan

Each slice is shippable and released one at a time.

| Slice | Content | Depends on |
| --- | --- | --- |
| 1a | Grants + `asset-scope.ts` + migrate existing permissions (no visible change) + security tests | — |
| 1b | Management groups + category definitions + field definitions + category-aware registration form | 1a |
| 1c | Location tree, name history, aliases, duplicate detection, merge, location QR | — |
| 1d | Department hierarchy, custodians, name history | — |
| 1e | Migration M1–M7 + classification wizard (M8) | 1a–1d |
| 2a | Relationship ledger + `custodyKind` + mobility/off-site/physical status | 1e |
| 2b | Workstations (from kits) + workstation use | 2a |
| 2c | Movement transactions with approval via existing workflow engine | 2a |
| 2d | Functional spaces + relocation programme + move-day scanning + destination verification | 1c, 2c |
| 3 | Association engine, Asset 360, passports, scoped dashboards and reports | 2a–2b |
| 4–6 | Lifecycle integration, maintenance, finance, replacement, disposal, advanced features — per brief | 3 |

Brief scenarios A–F become Playwright/Vitest suites in the slice that makes them possible. Added scenario:

**Scenario G — Move to a new building with renamed spaces.** Old HQ has "Room 301" (GM's Office) with a desk,
chair, desktop workstation, wall AC; GM holds a laptop. A relocation maps Room 301 → New Tower Suite 8A.
Expected: desk, chair, workstation move only on scan-receipt; AC stays and is recorded as transferred with
premises (with approval) or remains at the vacated room; the laptop's custody is unchanged; the GM position's
office resolves to Suite 8A after go-live; an "as of" report for last year shows Room 301; scanning the old
Room 301 label shows its successor; the Furniture Officer sees only furniture throughout.

## 10. Open questions

- **Q1. Positions as seats.** `Position` is unique per department + title, and several employees can hold it.
  Position-allocated equipment needs a unique seat. Option: add a `PositionSeat` (position + seat number);
  or treat single-holder positions as seats and require seats only where headcount > 1.
- **Q2. The move itself.** Is a building move actually planned, and when? That decides whether slice 2d comes
  before Phase 3.
- **Q3. Owned or leased premises.** Decides whether fixed assets left behind are transferred, written off or kept.
- **Q4. Financial policy.** Capitalisation threshold, depreciation method and useful-life defaults (TT accounting policy).
- **Q5. Who is the organisation-wide asset administrator** and who approves disposals and cross-group transfers.
- **Q6. Board members** already hold assets; confirm they stay in scope of personal custody and clearance.

---

## 11. Slice 1a — as built

**Schema:** one new table, `assets.asset_access_grants` (migration `20261222110000_asset_access_grants`,
additive only). Subject is a user or a role (CHECK constraint); scope is category codes + location ids;
grants are revoked, never deleted.

**Differences from §6 (deliberate simplifications):**
- Field tiers are actions (`view_cost`, `edit_financial`) rather than a separate list.
- Scope dimensions today are category and location only. Management group and department dimensions arrive
  with their tables (slices 1b, 1d); `includeRestricted` arrives with asset sensitivity.
- `assets.view` / `assets.manage` are turned into organisation-wide grants **at runtime** (not copied into rows),
  so the role catalogue stays the source of truth and nobody's access changes on upgrade.

**Code:**
| Piece | File |
| --- | --- |
| Action catalogue, legacy mapping | `src/modules/assets/authz/asset-actions.ts` |
| Rules (pure) | `src/modules/assets/authz/asset-scope.ts`, `asset-access.ts` |
| Loader + gates | `src/modules/assets/authz/get-asset-access.ts` (`getAssetAccess`, `requireAssetAccess`, `requireAssetActor`, `assetWhereFor`) |
| Grant validation (pure) | `src/modules/assets/authz/asset-grant-input.ts` |
| Give / delegate / revoke (audited) | `src/modules/assets/actions/manage-asset-grants.ts` |
| Admin page | `/assets/access` (organisation-wide `manage_permissions`, i.e. `assets.manage`) |

**Scoped today:** register list and counts, asset detail, edit, label, scan lookup, Cmd+K search, side
preview, holder / employee / Board asset tabs and history, pool assets, kit pairing, documents and their
downloads, Excel export, asset reports, hub and home attention tiles, and every custody mutation
(assign, transfer, return, dispose) — including paired kit children. Cost is hidden without `view_cost`
and preserved on save without `edit_financial`.

**Still on role permissions (deny-safe for scoped-only users):** registering new assets and bulk receive
(intake-draft flow), asset reports' catalogue gate, verification campaigns (organisation-wide only),
record comments, notifications from background jobs, the organisation overview report. Each moves onto
grants in the slice that reworks it. A guard test (`asset-scope-coverage.test.ts`) lists every unscoped
asset reader with its reason and fails on any new one.

**Not yet:** a delegation UI (the action and its rules exist and are tested), per-button UI flags
(management buttons follow `edit` on the asset; every action re-checks its own permission server-side).

---

## 12. Slice 1b — as built

**Schema** (migration `20261223090000_asset_groups_and_categories`, additive only — new tables, new
nullable columns, no row inserted, updated or deleted):
- `asset_management_groups` and `asset_group_members` (role PRIMARY / ALTERNATE / OFFICER / VIEWER,
  effective-dated, ended rather than deleted).
- `asset_category_definitions` (a tree; owning group optional; `legacyCategory` links it to one built-in
  category, unique per organisation) and `asset_field_definitions` (TEXT / NUMBER / DATE / SELECT / BOOLEAN;
  key and type fixed once created).
- `assets.categoryDefinitionId`, `assets.attributes` (JSONB).
- `asset_access_grants.memberGroupId` (a group's members as the subject; the one-subject CHECK now covers
  user / role / group) and `managementGroupIds` (scope).

**How an asset's group is found:** its configured category's group (inherited from the nearest ancestor
when the category has none), or — for an asset with no configured category yet — the group of the category
that stands for its built-in category. No group means group-scoped grants miss it; only organisation-wide or
category/location grants reach it. Moving an asset into a category of another group needs the action on both
sides (rule 5), like category and location moves.

**Built-in category kept in step:** registering or editing with a configured category writes the built-in
category of the nearest ancestor that stands for one (else OTHER), so every existing screen, filter, report
and category grant keeps working unchanged.

**Nothing changes until an administrator acts.** With no categories set up the asset form is exactly as
before. `/assets/setup` (organisation-wide `configure_categories`, i.e. `assets.manage`) offers an optional
starter set — ICT, Furniture & Office Equipment, Facilities, Fleet, Health & Safety, and one category per
built-in category. It only adds what is missing. Following §8 (M2), Office equipment and Other start with no
group, so nobody's group-scoped access widens to them by surprise. Adding or ending members needs
organisation-wide `manage_permissions`, because access can be given to a group's members.

**Registration form:** once categories exist, the category picker lists them (indented by tree) and shows
the chosen category's fields, inherited ones included. The server checks every value against the field
definitions (required, number, date, listed choice). On edit, values for the category's fields are
replaced, blanked ones are removed, and values for fields the category no longer has are kept. A choice
taken off a list stays valid on the assets that already have it. A retired category stays on the assets
that have it but is no longer offered.

**Asset page:** the band shows the configured category name; a "<category> details" card shows the group
and the field values.

**Code:**
| Piece | File |
| --- | --- |
| Tree, inheritance, value checks (pure, client-safe) | `src/modules/assets/lib/asset-fields.ts` |
| Member roles, starter set | `src/modules/assets/lib/asset-groups.ts` |
| Group dimension in the rules | `asset-scope.ts` (`AssetGroupIndex`, `effectiveGroupId`), loaded by `loadAssetGroupIndex` |
| Loaders | `src/modules/assets/data/get-asset-categories.ts` |
| Setup actions (audited) | `src/modules/assets/actions/manage-asset-setup.ts` |
| Setup page | `/assets/setup` (linked from the register's menu) |

**Not yet:** a per-asset group override (the group always follows the category); field-level tiers for
category fields; asset-type defaults per category. Category values are checked when an asset draft is
entered and again when it is approved (approval creates the asset through the same server action).

---

## 13. Slice 1c — as built

**Schema** (migration `20261224090000_location_tree_names_aliases`, additive only): `core.locations` gains
nullable `parentId` and `kind` (SITE / BUILDING / FLOOR / ZONE / ROOM / STORAGE / AREA); new tables
`location_names` (name history), `location_aliases` (other names, normalised) and `location_redirects`
(merged duplicates). No existing row is written: today's locations stay top-level and unclassified until an
administrator places them (§8, M3 is part of slice 1e).

**Rules (pure, `src/modules/assets/lib/location-tree.ts`):** path labels ("HQ › Level 3 › Conference Room")
everywhere a location is picked; subtree; cycle check; duplicate detection among future siblings by name,
other name, former name or room number (retired records count); name in use on a date; merge blockers;
redirect resolution. Codes are never reused, even from retired or merged records.

**Access:** a grant limited to a location covers everything inside it (a building covers its floors and
rooms), in both the compiled filter and the per-asset check; a delegation may name a room inside the
parent grant's building.

**Rename** keeps the record (id, code, QR label) and writes name history; the first rename also records the
name it had until then, so nothing is backfilled. The form asks the person to confirm it is the same
physical place — a room in a new building is a new record (§7.3).

**Merge** of a duplicate (same physical place recorded twice), in one transaction: assets, custody records,
places inside it, access grants, work locations, verification campaigns and current announcement / policy
audiences move to the record kept; its names become other names of the record kept; it is archived (never
deleted) and redirects, so old links and labels open the record kept. Past announcement versions stay as
sent. The page shows the counts before confirming; the redirect row and the audit event record them.

**Screens:** `/assets/locations` (tree; search matches current, former and other names and codes; anyone
with asset view), `/assets/locations/[id]` (names over time, other names, places inside, assets here and
inside within the viewer's scope; rename / place / retire / merge for organisation-wide `manage_locations`),
`/assets/locations/[id]/label/print` (QR of the location's id only — a rename never needs a new label).
Retiring needs the place empty of assets and active sub-places.

**Not yet:** functional spaces and the relocation programme (slice 2d); "as of" location names in reports
(the rule exists — `locationNameAsOf` — reports adopt it with Phase 3); register search by location name;
location requests from people without `manage_locations`.

## 14. Slice 1d — as built

**Schema** (migration `20261225090000_department_tree_and_asset_roles`, additive only): `hr.departments`
gains nullable `parentId`, `kind` (DIVISION / DEPARTMENT / UNIT / SECTION / TEAM), `costCentre`, `budgetRef`
and `managerPositionId` (a position, so it survives a change of holder); new tables `department_names`
(name and code history) and `department_asset_roles` (CUSTODIAN / ALTERNATE / ASSET_OFFICER /
TECH_AUTHORITY → employee, effective-dated; ending keeps the row). `assets.assets` gains nullable
`responsibleDepartmentId`; `asset_access_grants` gains `departmentIds`. No existing row is written: today's
departments stay top-level and unclassified, and assets have no responsible department until one is set
(backfill is slice 1e).

**Where it is kept:** the tree belongs to HR. People › Organization's department form gains a Structure
section (sits inside, type, cost centre, budget reference, head position). A form that does not send those
fields (an inline "new department") leaves them unchanged. Renaming or recoding a department writes history
(the first change also records the name it had since it was created); the department keeps its id, so
employees, positions, assets and grants stay attached. Deleting a department in HR is now refused while it
has sub-departments, assets, custodian history or access grants that name it (and the database refuses the
first three as well); the existing delete behaviour is otherwise unchanged.

**Access:** a grant may be limited to responsible departments; a department covers its sub-departments in
both the compiled filter and the per-asset check, ANDed with category, group and location. A grant limited
to departments never matches an asset with no responsible department. Changing an asset's department needs
`edit` on both the old and the new department; delegations may name a unit inside the parent grant's
division.

**Assets:** the registration and edit forms have a responsible department picker (full paths; an inactive
department may stay on the asset that has it). Drafts carry it through review and approval. The asset page
shows it under Quick facts.

**Screens:** `/assets/departments` (tree with current roles; a unit without its own custodian shows the one
it inherits from above; asset counts for whole-register viewers) and `/assets/departments/[id]` (roles over
time, sub-departments, names over time, assets of it and its sub-departments within the viewer's scope).
Adding and ending roles needs organisation-wide `manage_permissions`, as for management group members. One
current custodian per department; alternates and officers may be several.

**Not yet:** roles do not grant access by themselves (grants still do); custodian sign-off on transfers and
disposals arrives with movements (slice 2c); "as of" department names in reports (Phase 3); merging
duplicate departments.

## 15. Slice 1e — as built

**No migration, no backfill.** Proposals are worked out from current data each time they are shown, so
upgrading changes nothing and running the wizard twice is harmless. A confirmation only fills a new field
that is still empty (the guard is in the database update itself), and every record changed gets an audit
event (`ASSET_CLASSIFIED`, `LOCATION_CLASSIFIED`) with the old and new value.

**Proposals (pure, `src/modules/assets/lib/asset-classification.ts`):**
| What | Proposed from | Notes |
| --- | --- | --- |
| Configured category (M2) | Built-in category; a sub-category named after the asset type when there is exactly one ("Laptops" for LAPTOP) | Office equipment and Other are "needs a decision". Only categories that stand for the asset's built-in category can be confirmed, so the category someone entered is never changed here; moving an asset to a different kind of category is an asset edit. |
| Responsible department | The current holder's department | Office-assigned and pool assets: an officer chooses. |
| Location type and place (M3) | The free-text type entered before the tree (Room, Office → Room; Building; Store → Storage …) | "Remote" and blanks get no proposal. A parent is chosen by the officer for ticked top-level locations; a location already placed or typed keeps it. Instead of the placeholder building in §8, locations stay at top level until placed, and the first name row is still written on the first rename (slice 1c). |

**Wizard:** `/assets/setup/classify` (Assets ⋯ › Classify records; also linked from Groups and categories).
Grouped by proposal, ticked by default only where the proposal is likely; the officer may pick another
compatible category or any active department. It lists only assets the officer may edit, and each
confirmation re-checks `edit` on both sides (a category can move an asset to another management group).
Locations show for organisation-wide `manage_locations` only. A category with required details says so;
they are asked for the next time each asset is edited.

**Dry run:** `npm run report:asset-classification` prints per organisation how many records would be
proposed what. It writes nothing; run it against a production copy before rollout.

**Moved to later slices:** M4 (proposed custody kind) and M5 (off-site policy) need the columns that slice 2a
adds; M6 (workstation candidates from kits) belongs with workstations in 2b. M7 was done in slice 1a at
runtime (`assets.view` / `assets.manage` become organisation-wide grants without copying rows).
