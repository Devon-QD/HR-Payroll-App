# Asset Modernization Assessment — Q-NXUS (Intelligent EAM lens)

**Date:** 2026-11-27  
**Scope:** Codebase audit of `/Users/devon/Projects/q-nxus` asset register + custody (Next.js 16, Prisma/Postgres `assets` schema, Trinidad & Tobago–oriented Workforce Hub).  
**Dev:** `http://localhost:3100` (`npm run dev`).  
**Constraint:** Assessment and roadmap only — no wholesale redesign, destructive migration, or decorative “production-ready” stubs in this pass. Do not rebuild working register/custody; do not invent parallel employee/dept/org records.

**Companion:** [`asset-modernization-roadmap.md`](./asset-modernization-roadmap.md)  
**Related:** [`hr-modernization-assessment.md`](./hr-modernization-assessment.md), [`ia-chrome.md`](./ia-chrome.md), [`business-domain/ASSET-MANAGEMENT.md`](./business-domain/ASSET-MANAGEMENT.md), [`authz-matrix.md`](./authz-matrix.md)

**Vision lens:** Intelligent Enterprise Asset Management (IEAM) prompt §§1–33 — classification IA, command centre, Asset 360, registration, QR/labels, HR integration, custody/movement, locations/floor plans, physical verification, financial/depreciation, CapEx, CMMS, health scoring, repair-vs-replace, relationships, IT discovery, SAM, inventory, warranty/suppliers, procurement, disposal, alerts, AI, reporting, UX/mobile, integrity, security, IoT (optional), testing, phased roadmap.

---

## 0. Executive posture

Q-NXUS already ships a **credible SMB asset register + custody MVP**, tightly integrated with People (employee tab, ESS `/me/assets`), lifecycle task deep-links, core `Location`, numbering sequences, audit events, advisory locks on custody mutations, kit pairing, bulk receive, and Excel export. It is **not** a greenfield rebuild candidate and is **not** ServiceNow / Snipe-IT / Asset Panda / ServiceNow HAM / Flexera-class EAM.

Gaps vs best-in-class Intelligent EAM concentrate in:

1. **Command-centre intelligence** (`canViewAssets` is computed but unused; no warranty/overdue/return queues on home).  
2. **Asset 360 depth** (overview/specs/kit/history exist; documents model unused; no financial/maintenance/relationship panels).  
3. **Classification & status taxonomy** (fixed Prisma enums ≪ domain spec statuses / configurable categories).  
4. **Labels / QR / verification** (tag field only; no label print, scan, or audit campaigns).  
5. **Financial spine** (purchase cost + warranty date only; no depreciation, CapEx, disposal accounting).  
6. **CMMS / health / repair-vs-replace** (status `IN_REPAIR` only).  
7. **IT discovery / SAM / stockrooms** (absent).  
8. **Reports, notifications, jobs** for assets (absent beyond register filters + export).  
9. **Permissions depth** (org-wide `assets.view` / `assets.manage` only; MFA deferred globally).  
10. **Chrome/Cmd+K** — hub already follows IA patterns; Cmd+K exists — **extend with asset actions**, do not restore header search.

**Chrome / IA note:** Assets hub already uses `PageHeader`, primary New + `OverflowMenu` (bulk receive / export), identity row on detail, assign/return/transfer **dialogs** (per `ia-chrome.md`). Employee assets use `EmployeeSectionChrome`. Coordinate with chrome; do not fork parallel shells.

**Value classification used below:** **Essential** · **High-value** · **Advanced** · **Optional** · **Future**

---

## 1. Assessment of the existing asset register

### 1.1 Architecture snapshot

| Layer | Location | Notes |
| --- | --- | --- |
| Routes | `app/assets/**`, `app/people/employees/[id]/assets`, `app/me/(profile)/assets`, `app/assets/export` | Hub + detail + edit + bulk receive + Excel |
| Module | `src/modules/assets/{actions,components,data,lib}` | ~17 TS/TSX files; modular monolith peer to hr/payroll |
| Schema | `prisma/schema.prisma` → `@@schema("assets")` | `Asset`, `AssetAssignment`, `AssetDocument` + enums |
| Shared refs | `Employee`, `Location` (`core`), `StoredFile`, `Organization`, `NumberingSequence` (`ASSET`) | No parallel people/org tables |
| AuthZ | `assets.view`, `assets.manage` + feature flag `assets` | `requireAssetsViewAccess` / `requireAssetsManageAccess`; mutations via `requireActor("assets.manage")` |
| Jobs / notify / reports | — | **No** asset scheduled jobs, notification services, or `report-definitions` entries |
| Tests | `asset-enums.test.ts`, `release-employee-assets.test.ts` | Thin vs custody complexity |
| Domain aspirational | `docs/business-domain/ASSET-MANAGEMENT.md` | Far richer than MVP |

