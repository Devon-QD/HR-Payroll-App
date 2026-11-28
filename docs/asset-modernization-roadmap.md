# Asset Modernization Implementation Roadmap — Q-NXUS

**Date:** 2026-11-27  
**Companion assessment:** [`asset-modernization-assessment.md`](./asset-modernization-assessment.md)  
**Constraint:** Enhance existing register/custody. No wholesale redesign or destructive migration before roadmap review. Coordinate with IA/chrome (`docs/ia-chrome.md`). Do not commit/push from audit agents. MFA remains deferred globally unless an assets-specific authZ hole is found. Do not rebuild working features; do not create parallel employee/dept/org records; do not ship placeholder analytics.

Complexity key: **S** (~1–3d) · **M** (~1–2w) · **L** (~2–4w) · **XL** (1–3mo / multi-sprint)

Value tags: **Essential** · **High-value** · **Advanced** · **Optional** · **Future**

---

## 1. Guiding principles

1. **Enhance, don’t rebuild** — Asset / AssetAssignment / kit / locks / HR FKs stay.  
2. **Permissions-first** — `assets.view` / `assets.manage` + feature flag; seed + docs before new codes.  
3. **Reuse people & locations** — Employee and Location are SoT; no shadow masters.  
4. **Chrome contract** — PageHeader identity, OverflowMenu, CreateModal only when short; custody stays dialogs.  
5. **Cmd+K over search bar** — extend palette with asset actions; do not restore header search.  
6. **No decorative production claims** — metrics only from real queries + permissions.  
7. **AI last** — Phase 5; never auto-assign/dispose/retire.  
8. **MFA deferred globally** — fix assets authZ holes; don’t invent assets-only MFA.  
9. **Domain doc is aspirational** — `ASSET-MANAGEMENT.md` guides gaps; enums expand deliberately.  
10. **TT-capable** — default TTD; no US tax/depreciation hardcoding without ADR.

---

## 2. Phase map (vision §32 → our gaps)

| Phase | Vision theme | Q-NXUS focus | Exit criteria (summary) |
| --- | --- | --- | --- |
| **1** | Audit, security, integrity, foundations | AuthZ/export checks, custody invariants, command-centre real tiles, Cmd+K asset actions, lifecycle return gate, document wire-or-defer, Vitest custody | Trust + findability + closed-loop offboarding |
| **2** | Register excellence | Labels/QR, AssetDocument UI, loan due dates, suppliers/warranty, disposal workflow, asset report pack | Daily IT/HR asset ops modern without CMMS |
| **3** | Operations depth | Physical verification, relationship types beyond kit, mobile scan UX, alert preferences | Verifiable estate |
| **4** | Financial & maintenance | Depreciation/NBV, CapEx waves, light work orders, health / repair-vs-replace | Finance-aware + light CMMS |
| **5** | Enterprise optional | Discovery, SAM, procurement/PM links, floor plans, AI, IoT | Only with clear demand |

---

## 3. Phased backlog (prioritized)

### Phase 1 — Foundations & trust (**Essential**)

| ID | Enhancement | Value | Complexity | Depends on | Notes |
| --- | --- | --- | --- | --- | --- |
| A1-01 | Assets authZ pass: pages, actions, `/assets/export`, ESS vs detail | Essential | S–M | — | **Done** — org scope, export 403, deny-policy tests, authz-matrix |
| A1-02 | Custody integrity: script + tests for one open assignment; kit assign rules | Essential | M | — | Consider partial unique after backfill |
| A1-03 | Decision: wire `AssetDocument` MVP **or** document deferred in STATUS | Essential | S | — | Avoid orphan schema silence |
| A1-04 | Wire or remove dead `canViewAssets`; add **real** home/hub attention metrics | Essential | M | A1-01 | Counts: assigned, available, in repair, warranty ≤90d — no charts without data |
| A1-05 | Cmd+K asset actions (new, receive, warranty filter, in repair, my assets) | Essential | S | palette exists | Permission-filtered |
| A1-06 | Offboarding: block/warn complete while employee has open custody | Essential | M | lifecycle complete path | **Done** — **hard block** on RETURN_ASSETS + UI warn + deep-link |
| A1-07 | Surface `expectedReturnAt` on LOAN assign **or** hide until used | Essential hygiene | S | — | Stop schema lie |
| A1-08 | Vitest: assign/transfer/return concurrency + paired-child refusal | Essential | M | — | Mirror leave lock test style |
| A1-09 | Playwright smoke: login → `/assets` → detail (manage user) | Essential | S–M | — | Playwright in deps |
| A1-10 | Confirm ESS cannot enumerate others’ assets; org scope on getters | Essential | S | A1-01 | **Done** — `/me/assets/[id]` own-only; getters org-scoped |

