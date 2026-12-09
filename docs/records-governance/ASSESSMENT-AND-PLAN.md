# Records & Governance — Assessment and Staged Plan

Branch `claude/records-governance`, cut from `release/v0.75.0` (production, 2026-12-09).
Status: plan agreed 2026-12-09 (decisions in section 4). R1 in progress.

## 1. The main finding: most of Stage 1 already exists

The brief describes the Universal Reference Engine as new work. It isn't. Production has run one since v0.63.0, and v0.72.1 and v0.73.0 refined it. The brief's own rules say "extend, do not rebuild", so this plan **extends the existing Registry**. It does not add a second engine.

| Brief section | What production already has | What is missing |
|---|---|---|
| §3 Reference engine | `numbering-service.ts` uses one atomic `INSERT … ON CONFLICT DO UPDATE … RETURNING` allocator for SYSTEM counters (employee, contract, pay run, asset) and OFFICIAL Registry sequences. It has versioned formats, calendar, financial-year and monthly resets, continuous numbering, an opening number, padding, and prefix and suffix. | Reservations, bulk generation, and `{LOC}`, `{BRANCH}`, `{PROJECT}` and `{DD}` tokens with matching scopes. |
| §4 Type library | `RegistryReferenceType`, with 15 starter templates that arrive switched off. | The full starter library (~120 types in 10 families), and starter profiles that install a library without forcing it on anyone. |
| §5 Format builder | Token chips, live preview (consumes no number), collision check on publish, version history, scheduled versions. v0.72 simplified this to one form per type, at the owner's request. | Drag-and-drop ordering and a multi-period simulation, added as an *Advanced* panel so the simple form stays simple. |
| §6 Sources and authorities | `RegistryDestination` records where a paper is going, not who issued it. Imports are marked IMPORTED. | A real **reference source** (generated, manual internal, external, historical) and **issuing authorities**, with uniqueness per authority namespace. Today an Executive Council Minute could only be stored as free text (`minuteNumber`). |
| §7 Central register | `RegistryRecord` has subject, department, officer, dates, confidentiality, submission, decision and financial fields, an optimistic version, and archive. Each record has an activity log. | Location, tags, custom metadata, retention class, attachments, a normalised reference, and a financial period. |
| §8 Duplicate prevention | DB unique keys on (org, reference), (org, idempotency key) and (sequence, period, scope, value). Triggers block rewrites. A 40-way concurrency test passes. | Uniqueness scoped to the issuing authority, normalisation rules, duplicate checks on manual registration, and a 100-way test across departments and tenants. |
| §9 Corrections and deletion | Particulars can be edited with a reason. Cancel, void and archive work. **v0.73: admins can delete a reference, and deleting the latest one hands its number back.** | Soft delete with a recycle bin and restore, supersede and correct-number with elevated rights, legal hold, a dependency warning before delete, and merging historical duplicates. **The v0.73 number handback conflicts with §8/§30.8. See decision D1.** |
| §10 Lifecycle | `issuanceStatus` plus `adminStatus`. | Three separate status axes (reference, approval, implementation) and a *Reserved* state. |
| §11 Module integration | Shared allocator for contract, asset and pay-run numbers. Cmd+K, the New menu and the app rail all reach the Registry. | Links from contracts, assets, payroll items, employees and departments to references, with generate-or-link from inside those screens. Optional payroll approval validation. |
| §12 Requisitions | None. | Reference-only mode and full digital mode (lines, costs, funding), plus consolidation into a procurement exercise. |
| §13 Governance | Meeting date, agenda item, decision reference, outcome and conditions as flat fields on one record. | Meetings holding many decisions, submissions leading to many decisions, deferral and reconsideration, and classification (for approval, for noting …). |
| §14 Traceability | None. Links are free text only. | Many-to-many `RegistryLink` with typed relations, permission-filtered, viewable from either side, plus a relationship map. |
| §15 Action tracker | `WorkflowTask` exists but only for approval routing. Notifications exist. | Decision actions with owner, due date, progress, evidence, escalation, and overdue reports. |
| §16 Correspondence | `EmployeeCorrespondence` covers **employee letters only** (with acknowledgement and retention). | An organisation-wide incoming, outgoing and internal register. It links to employee letters and does not replace them. |
| §17 Approval authority | Approval policies, policy versions, delegation, backup approvers, overrides, route simulation and actor authority (`src/modules/workflow`, `src/modules/approvals`). | Registry processes (requisition, submission) registered as new policy processes in that engine, with financial thresholds. **No second approval engine.** |
| §18 Financial ceilings | `estimatedAmount`, `approvedAmount`, `fundingSource`, `budgetReference`. There is no finance or GL module. | A committed and spent rollup from linked requisitions and POs. Every figure is labelled *recorded* or *reconciled* (always *recorded* until a finance module exists). |
| §19 Templates | `CorrespondenceTemplate` (merge fields for employee letters). | Registry document templates that reuse that merge engine with reference and approval fields. |
| §20 Configuration | `registry.settings` domain setting (on/off, display name). `FeatureControl` per organisation. | Per-capability switches (requisitions, correspondence, governance, actions, finance), starter profiles, required fields, and retention rules. |
| §21 Permissions | 9 `registry.*` permissions and one shared visibility filter (`recordVisibilityWhere`) used by pages, search, export and the palette. | Split permissions (register external, correct issued, delete drafts, restore, manage authorities, import, audit view), record-level access lists, and attachment URL checks. |
| §22 Audit | `recordAuditEvent` inside transactions, plus the activity log. | Confidential view and download logging, legal hold, and retention disposal. |
| §24 Search | Cmd+K "References" group. Normal confidentiality only, 8 results. | Search by authority, tag, employee, linked record and approval reference. |
| §25 Reports | CSV export (formula-safe, audited). | Operational reports, XLSX through the existing `exceljs`, and PDF through the existing print pages. |
| §26 Import | CSV check, then all-or-nothing import. | Column mapping, XLSX, dry run, matching existing records, authority mapping, "set next number from history", and rollback per import batch. |