### 1.2 What is implemented (production-shaped)

| Capability | Evidence | Maturity |
| --- | --- | --- |
| Register list + filters | `/assets` — query, status, type, warranty 30/60/90/expired, pagination | Strong |
| Create / edit asset | `/assets/new`, `/assets/[id]/edit`, `createAsset` / `updateAsset` | Strong |
| Auto asset numbers | `NumberingSequence` `ASSET` | Strong |
| Assign / transfer / return | Dialogs on detail; employee **or** office location; kit children move with parent | Strong |
| Custody concurrency | `lockAdvisoryXact("asset-custody")` + stale custody refusal | Strong |
| Assignment history | `AssetAssignment` timeline UI | Strong |
| Kit / parent–child | `parentAssetId`, pair/unpair, bulk receive pairing | Good |
| Bulk receive | `/assets/receive` | Good |
| Excel export | `/assets/export` | Good |
| Employee assets tab | `/people/employees/[id]/assets` | Good |
| ESS my assets | `/me/assets` read-only | Good |
| Offboarding deep-link | `RETURN_ASSETS` → employee assets | Partial (link only) |
| Onboarding task | `ASSIGN_EQUIPMENT` in templates | Partial (checklist only) |
| Audit | `ASSET_CREATED/UPDATED/ASSIGNED/RETURNED/…` | Good |
| Feature flag | `isFeatureEnabled("assets")` | Good |
| IA chrome | Hub header, OverflowMenu, identity detail, dialogs | Aligned |
| Cmd+K | Wired globally; Assets nav via `navigation.config` | Partial (no asset-specific actions) |

### 1.3 Schema reality (vs aspirational domain)

**`Asset` fields in use:** number, optional tag, category/type enums, manufacturer/model, computerName, serial (unique per org), description, status, condition, purchase/received dates, purchaseCost + TTD default currency, warrantyEndsOn, notes, assignedEmployeeId, locationId, parentAssetId, archivedAt.

**`AssetAssignment`:** employee **xor** location custody, types (ISSUE/TRANSFER/RETURN/OFFBOARDING/LOAN/REPLACEMENT/OFFICE), condition at issue/return, notes, assignedBy. `expectedReturnAt` **exists in schema but is not written or surfaced in UI/actions**.

**`AssetDocument`:** model links to `StoredFile` + kind (RECEIPT/PHOTO/HANDOVER/OTHER) — **no module UI or actions found**.

**Statuses (MVP):** AVAILABLE, ASSIGNED, IN_REPAIR, RETIRED, LOST, STOLEN — vs domain Draft/Ordered/Reserved/In Transfer/Disposed/… (most **Missing**).

**Categories/types:** fixed Prisma enums (IT/office-leaning). Not org-configurable reference data.

### 1.4 HR / lifecycle integration (do not parallelize)

| Integration | Status | Notes |
| --- | --- | --- |
| Assignee = `Employee` | Fully | Same employee SoT as People |
| Employee tab + timeline asset events | Partial→Full | Timeline already includes assign/return |
| ESS `/me/assets` | Fully (read) | Gated by `people.profile.view_own` + feature flag |
| Onboarding `ASSIGN_EQUIPMENT` | Partial | Task exists; no auto-assign or request workflow |
| Offboarding `RETURN_ASSETS` | Partial | Deep-link only; no forced complete-when-cleared |
| Demo wipe | Fully | `releaseEmployeeAssets` before hard-delete employees |
| Department as custodian | Missing | Location/office only; dept not a custody party |
| Access revoke coordination | N/A product | Identity remains admin; assets do not drive access |