**Phase 1 acceptance**

- [x] Deny-path tests for sample asset mutations + export.  
- [ ] Integrity script documents zero double-open assignments in clean DB.  
- [ ] Home or Assets hub shows ≥3 real, permission-gated attention counts.  
- [ ] Cmd+K lists ≥3 asset actions for `assets.manage`; my assets for ESS.  
- [x] Offboarding completion respects open custody policy (**hard block** on RETURN_ASSETS while assigned assets remain; UI warn + deep-link).  
- [ ] `npm test` green including new custody tests.  
- [ ] No MFA scope creep; no header search bar.  
- [ ] AssetDocument either uploadable or explicitly deferred in docs.

---

### Phase 2 — Register excellence (**Essential** / **High-value**)

| ID | Enhancement | Value | Complexity | Depends on | Notes |
| --- | --- | --- | --- | --- | --- |
| A2-01 | AssetDocument upload/list (StoredFile + kinds) | High-value | M | A1-03 wire | Receipt/photo/handover |
| A2-02 | Printable labels / QR for `assetNumber` (+ tag) | High-value | M | — | HTML/PDF print route |
| A2-03 | Scan/lookup landing (`/assets/by-tag?` or Cmd+K) | High-value | S–M | A2-02 | Mobile camera optional later |
| A2-04 | Loan overdue: expectedReturnAt UI + hub filter + optional notify | High-value | M | A1-07, jobs | |
| A2-05 | Supplier name/ref + warranty reminder job | High-value | M | notifications/jobs | |
| A2-06 | Disposal / lost / stolen guided flow + audit (not only free-status edit) | High-value | M | A1-02 | Keep statuses; add confirmation |
| A2-07 | Reports: register, by employee, warranty, custody movement | Essential | M | reports module | New category `assets` |
| A2-08 | Onboarding: “Assign from available” from `ASSIGN_EQUIPMENT` task | High-value | M | A1-06 patterns | Reuse assign action |
| A2-09 | HubEmptyState / attention polish on `/assets` | Essential | S | A1-04 | ia-chrome |
| A2-10 | Optional `assets.retire` / finer permission — only if role split needed | Optional | M | seed | Avoid permission sprawl |

**Phase 2 acceptance**

- [ ] Documents download ACL + audit.  
- [ ] Label page prints scannable code resolving to asset detail.  
- [ ] ≥3 asset reports in catalog with `reports.view` + `assets.view`.  
- [ ] Warranty/loan jobs idempotent under scheduled-jobs lock.  
- [ ] Disposal path cannot silently reassign disposed/retired without reactivation rule.  
- [ ] Chrome checklist on touched assets pages.

---

### Phase 3 — Operations (**High-value**)

| ID | Enhancement | Value | Complexity | Depends on | Notes |
| --- | --- | --- | --- | --- | --- |
| A3-01 | Physical verification campaign (snapshot + line OK/Missing/Damaged) | High-value | L | A1-02 | **Done (lite)** — campaigns + lines; observe ≠ register write |
| A3-02 | Relationship types beyond kit (e.g. MONITOR_OF already kit; add DEPENDS_ON sparingly) | High-value | M | — | Don’t over-model CMDB |
| A3-03 | Mobile-friendly scan → assign/verify | High-value | M | A2-03 | **Done (lite)** — `/assets/by-tag?mode=assign\|verify` |
| A3-04 | Notification preferences for asset alerts | High-value | M | A2-05 | DomainSetting |
| A3-05 | Configurable category/type via ReferenceData (ADR + migrate) | High-value | L | ADR | Only when enums hurt |
| A3-06 | ESS acknowledge receipt / report damage | Optional | M | A2-01 | **Done** — `/me/assets` + detail; `AssetEssReport` + assignment receipt fields; audit; own-custody only |

**Phase 3 acceptance**