**Existing data to respect:** production has one type, Board Note (`BN.{YYYY}.{SEQ}`), and no issued references. Contract, asset and pay-run numbers stay on their SYSTEM counters, and none of them is regenerated. `Asset.supplierRef` and `EmploymentContract.documentReference` are free-text fields. They stay as they are, and the new links sit alongside them.

## 2. Architectural decisions

1. **One engine, one register.** Everything new hangs off `registry_records` and `numbering_*`. Requisitions, decisions, meetings and correspondence are *extensions* of a register record: 1:1 detail tables keyed by `recordId`. So every one of them has a reference, links, attachments, audit, search and permissions for free.
2. **Reference uniqueness becomes namespace-aware.** The key changes from `(org, reference)` to `(org, namespace, normalisedReference)`. The namespace is `INTERNAL` or `AUTH:<authorityId>`. Existing rows backfill to `INTERNAL`, and their normalised value is computed. No displayed reference changes.
3. **One external approval, many records.** An Executive Council Minute is registered once, as an EXTERNAL record, and `RegistryLink(type = AUTHORISES)` connects it to each contract, requisition or decision. It is never copied.
4. **Polymorphic links with a registry of target kinds.** `RegistryLink(fromRecordId, targetKind, targetId, relation)`, where target kinds are `REGISTRY_RECORD`, `EMPLOYEE`, `CONTRACT`, `ASSET`, `PAY_ITEM`, `DEPARTMENT` and so on. Each kind registers a resolver that checks the viewer's rights on the far side. A link never reveals a title the viewer could not otherwise see; they see "Restricted record" instead.
5. **Approvals go through the existing workflow engine.** Requisitions and submissions become new policy processes. Approval status on a record mirrors the workflow instance and is never set by generating a reference.
6. **Feature switches use `DomainSetting`** (`registry.settings` gains a `capabilities` object). Disabled capabilities vanish from nav, search, routes and actions on the server.
7. **No new infrastructure.** No search engine, queue or microservice. Postgres `pg_trgm` and GIN indexes handle partial-reference search, if the 100k test shows they are needed.
8. **Integration API.** EdgeProjects and future procurement get versioned route handlers under `/api/integrations/v1/registry/*`, authenticated by hashed per-organisation API keys. There is no shared database access.

## 3. Staged delivery

Each stage is a release of its own. Each one gets: an additive migration tested on a staging-restored container, unit and DB tests, typecheck, lint, a guarded build, staging e2e, and screenshots.

**R1 — Engine completion (Stage 1 gaps)**
- Reference source and issuing authorities, with namespace uniqueness and normalisation.
- Manual, external and historical registration with duplicate checks.
- Reservations, which expire back to *Reserved, unused* and are never reused, plus bulk generation (N references in one transaction).
- `{LOC}`, `{BRANCH}` (BusinessUnit), `{PROJECT}` and `{DD}` tokens, with matching scopes.
- Three status axes.
- Soft delete, recycle bin and restore. Supersede and correct-number. Legal hold. Dependency warning before delete.
- Attachments through `StoredFile`, and tags.
- Split permissions.
- A 100-way concurrency test across departments, tenants and rollovers, and 100k-row performance seeding.

**R2 — Links and module integration (Stage 2)**
- `RegistryLink` and a related-records panel.
- A "References" card on contracts, assets, payroll recurring items, employees and departments, with *Generate* or *Link existing* in place.
- Optional "approval required" for chosen payroll components, validated before a pay run is approved.
- Global search extensions and notifications.

**R3 — Administration (Stage 3)**
- Departmental requisitions, in both modes.
- Correspondence register.
- Meetings, submissions and decisions.
- Action tracker.
- Registry approval processes in the existing engine.
- Operational reports.

**R4 — Commercial (Stage 4)**
- Starter profiles and the full type library.
- Document templates.
- Upgraded import: mapping, XLSX, dry run and batch rollback.
- Financial authorisation tracking.
- Integration API.
- Saved views and customisable columns.
- Per-capability switches in Settings.

**Out of scope (documented, not stubbed):** a full procurement platform, a no-code form builder, and a GL or finance ledger. The brief allows "foundation plus documented limitation" for these, and nothing in the UI will pretend they exist.

## 4. Decisions needed from the owner

- **D1 — Number reuse after delete.** v0.73 lets an admin delete a reference, and deleting the latest one gives its number back. The brief (§8, §9 and acceptance criterion 8) says issued numbers must never be reused. Proposal: delete becomes a soft delete into a recycle bin, and the number stays retired. Permanent delete, with the number handed back, is kept only for references created in the last 24 hours that nothing links to, have no attachment, and are not under legal hold. That case is "I clicked Generate by mistake".
- **D2 — Release cadence.** Deploy each stage to production when staging is green, or stop before production for approval each time?
- **D3 — Starter library.** Install the ~120 brief types as *switched off* templates that any organisation can pick from? This is the current behaviour for the 15 templates. The alternative is a profile picker during set-up.

### Owner's answers (2026-12-09)

- **D1:** Retire numbers, with the 24-hour exception. A deleted reference goes to the recycle bin and its number is never reused. Permanent removal, which hands the number back, is allowed only for a reference created in the last 24 hours that has no links, no attachments and no legal hold.
- **D2:** Every release stops before production. Each one passes staging and gets screenshots, then waits for the owner's approval.
- **D3:** A starter-profile picker plus the full library. Choosing a profile adds its types switched off, ready for review.