**Rule for future work:** extend hooks into existing Employee / Lifecycle / Location / StoredFile — never duplicate org charts or employee masters under `assets`.

### 1.5 Permission model

Seeded (`prisma/seed-access-roles.ts`): `assets.view`, `assets.manage` on HR_CLERK, HR_ADMINISTRATOR, HR_PAYROLL_ADMINISTRATOR, SYSTEM_ADMIN (bypass). EMPLOYEE gets ESS view of own assignments without `assets.view` (register of self via employee id filter).

**Strengths:** Feature flag + page guards + mutation actor checks; export behind view access.  
**Limits:** No split for retire/dispose vs assign; no IT-only role; no record-scope (department/site); no field ACL on cost; MFA deferred globally (only chase assets-specific authZ holes unless product prioritizes MFA).

### 1.6 Dashboard / command centre

`get-operational-home.ts` sets `canViewAssets` but **no asset metrics, warranty strip, or overdue returns** are composed or rendered. Register warranty filters exist only on `/assets`. Classification: **Missing** on home → **Essential** enhancement (real queries only).

---

## 2. Comparison vs best-in-class Intelligent EAM

Benchmarks (intent): ServiceNow HAM/CMDB-lite, Snipe-IT, Asset Panda, ManageEngine AssetExplorer, Flexera/Snow SAM, IBM Maximo (CMMS end), Rippling/HiBob hardware modules (HR-adjacent).

| # | IEAM capability (vision) | Best-in-class intent | Q-NXUS today | Gap class | Value |
| --- | --- | --- | --- | --- | --- |
| 1 | Classification / IA taxonomy | Configurable category→type→model | Fixed enums; IA chrome OK | Requires enhancement | Essential |
| 2 | Asset command centre | Queues: warranty, overdue, unverified, repair | Flag only; no tiles | Missing | Essential |
| 3 | Asset 360 | Full profile + docs + finance + maint | Detail tabs; docs unused | Partially implemented | Essential |
| 4 | Registration / intake | PO receive, serial validate, bulk | Create + bulk receive | Partially implemented | Essential |
| 5 | QR / labels | Print + scan lookup | `assetTag` string only | Missing | High-value |
| 6 | HR integration | Hire/assign/return/offboard closed-loop | Tabs + deep-links | Partially implemented | Essential |
| 7 | Custody / movement | Issue, transfer, loan, chain of custody | Strong MVP + locks | Partially→Fully (core) | Essential |
| 8 | Locations / floor plans | Sites, rooms, map pins | `Location` address model | Partially (sites); floor plans Missing | High-value / Future |
| 9 | Physical verification | Cycle counts / audit campaigns | None | Missing | High-value |
| 10 | Financial / depreciation | Books, methods, NBV | purchaseCost only | Missing | Advanced |
| 11 | CapEx forecasting | Replace waves, budget | None | Missing | Advanced |
| 12 | Maintenance / CMMS | WO, schedules, vendors | `IN_REPAIR` status | Missing | Advanced |
| 13 | Health scoring | Risk/age/condition score | Condition enum only | Missing | Advanced |
| 14 | Repair vs replace | Decision support | None | Missing | Advanced |
| 15 | Relationships | Depends-on, hosted-on, bundle | Kit parent/child only | Partially implemented | High-value |
| 16 | IT discovery | Agents/MDM import | None | Missing | Optional / Future |
| 17 | SAM / licenses | Entitlements, compliance | None | Missing | Optional / Future |
| 18 | Inventory / stockrooms | Spares qty, bins | None (serialized items) | Missing | Advanced |
| 19 | Warranty / suppliers | Vendor, SLA, claims | warrantyEndsOn filter | Partially implemented | High-value |
| 20 | Procurement / PM | PO→asset, project link | None | Missing | Advanced / Future |
| 21 | Disposal | Approve, certificate, residual | RETIRED status / return path | Partially (status only) | High-value |
| 22 | Alerts / automation | Jobs + notify | None for assets | Missing | Essential |
| 23 | AI assistant | Policy Q&A / suggest replace | None | Missing | Future |
| 24 | Reporting | Catalog + exports | Excel register only | Partially implemented | Essential |
| 25 | UX / mobile | Responsive + scan | Desktop-first responsive | Requires enhancement | High-value |
| 26 | Data integrity | One open custody, serial unique | Locks + uniques; no partial unique open row | Requires enhancement / testing | Essential |
| 27 | Security / governance | RBAC, audit, MFA | Baseline; MFA deferred | Partially implemented | Essential (authZ); MFA global |
| 28 | IoT | Sensors/telemetry | N/A | Not currently applicable | Optional |
| 29 | Testing | Unit/integration/E2E | 2 unit files | Requires testing | Essential |
| 30–32 | Phased roadmap | — | This doc + companion | — | — |