- [x] Verification campaign closable with variance report. *(A3-01 lite: close marks remaining PENDING→MISSING; reconcile required for register writes)*  
- [ ] No CMDB sprawl without ADR.  
- [ ] Taxonomy migration reversible / mapped from enums.

---

### Phase 4 — Financial & light CMMS (**Advanced**)

| ID | Enhancement | Value | Complexity | Depends on | Notes |
| --- | --- | --- | --- | --- | --- |
| A4-01 | Depreciation method + useful life + NBV report | Advanced | L | A2-07 | TT accounting review |
| A4-02 | CapEx / replacement wave forecast (read-only) | Advanced | L | A4-01 | No fake charts |
| A4-03 | Light work orders (open/close against asset) | Advanced | L–XL | — | Not full Maximo |
| A4-04 | Health score (age + condition + repair count) | Advanced | M | A4-03 optional | Explainable |
| A4-05 | Repair-vs-replace suggestion (rules, not AI) | Advanced | M | A4-01, A4-04 | Human decides |
| A4-06 | Stockroom qty for non-serialized consumables | Advanced | XL | product | May be out of scope |

**Phase 4 acceptance**

- [ ] NBV report reconciles to purchaseCost inputs.  
- [ ] Work orders cannot assign RETIRED/LOST assets as available.  
- [ ] Suggestions never auto-retire.

---

### Phase 5 — Enterprise optional (**Optional** / **Future**)

| ID | Enhancement | Value | Complexity | Depends on | Notes |
| --- | --- | --- | --- | --- | --- |
| A5-01 | IT discovery / MDM import adapters | Optional | XL | integrations | |
| A5-02 | SAM / license entitlements | Optional | XL | — | |
| A5-03 | Procurement PO → receive → asset | Future | XL | procurement domain | |
| A5-04 | Floor plans / space pins | Future | XL | facilities | |
| A5-05 | AI asset assistant (RAG, permission-grounded) | Future | XL | audit, preferably MFA program | No consequential tools |
| A5-06 | IoT telemetry | Optional | XL | — | N/A until demand |
| A5-07 | SSO (global) | Future | L–XL | org security program | Not assets-specific |

**Phase 5 acceptance**

- [ ] Feature flags for discovery/SAM/AI.  
- [ ] AI cannot assign/dispose/approve.  
- [ ] Security review before enablement.

---

## 4. Dependency graph (high level)

```
A1-01 authZ ──┬── A1-04 command metrics
              ├── A1-10 ESS scope
              └── A2-07 reports

A1-02 integrity ──┬── A2-06 disposal
                  ├── A3-01 verification
                  └── A4-03 work orders

A1-05 Cmd+K ── A2-03 scan lookup

A1-06 offboarding gate ── A2-08 onboarding assign

A1-03/A1-07 hygiene ── A2-01 documents / A2-04 loans

A2-05 warranty job ── A3-04 notify prefs

A2-07 reports ── A4-01 depreciation report

A4-01/A4-04 ── A4-05 repair-vs-replace

A3-05 taxonomy ADR ──?── long-term classification

Phase 5 items independent after Phase 2 spine stable
```

---

## 5. Complexity rollup

| Phase | Approx range | Risk notes |
| --- | --- | --- |
| 1 | 2–5 weeks | Lifecycle completion coupling; integrity backfill |
| 2 | 4–8 weeks | Jobs/notify coordination; label print quality |
| 3 | 4–10 weeks | Verification UX; taxonomy migration |
| 4 | 8–16 weeks | Accounting correctness; CMMS scope creep |
| 5 | 3–12+ months | Only with enterprise demand |

**Cut lines (ship without):** A2-10, A3-06, A4-06, entire Phase 5, full taxonomy migrate if enums still fit, MFA.

---

## 6. Comprehensive testing strategy

### 6.1 Layers

| Layer | Tooling | Owns |
| --- | --- | --- |
| Unit | Vitest | Enums, status transitions, release helper, future NBV math |
| Action/integration | Vitest + DB | Assign/transfer/return locks, kit cascade, offboarding gate |
| Component | RTL as needed | Assign dialog, label print |
| E2E smoke | Playwright | Login → assets hub → detail → (manage) assign dialog open |
| Security | Permission matrix | view vs manage vs ESS; export 403 |
| Jobs | Lock + idempotency | Warranty/loan reminders |
| Manual | Checklist | Bulk receive, pair/unpair, export Excel, offboarding with assets |