---

## 3. Prioritized gap analysis

Legend: **Fully implemented** | **Partially implemented** | **Requires enhancement** | **Missing** | **Requires architectural improvement** | **Requires testing** | **Not currently applicable**

### P0 — Trust, integrity, foundations (Essential)

| Gap | Class | Evidence | Notes |
| --- | --- | --- | --- |
| AuthZ matrix completeness for assets routes/actions/export | Requires testing | `requireAssets*`, `requireActor` | Spot-check deny paths; export route |
| One-open-assignment invariant | Requires enhancement + testing | App enforces via lock; DB has index not partial unique | Add integrity script / optional partial unique |
| `AssetDocument` orphan model | Partially implemented | Schema only | Wire upload or document deferral ADR |
| Unused `expectedReturnAt` | Partially implemented | Schema field unused | Wire for loans or drop from UX scope until used |
| `canViewAssets` dead flag | Missing (home) | Operational home | Either wire metrics or remove dead API surface |
| Custody + kit edge cases | Requires testing | assign/return/pair | Concurrent assign, paired child assign refusal |
| No fake analytics | N/A policy | — | Do not ship empty charts |

### P1 — High business value (Essential → High-value)

| Gap | Class | Value |
| --- | --- | --- |
| Asset command-centre tiles (warranty, assigned count, in repair, overdue loans) | Missing | Essential |
| Cmd+K asset actions (new, bulk receive, warranty filter, my assets) | Requires enhancement | Essential |
| Lifecycle closed-loop (block offboarding complete while open custody; assign from onboarding) | Requires enhancement | Essential |
| Asset reports in catalog (register, by employee, warranty, custody history) | Missing | Essential |
| Warranty reminder job + notification | Missing | High-value |
| Document attach on asset (reuse StoredFile) | Missing UI | High-value |
| Disposal / lost-stolen workflow beyond status edit | Requires enhancement | High-value |
| Label / QR encode assetNumber + print sheet | Missing | High-value |
| Supplier + warranty contract fields | Missing | High-value |
| Configurable category/type (ReferenceData or org tables) | Requires enhancement / mild arch | High-value |

### P2 — Platform / Advanced

| Gap | Class | Value |
| --- | --- | --- |
| Physical verification campaigns | Missing | High-value |
| Richer relationship graph beyond kits | Requires enhancement | High-value |
| Depreciation schedules + NBV report | Missing | Advanced |
| CapEx / replacement forecasting | Missing | Advanced |
| CMMS work orders | Missing — **arch if pursued** | Advanced |
| Health score + repair-vs-replace | Missing | Advanced |
| Stockroom quantity inventory | Missing — may need new models | Advanced |
| Procurement / PO receive link | Missing | Advanced |
| Floor-plan UI | Missing | Future |
| IT discovery / MDM | Missing | Optional / Future |
| SAM | Missing | Optional / Future |
| AI asset assistant | Missing | Future |
| IoT | N/A | Optional |
| MFA | Missing globally | Defer unless policy changes |
| Generic workflow engine for disposal approvals | Missing | Architectural — only if needed |

### Not currently applicable (near term)

- Multi-org shared asset pools / cross-tenant HAM.  
- Full Maximo-scale CMMS.  
- Restoring declined global header search (extend Cmd+K).  
- Parallel Employee/Department tables under assets.  
- Presenting empty CapEx/health dashboards as complete.

---

## 4. Architecture assessment

| Topic | Assessment |
| --- | --- |
| Module boundary | Healthy: `src/modules/assets` + `assets` Postgres schema; consumes Employee/Location/StoredFile/Audit |
| Monolith fit | Correct — do not extract microservice |
| Feature flag | Good kill-switch |
| Concurrency | Custody advisory lock is a differentiator — preserve |
| Status machine | Implicit in actions; not a shared state machine lib — OK until disposal/CMMS |
| Documents | Prefer extend `AssetDocument` + existing file pipeline; don’t invent asset-only blob store |
| Classification | Enums OK for MVP; move to ReferenceData / org-configurable tables before explosion of OTHER |
| Events | AuditEvent today; notifications/jobs should follow HR pattern (`scheduled-jobs` + notify services) |
| Reports | Extend `report-definitions.ts` with `assets` category — don’t build a parallel BI app |
| Chrome | Follow `ia-chrome.md`; CreateModal only for short creates; full page for new asset/bulk; dialogs for custody |
| Cmd+K | Extend `ACTION_COMMANDS` — do not restore header search |
| HR coupling | Deep-links + FK assignee — correct; closed-loop lifecycle is next step |
| Anti-pattern risk | Rebuilding register; shadow “AssetEmployee”; fake command-centre charts; premature CMMS schema |

**Architectural improvements (selective):**

1. Optional **partial unique** on `(assetId) WHERE returnedAt IS NULL` (Postgres) after integrity backfill.  
2. **Asset status transition helper** (pure functions + tests) before adding Disposed/Reserved.  
3. **Configurable classification** via existing `ReferenceDataSet` or small `AssetTypeDefinition` — ADR before migrate enums.  
4. Defer generic workflow engine; disposal approval can be checklist + `assets.manage` until pain is real.  
5. CMMS / SAM / discovery = **new bounded contexts** only with explicit Phase 4–5 demand — not alter Employee.

---

## 5. DB relationship improvements

| Change | Priority | Rationale |
| --- | --- | --- |
| Enforce ≤1 open `AssetAssignment` per asset (partial unique or txn invariant tests) | Essential | Custody integrity |
| Use or remove `expectedReturnAt` in product | Essential hygiene | Avoid schema lie |
| Wire `AssetDocument` ↔ upload UI or mark deferred in STATUS | Essential hygiene | Orphan model |
| `supplierId` / vendor ref (FK to future Supplier or soft text + later model) | High-value | Warranty/procurement |
| `disposedAt`, `disposalMethod`, `disposalApprovedBy` on Asset or child table | High-value | Beyond RETIRED |
| `AssetVerification` / `AssetVerificationLine` | High-value | Cycle counts |
| Depreciation method + life months + salvage (table or fields) | Advanced | Finance |
| `MaintenanceWorkOrder` | Advanced | CMMS |
| `SoftwareLicense` / entitlement | Future | SAM |
| Floor / space entities | Future | Facilities |
| Do **not** duplicate Department/Employee | — | Hard constraint |

Custody rule already documented in schema comments: custodian is employee **or** location, not both — preserve.

---

## 6. HR integration assessment

| Flow | Today | Gap |
| --- | --- | --- |
| Hire → assign equipment | Onboarding task `ASSIGN_EQUIPMENT` | No suggested kit / reservation / one-click assign from case |
| Employment profile | Assets tab + timeline events | Assign CTA on empty state goes to `/assets/new` not “assign existing” |
| Transfer between employees | Transfer via assign dialog | No manager self-serve |
| Loan with due date | Type LOAN exists | `expectedReturnAt` unused → no overdue |
| Offboarding return | Task → employee assets URL | Case can complete without zero open assignments |
| Archive / demo delete | `releaseEmployeeAssets` | Ops-only; not offboarding SoT |
| ESS | Own assignments + ack/damage | Receipt ack + damage report (A3-06) |
| Access & assets | Independent | Keep independent (security) |

**Recommendations:** closed-loop offboarding check (Essential); onboarding “assign from pool” action (High-value); optional ESS acknowledgement (Optional); never create parallel HR records.

---

## 7. Cross-module recommendations