### 6.2 Phase gates

- **Phase 1:** `npm test` + authZ samples + custody concurrency + smoke `/assets`.  
- **Phase 2:** Document ACL + report export + job idempotency.  
- **Phase 3:** Verification variance + taxonomy mapping tests if migrated.  
- **Phase 4:** NBV fixture tests + WO status guards.  
- **Phase 5:** Threat model for imports/AI tools.

### 6.3 Non-goals

- Full E2E of every status.  
- Visual regression farm before chrome stable.  
- Load testing discovery pipelines before Phase 5.

---

## 7. Measurable acceptance criteria (program-level)

1. **No rebuild** of Asset/Assignment custody spine.  
2. **No parallel** Employee/Department/Organization asset masters.  
3. **Permission parity** with seed + authz-matrix updates.  
4. **Real metrics only** — no placeholder analytics.  
5. **Chrome** matches `ia-chrome.md` on touched surfaces.  
6. **Cmd+K** extended; header search not restored.  
7. **MFA** not implemented under assets guise.  
8. **Jobs** registered with lock + idempotency.  
9. **Audit** on assign/return/dispose/verify/document.  
10. **Docs** — this roadmap checkboxes updated when items complete.

---

## 8. Recommended UX improvements (implementation order)

1. Hub/home real attention counts (A1-04).  
2. Cmd+K asset actions (A1-05).  
3. Offboarding custody gate UX copy (A1-06).  
4. Documents on Asset 360 (A2-01).  
5. Label print (A2-02).  
6. Report pack entry points from OverflowMenu (A2-07).  
7. Verification campaign UI (A3-01).  
8. Avoid empty Finance tabs until A4-01.

Detail: assessment §8.

---

## 9. DB / architecture improvements (implementation order)

1. Integrity script + tests (A1-02).  
2. expectedReturnAt product decision (A1-07).  
3. AssetDocument wire (A2-01) or defer note.  
4. Disposal fields if guided flow needs them (A2-06).  
5. Verification tables (A3-01).  
6. Taxonomy ADR before enum break (A3-05).  
7. Depreciation fields (A4-01).  
8. Work order tables (A4-03) only with scope lock.  
9. Outbox/import for discovery (A5-01) after HR outbox patterns if any.

---

## 10. Security recommendations (implementation order)

1. A1-01 / A1-10 authZ + ESS scope.  
2. Document download ACL with A2-01.  
3. Optional cost masking for view-only.  
4. Finer `assets.dispose` only if required (A2-10).  
5. Import signing/secrets for discovery (A5-01).  
6. AI tool sandbox (A5-05).  
7. MFA/SSO — **global** programs, not this roadmap’s Phase 1.

---

## 11. Feature comparison → build decision

| Vision item | Build now? | Phase | Decision |
| --- | --- | --- | --- |
| Classification IA | Enhance chrome now; taxonomy later | 1 / 3 | Don’t migrate enums prematurely |
| Command centre | Yes | 1 | Real counts only |
| Asset 360 | Enhance | 1–2 | Docs + don’t fake panels |
| Registration | Enhance | 2 | Bulk already exists |
| QR/labels | Yes | 2 | High leverage |
| HR integration | Yes closed-loop | 1–2 | No parallel records |
| Custody/movement | Preserve + test | 1 | Already strong |
| Locations/floor plans | Sites yes; plans later | 5 | |
| Physical verification | Yes | 3 | |
| Financial/depreciation | Later | 4 | |
| CapEx | Later | 4 | |
| CMMS | Light only | 4 | Cut if scope creeps |
| Health / repair-replace | Rules engine | 4 | |
| Relationships | Kit now; more later | 3 | |
| IT discovery | Defer | 5 | |
| SAM | Defer | 5 | |
| Inventory stockrooms | Defer/cut | 4–5 | |
| Warranty/suppliers | Yes | 2 | |
| Procurement | Defer | 5 | |
| Disposal | Guided | 2 | |
| Alerts/automation | Yes | 2–3 | |
| AI | Defer | 5 | |
| Reporting | Yes | 2 | |
| UX/mobile/Cmd+K | Yes | 1–3 | |
| Integrity/security | Yes | 1 | MFA deferred |
| IoT | N/A | 5 | Optional |
| Testing | Continuous | 1–5 | |