| Module | Recommendation |
| --- | --- |
| **People / Lifecycle** | Gate offboarding completion on zero open employee custody; surface assign action on onboarding task |
| **Dashboard** | Real asset attention strip when `canViewAssets` |
| **Notifications** | Warranty expiry + overdue loan + offboarding assets outstanding |
| **Jobs** | Mirror HR reminder jobs; register in `scheduled-jobs.ts` |
| **Reports** | New category `assets` in report catalog; reuse Excel builders pattern |
| **Admin / Numbering** | Keep ASSET sequence; document in settings hub |
| **Files** | AssetDocument → StoredFile; same retention/ACL patterns |
| **Locations** | Reuse core Location; add location-type guidance (SITE/OFFICE/STORAGE) before floor plans |
| **Audit** | Already good; extend for dispose/verify/document |
| **Cmd+K** | Asset actions + filters |
| **Payroll / Finance** | Depreciation later; do not block payroll |
| **Procurement / Projects** | Future FKs only — no fake POs |
| **Identity** | No asset-driven SSO/MFA; MFA remains global deferral |

---

## 8. UI/UX recommendations

Align with `docs/ia-chrome.md` / AppShell / identity / OverflowMenu / CreateModal:

1. **Keep** Assets hub `PageHeader` + primary New + OverflowMenu secondary (bulk receive, export).  
2. **Keep** detail identity `[assetNumber] [product] / Asset` + section sub-nav; custody via dialogs.  
3. **Extend Cmd+K** with: New asset, Bulk receive, Warranty expiring (90d), In repair, My assets, Open asset by number (search when cheap). **Do not** restore header search.  
4. **Command centre:** hub attention strip + optional home tiles — counts from real queries only.  
5. **Asset 360:** add Documents section when upload ships; avoid empty Finance/CMMS panels.  
6. **Employee assets:** Overflow/assign-existing when `assets.manage`; keep section chrome.  
7. **ESS:** clearer empty state; optional “report issue” later.  
8. **Mobile:** ensure assign dialogs usable; QR scan = Phase 2–3.  
9. **Labels:** print route (PDF/HTML) for tag sheets — high leverage.  
10. **No card-soup dashboards**; one job per section.

---

## 9. Security & governance

| Area | Current | Recommendation |
| --- | --- | --- |
| AuthN | Session | MFA deferred globally — no assets-only MFA unless org policy changes |
| AuthZ | `assets.view` / `assets.manage` | Audit export + all mutations; consider `assets.dispose` later |
| ESS | Own assignments only | Ensure detail deep-links don’t leak others’ assets via id guessing (org scope on `getAssetById`) |
| Cost fields | Visible to view roles | Optional mask for view-only later |
| Audit | Strong on mutations | Keep; add dispose/verify/document |
| Files | Model ready | ACL on download same as HR files |
| Feature flag | Yes | Keep for staged rollout |
| Data integrity | App locks | DB constraint + scripts |
| Privacy | Serial/computer names | Treat as business asset data; retention via archive |

Assets-specific holes to verify (Essential): `/assets/export` auth, `getAssetById` org scoping, ESS cannot open arbitrary `/assets/[id]` without view capability (today detail requires `assets.view|manage` — ESS list may link to detail — **confirm link behavior** so employees aren’t 404’d or over-exposed).

---

## 10. Phased roadmap (summary)

Full backlog, estimates, acceptance: [`asset-modernization-roadmap.md`](./asset-modernization-roadmap.md).

| Phase | Theme | Focus |
| --- | --- | --- |
| **1** | Foundations & trust | AuthZ/integrity, command-centre real metrics, Cmd+K asset actions, docs wire-or-defer, lifecycle return gate, tests |
| **2** | Register excellence | Labels/QR, documents, suppliers/warranty depth, disposal workflow, asset reports, loan due dates |
| **3** | Operations | Physical verification, richer relationships, mobile scan UX, notification preferences |
| **4** | Financial & maintenance | Depreciation, CapEx views, light CMMS, health/repair-vs-replace |
| **5** | Enterprise optional | Discovery, SAM, procurement links, floor plans, AI assistant, IoT |

---

## 11. Complexity & dependencies (assessment view)

| Track | Complexity | Depends on |
| --- | --- | --- |
| Command centre metrics | S–M | Existing queries |
| Cmd+K asset actions | S | Existing palette |
| Lifecycle custody gate | M | Offboarding case completion path |
| AssetDocument UI | M | StoredFile upload patterns |
| Reports catalog | M | reports module |
| Warranty jobs/notify | M | jobs + notifications |
| QR/labels | M | print CSS/PDF |
| Configurable taxonomy | L | ADR + migration |
| Verification campaigns | L | New tables |
| Depreciation | L | Finance rules / TT accounting review |
| CMMS | XL | Product demand |
| SAM / discovery | XL | Integrations |
| AI | XL | Permission-grounded RAG; after MFA program if required |