---

## 12. Status summary (program)

| Status | Items |
| --- | --- |
| **Implemented** | Register, custody, kits, bulk receive, export, employee/ESS surfaces, audit, locks, feature flag, IA-aligned assets hub |
| **In progress** | None from this audit (docs only) |
| **Pending (post-review)** | Phases 1–4 backlog |
| **Deferred** | MFA/SSO, full CMMS, SAM, discovery, floor plans, AI, IoT |
| **Unsupported near-term** | Rebuild, parallel HR masters, placeholder analytics, header search restoration |

---

## 13. Top 10 builds after roadmap review

Ordered by value × feasibility × risk reduction (post-stakeholder review):

**Status (0.5.0):** Top 10 implemented in-tree. Migration `20261127020000_asset_supplier_and_loan_due` applied for supplier fields + overdue-loan index.

| # | Items | Status |
| --- | --- | --- |
| 1 | A1-01 / A1-10 authZ + ESS scope | **Done** |
| 2 | A1-02 / A1-08 custody integrity + tests | **Done** |
| 3 | A1-04 hub / home attention metrics | **Done** |
| 4 | A1-05 Cmd+K asset actions | **Done** |
| 5 | A1-06 offboarding open-custody gate | **Done** |
| 6 | A1-03 / A2-01 AssetDocument upload/list | **Done** |
| 7 | A2-07 asset reports catalog | **Done** |
| 8 | A2-02 / A2-03 labels/QR + `/assets/by-tag` | **Done** |
| 9 | A1-07 / A2-04 / A2-05 loan due + warranty job | **Done** |
| 10 | A2-06 / A2-08 disposal + assign-from-pool | **Done** |

1. **A1-01 / A1-10** — Assets authZ + ESS/detail scope confirmation.  
2. **A1-02 / A1-08** — Custody integrity script + concurrency/kit tests.  
3. **A1-04** — Real asset command-centre / hub attention metrics.  
4. **A1-05** — Cmd+K asset actions (no header search).  
5. **A1-06** — Offboarding open-custody gate.  
6. **A1-03 / A2-01** — AssetDocument wire (or explicit defer + then upload).  
7. **A2-07** — Asset reports in catalog.  
8. **A2-02 / A2-03** — Labels/QR + lookup.  
9. **A1-07 / A2-04 / A2-05** — Loan due dates + warranty job/notify.  
10. **A2-06 / A2-08** — Disposal guided flow + onboarding assign-from-pool.

---

## 14. Review checklist (before coding features)

- [ ] Stakeholders accept phase cut lines (CMMS, SAM, discovery, AI, stockrooms).  
- [x] Confirm offboarding **block** vs **warn** on open assets. → **Hard block** (A1-06).  
- [ ] Confirm AssetDocument ship-now vs defer.  
- [ ] Confirm Cmd+K extension (already preferred over search bar).  
- [ ] Confirm MFA stays global-deferred.  
- [ ] Assign owner for any taxonomy enum migration ADR.  
- [ ] Accounting stakeholder before depreciation (Phase 4).  
- [ ] No decorative dashboards approved.

---

## 15. Implementation status report (roadmap view)

| Area | Status | Next phase |
| --- | --- | --- |
| Register & custody MVP | **Done** | Maintain |
| HR tabs / ESS / timeline | **Done** (assign-from-pool + offboarding gate) | Phase 2 polish |
| Kits / bulk / export | **Done** | — |
| Command centre / Needs you | **Done** (real tiles + overdue loans) | Maintain |
| Documents | **Done** (upload/list + ACL download) | Phase 3 ESS ack optional |
| Reports / jobs / notify | **Done** (register/unassigned/warranty/returns + loan/warranty jobs) | Phase 3 prefs |
| Labels / QR / by-tag lookup | **Done** | Maintain |
| Disposal / loan due / suppliers | **Done** | — |
| Verification campaigns + scan assign/verify | **Done (lite)** | Reconcile UX polish |
| Finance / CMMS | **Not started** | Phase 4 |
| MFA | **Deferred globally** | Outside assets Phase 1 |

---

*Update checkboxes and Top 10 as decisions land. Assessment detail: [`asset-modernization-assessment.md`](./asset-modernization-assessment.md).*