---

## 12. Testing strategy + acceptance (assessment-level)

**Today:** enum label tests; demo release helper tests. **Gap:** custody concurrency, kit cascade, permission deny, export auth, lifecycle gate.

A phase is done only when:

1. Mutations remain `assets.manage` + feature-flagged; deny paths tested.  
2. No parallel employee/org records.  
3. No placeholder KPIs without queries.  
4. Touched pages match `ia-chrome.md`.  
5. Cmd+K extended; header search not restored.  
6. Custody lock behaviour preserved under new features.  
7. Audit events for new state changes.  
8. TT currency default unchanged.  
9. MFA not sneak-scoped unless explicitly scheduled.  
10. Roadmap checkboxes updated when items ship.

---

## 13. Future enhancements (explicitly out of Phase 1–2)

- Full CMMS (PM schedules, parts, technician apps).  
- Flexera-class SAM & entitlement optimization.  
- MDM/Intune/Jamf/Crowdstrike ingestion.  
- BIM/floor-plan twin.  
- IoT telemetry health.  
- AI: “should we replace?”, policy Q&A — never auto-dispose or auto-assign without human confirm.  
- Multi-entity shared registers.  
- Public asset request portal for employees (beyond ESS list).

---

## 14. Implementation status report

| Status | Items |
| --- | --- |
| **Implemented** | Register CRUD, filters, warranty filter, assign/transfer/return (employee/location), kit pair/unpair, bulk receive, Excel export, employee tab, ESS list, audit, feature flag, ASSET numbering, custody locks, IA-aligned hub/detail, lifecycle task codes + deep-links, timeline asset events |
| **Partial** | Status taxonomy vs domain; documents model; loan due dates; onboarding/offboarding closed-loop; dashboard asset flag; Cmd+K (nav only); relationships (kit only); warranty (date only); disposal (status only) |
| **Missing** | Command-centre metrics, asset reports, notifications/jobs, QR/labels, verification, depreciation/CapEx, CMMS, health/repair-vs-replace, SAM, discovery, stockrooms, procurement links, floor plans, AI, IoT |
| **Deferred (global)** | MFA / SSO |
| **Unsupported near-term** | Rebuild of register; parallel HR masters; fake analytics; header search restoration |

**Net:** Strong **Essential** custody/register spine for SMB HR-adjacent IT assets. Intelligent EAM vision is mostly **High-value → Future** layered on top — sequence via roadmap; **do not** begin wholesale redesign before review.

---

## Appendix A — Route & action inventory

| Route / action | Access |
| --- | --- |
| `GET /assets` | `assets.view\|manage` |
| `GET /assets/new`, `edit`, `receive` | manage |
| `GET /assets/[id]` | view\|manage |
| `GET /assets/export` | view\|manage (verify) |
| `GET …/employees/[id]/assets` | assets view\|manage |
| `GET /me/assets` | ESS profile + feature |
| `createAsset`, `updateAsset`, `assignAsset`, `returnAsset`, `updateAssetAssignment` | manage |
| `pairAsset`, `unpairAsset`, `bulkReceiveAssets` | manage |

## Appendix B — Deliverables map (§33)

| # | Deliverable | Section(s) |
| --- | --- | --- |
| 1 | Assessment of existing register | §1, §14 |
| 2 | Comparison vs best-in-class | §2 |
| 3 | Prioritized gap analysis | §3 |
| 4 | Architecture assessment | §4 |
| 5 | DB relationship improvements | §5 |
| 6 | HR integration assessment | §6 |
| 7 | Cross-module recommendations | §7 |
| 8 | UI/UX recommendations | §8 |
| 9 | Security/governance | §9 |
| 10 | Phased roadmap | §10 + companion |
| 11 | Complexity + dependencies | §11 + companion |
| 12 | Testing + acceptance | §12 + companion |
| 13 | Future enhancements | §13 |
| 14 | Implementation status report | §14 |

---

*End of assessment. Sequencing, estimates, Top 10 builds: [`asset-modernization-roadmap.md`](./asset-modernization-roadmap.md).*
