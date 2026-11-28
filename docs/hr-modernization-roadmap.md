# HR Modernization Implementation Roadmap — Q-NXUS

**Date:** 2026-11-26  
**Companion assessment:** [`hr-modernization-assessment.md`](./hr-modernization-assessment.md)  
**Constraint:** Enhance existing architecture. No wholesale redesign before roadmap review. Coordinate with mid-flight IA/chrome work (`docs/ia-chrome.md`). Do not commit/push from audit agents.

Complexity key: **S** (~1–3d) · **M** (~1–2w) · **L** (~2–4w) · **XL** (1–3mo / multi-sprint)

---

## 1. Guiding principles

1. **Enhance, don’t rebuild** — contracts, leave ledger, payroll statutory, RBAC, jobs runner stay.  
2. **Permissions-first** — every surface filters via existing codes in `prisma/seed-access-roles.ts`.  
3. **TT-capable** — TTD, org holidays, PAYE/NIS/HS; no US/EU hardcoding.  
4. **Chrome contract** — new UI follows `docs/ia-chrome.md` / Settings hub SoT.  
5. **Cmd+K over search bar** — user declined global search; palette is the findability path.  
6. **No decorative production claims** — ship behind real data + tests.  
7. **AI last** — Phase 5; never consequential approvals.  
8. **Auto-expire ≠ auto-terminate** — clarify product policy before changing `expire-ended-employment-contracts`.

---

## 2. Phase map (vision §21 → our gaps)

| Phase | Vision theme | Q-NXUS focus | Exit criteria (summary) |
| --- | --- | --- | --- |
| **1** | Audit, security, DB integrity, foundations | AuthZ audit, IA/chrome finish, sensitive masking, contract expire policy, test harness | Trust baseline + chrome stable |
| **2** | Employee, contracts, documents, JDs | 360 timeline, contract pipeline/templates, file versioning, JD UX | Employee spine “modern” without new modules |
| **3** | Advanced leave, ESS/MSS | Calendar/forecast/accrual jobs, manager workspace, leave UX | Leave ops + MSS usable daily |
| **4** | Workflow, notifications, reporting, lifecycle | Action inbox, notification unify, report pack gaps, on/offboarding polish | Cross-cutting ops glue |
| **5** | Planning, predictive, AI, advanced integrations | Scenarios, SSO/e-sign/API, AI assistant | Optional enterprise layer |

---

## 3. Phased backlog (prioritized)

### Phase 1 — Foundations & trust

| ID | Enhancement | Complexity | Depends on | Notes |
| --- | --- | --- | --- | --- |
| P1-01 | Complete IA/chrome pass on remaining hubs (coordinate, don’t fork) | M | In-flight chrome | `/`, people, contracts, payroll, settings, me |
| P1-02 | AuthZ route/action matrix doc + fix holes | M | — | Extend `STATUS.md` Sprint 1 pattern |
| P1-03 | Sensitive field masking policy (NIS/BIR/ID/salary) | M | P1-02 | Reuse `redact-identity`, bank crypto patterns |
| P1-04 | Contract expire vs terminate product rule + optional confirm/dry-run | S–M | — | `should-auto-expire-employment-contract.ts` |
| P1-05 | MFA (TOTP) for staff roles | L | P1-02 | New tables under User |
| P1-06 | Playwright smoke skeleton (login → hubs) | M | — | Playwright already in deps |
| P1-07 | DB integrity checks: one-current contract, leave balance invariants script | S | — | Ops/CI |
| P1-08 | Cmd+K command palette v1 (nav + settings + pending counts) | M | P1-01 | Use `cmdk`; permission-filtered |

**Phase 1 acceptance**

- [ ] Touched pages match `ia-chrome.md` checklist.  
- [ ] Deny-path tests for sample HR/payroll mutations.  
- [ ] Written policy for contract EXPIRED transition.  
- [ ] `npm test` green; smoke script documented.  
- [ ] Palette opens with Cmd+K / Ctrl+K; no global search bar regression.

---

### Phase 2 — Employee, contracts, documents, JDs

| ID | Enhancement | Complexity | Depends on | Notes |
| --- | --- | --- | --- | --- |
| P2-01 | Employee timeline panel (compose domain events) | M | P1-01 | `employee-profile.tsx` + data loader |
| P2-02 | Profile quick actions (request leave, new contract, issue letter, open payroll) | S | P2-01, P1-08 | Permission-gated |
| P2-03 | Effective-dated history (audit/event-backed) for key fields | L | P2-01 | Avoid premature column versioning |
| P2-04 | Contracts board (Kanban by status) on `/contracts` | M | P1-01 | Same queries as list |
| P2-05 | Contract templates (org-level draft starters) | M | — | New model or DomainSetting + file |
| P2-06 | E-sign provider adapter (optional) | L–XL | P2-05 | Keep manual sign timestamps as fallback |
| P2-07 | StoredFile versioning + replace flow | M | — | Checklist points at current |
| P2-08 | Document categories + completeness UX polish | M | P2-07 | Packs already exist |
| P2-09 | OCR verify-before-write (optional vendor) | XL | P2-07 | Never auto-write PII without human confirm |
| P2-10 | JD: role vs position vs assignment copy + print consistency | S | chrome | Mostly UX/docs in UI |
| P2-11 | JD AI draft (optional) | L | Phase 5 preference | Can stub behind feature flag later only |

**Phase 2 acceptance**

- [ ] Timeline shows ≥5 event types with deep links.  
- [ ] Board and list stay in sync; status transitions unchanged.  
- [ ] File replace preserves checksum + audit.  
- [ ] No auto-termination of employment from contract tools.  
- [ ] `contracts.*` / `people.*` / `documents.view` respected.

---

### Phase 3 — Advanced leave + ESS/MSS

| ID | Enhancement | Complexity | Depends on | Notes |
| --- | --- | --- | --- | --- |
| P3-01 | Team/org leave calendar | M–L | — | `/people/leave` + ESS read |
| P3-02 | Overlap/concurrency hints on request form | S | P3-01 | Query existing requests |
| P3-03 | Balance forecast (projected available) | M | leave ledger | Read-only projection |
| P3-04 | Accrual posting job for non–annual-grant methods | M–L | P1-07 | Only if UI exposes methods |
| P3-05 | Carry-forward / expiry automation audit + gaps | M | P3-04 | Align with forfeiture settings |
| P3-06 | Manager workspace (direct reports strip) | M | P1-08 | Reporting line already used |
| P3-07 | ESS polish: mobile leave + payslip findability | S | P1-01 | `/me/*` |
| P3-08 | File update request MSS review queue UX | S–M | — | Actions exist |

**Phase 3 acceptance**

- [ ] Calendar respects `leave.*` permissions.  
- [ ] Forecast never mutates ledger.  
- [ ] Accrual job idempotent under `scheduled-jobs-lock`.  
- [ ] Managers see only reports (when scope shipped) or current approver semantics documented.  
- [ ] Leave approve integrity tests still pass.

---

### Phase 4 — Workflow glue, notifications, reporting, lifecycle

| ID | Enhancement | Complexity | Depends on | Notes |
| --- | --- | --- | --- | --- |
| P4-01 | Unified action inbox (dashboard + `/notifications` actions) | L | P1-08, P3-06 | **Done (thin slice):** shared `src/core/attention` DTO + aggregator; `/notifications` = Action inbox (Needs you feeds it); home pulse + Open inbox; dismiss/read/deep links preserved — see `docs/ia-chrome.md` |
| P4-02 | Notification preference centres (email vs in-app) | M | — | DomainSetting |
| P4-03 | Extract shared approval-step helpers (not full engine) | M | — | Leave + contract |
| P4-04 | Visual workflow builder | XL | P4-03 pain | **Defer** unless complexity forces |
| P4-05 | Report gaps (headcount, turnover, overtime) TT-safe | M | reports module | Extend `report-definitions.ts` |
| P4-06 | Scheduled report email | L | email queue | |
| P4-07 | Ad-hoc report builder | XL | P4-05 | Phase 4 late / 5 |
| P4-08 | Lifecycle template admin UI + SLA reminders polish | M | existing cases | `/people/lifecycle` |
| P4-09 | Soft-touch recruitment (requisition only) | L | P4-08 | Full ATS = Phase 5 |
| P4-10 | Webhook/outbox for key events | L | jobs | Architecture improvement |

**Phase 4 acceptance**

- [x] Action inbox items are actionable and authorized. (P4-01 thin slice: Attention aggregator + inbox chrome)  
- [ ] New reports use `reports.view` + domain perms like existing catalog.  
- [ ] Lifecycle reminders visible in jobs list.  
- [ ] No generic workflow engine unless ADR approved.

---

### Phase 5 — Planning, AI, advanced integrations

| ID | Enhancement | Complexity | Depends on | Notes |
| --- | --- | --- | --- | --- |
| P5-01 | Workforce planning scenarios (FTE what-if) | XL | structure | New bounded context |
| P5-02 | Predictive attrition / leave risk (opt-in) | XL | analytics | Explainable; non-punitive UX |
| P5-03 | AI HR assistant (RAG over policies + permissions) | XL | MFA, audit | No approve/pay/terminate |
| P5-04 | SSO OIDC | L–XL | P1-05 | |
| P5-05 | Full ATS / recruitment | XL | P4-09 | |
| P5-06 | Partner API | XL | outbox | |

**Phase 5 acceptance**

- [ ] Feature flags for AI/SSO.  
- [ ] AI refuses consequential tools.  
- [ ] Planning scenarios cannot mutate live headcount without explicit publish.  
- [ ] Security review before enablement.

---

## 4. Dependency graph (high level)

```
P1-01 chrome ──┬── P1-08 Cmd+K ──┬── P2-02 quick actions
               │                 ├── P3-06 MSS
               │                 └── P4-01 action inbox
               ├── P2-01 timeline
               └── P2-04 contract board

P1-02 authZ ── P1-03 masking
            └── P1-05 MFA ── P5-03 AI / P5-04 SSO

P1-04 expire policy ── P2-04/P2-06 contract UX

P2-07 file versions ── P2-08/P2-09 documents

P3-01 calendar ── P3-02 overlap
P3-04 accrual job ── P3-05 carry-forward

P4-03 approval helpers ──?── P4-04 workflow engine (optional ADR)
P4-05 reports ── P4-06/P4-07
```

---

## 5. Complexity rollup

| Phase | Approx range | Risk notes |
| --- | --- | --- |
| 1 | 4–8 weeks | Chrome coordination; MFA largest |
| 2 | 6–12 weeks | E-sign/OCR are optional XL cut lines |
| 3 | 4–8 weeks | Accrual automation correctness |
| 4 | 6–12 weeks | Inbox + reports; avoid workflow XL trap |
| 5 | 3–9+ months | Only with clear enterprise demand |

Cut lines (ship without): P2-06, P2-09, P2-11, P4-04, P4-07, entire Phase 5.

---

## 6. Comprehensive testing strategy

### 6.1 Layers

| Layer | Tooling | Owns |
| --- | --- | --- |
| Unit | Vitest (existing ~167 tests) | Leave math, contract rules, capabilities, money |
| Component | Vitest + RTL (add as needed) | Palette, inbox rows, board cards |
| Integration | Vitest + test DB (add) | Activate contract, leave reserve/approve, lifecycle open |
| E2E smoke | Playwright | Auth, dashboard, employee, leave request, settings hub |
| Security | Permission matrix tests | Each new surface deny/allow |
| Jobs | Existing lock tests + job result assertions | Accrual, expire, reminders idempotent |
| Manual TT | Checklist | PAYE month close, holiday calendar, gratuity |

### 6.2 Phase gates

- **Phase 1:** `npm test` + Playwright smoke + authZ matrix sample.  
- **Phase 2:** Contract lifecycle smoke + file version audit assertions.  
- **Phase 3:** Leave concurrency tests + calendar permission tests.  
- **Phase 4:** Inbox authorization + report export snapshot.  
- **Phase 5:** Threat model + red-team AI tool permissions.

### 6.3 Non-goals

- 100% E2E coverage of payroll (keep parallel payroll compare script).  
- Visual regression farm before chrome stabilizes.

---

## 7. Measurable acceptance criteria (program-level)

1. **No rebuild:** Payroll posting, leave ledger, and contract activate paths remain the system of record.  
2. **Permission parity:** New UI never exceeds seeded permission codes without seed + docs update.  
3. **TT defaults:** Currency TTD; dates `en-TT` where user-facing; holidays org-configured.  
4. **Chrome:** New pages pass `ia-chrome.md` verify list.  
5. **Findability:** Cmd+K ships; global search bar not restored unless ADR.  
6. **Safety:** AI/OCR cannot write employment/pay/leave decisions without human confirm.  
7. **Jobs:** New automations registered in `scheduled-jobs.ts` with lock + idempotency.  
8. **Audit:** Approve/activate/terminate/file-replace emit `AuditEvent`.  
9. **Testing:** Each phase meets §6.2 gates.  
10. **Docs:** Update this roadmap status checkboxes when items complete.

---

## 8. Recommended UX improvements (implementation order)

1. Finish chrome/IA (P1-01).  
2. Cmd+K palette (P1-08).  
3. Action-oriented dashboard metrics → inbox (P4-01; early slice in Phase 1 dashboard only if cheap).  
4. Employee timeline + quick actions (P2-01/02).  
5. Contracts board (P2-04).  
6. Leave calendar (P3-01).  
7. Manager workspace (P3-06).  
8. Notification actionability (P4-01/02).

Detail and rationale: assessment §4.

---

## 9. DB / architecture improvements (implementation order)

1. Policy + optional guards around contract expire (P1-04).  
2. Integrity scripts (P1-07).  
3. File versioning model (P2-07).  
4. Optional `EmployeeTimelineEvent` materialization only if compose queries slow.  
5. Accrual job (P3-04).  
6. Shared approval helpers (P4-03) before any workflow engine.  
7. Outbox (P4-10) before partner API.  
8. Planning schema isolated (P5-01).

---

## 10. Security recommendations (implementation order)

1. AuthZ audit (P1-02).  
2. Masking (P1-03).  
3. MFA (P1-05).  
4. Download ACL review on `StoredFile`.  
5. SSO (P5-04).  
6. Record-level manager scope when MSS expands.  
7. AI permission sandbox (P5-03).

---

## 11. Feature comparison → build decision

| Vision item | Build now? | Phase | Decision |
| --- | --- | --- | --- |
| Command centre | Yes (enhance dashboard) | 1→4 | Extend, don’t replace |
| Employee 360 | Yes | 2 | Timeline on existing profile |
| Contract lifecycle | Enhance | 2 | Board/templates/e-sign optional |
| Leave engine | Enhance | 3 | Keep ledger |
| Documents | Enhance | 2 | Versioning before OCR |
| JD/positions | Enhance | 2 | UX clarity; AI later |
| Workforce planning | Defer | 5 | Missing today |
| ESS/MSS | Yes | 3 | ESS strong; MSS thin |
| Workflow engine | Defer | 4? | Helpers first |
| AI assistant | Defer | 5 | |
| Reports | Enhance catalog first | 4 | Builder later |
| Lifecycle | Enhance | 4 | ATS later |
| Cmd+K UX | Yes | 1 | Prefer over search bar |
| Notifications inbox | Yes | 4 | |
| TT config | Maintain | 1–3 | |
| Security MFA/SSO | MFA yes / SSO later | 1 / 5 | |
| Integrations | Selective | 4–5 | |
| Testing | Continuous | 1–5 | |

---

## 12. Status summary (program)

| Status | Items |
| --- | --- |
| **Implemented** | Core HR/payroll spine, leave ledger, contracts, ESS, jobs, RBAC, audit, fixed reports, operational dashboard v1 |
| **In progress** | IA/chrome modernization |
| **Pending (post-review)** | Phases 1–4 backlog above |
| **Deferred** | Workflow builder, report builder, ATS, planning, AI, SSO |
| **Unsupported near-term** | Multi-country HRIS, global search bar restoration, decorative AI |

---

## 13. Top 10 builds after roadmap review

Recommended first implementation tranche (value × feasibility × security):

1. **P1-01** — Finish IA/chrome alignment (coordinate with mid-flight work).  
2. **P1-02** — AuthZ matrix + hole fixes.  
3. **P1-04** — Contract expire vs terminate policy (code + docs).  
4. **P1-08** — Cmd+K command palette v1.  
5. **P1-06** — Playwright smoke on :3100.  
6. **P2-01 / P2-02** — Employee timeline + quick actions.  
7. **P4-01** (thin slice) — Unified Action inbox (`src/core/attention` + `/notifications`) — **done**.  
8. **P2-04** — Contracts Kanban board.  
9. **P3-01 / P3-02** — Leave calendar + overlap hints.  
10. **P1-05** — MFA for staff (or **P2-07** file versioning if MFA blocked on product).

---

## 14. Review checklist (before coding features)

- [ ] Stakeholders accept phase cut lines (especially e-sign, OCR, workflow engine, AI).  
- [ ] Confirm contract auto-expire behaviour.  
- [ ] Confirm Cmd+K over search bar.  
- [ ] Assign owner for chrome merge conflicts.  
- [ ] Prioritize MFA vs MSS if capacity-constrained.  
- [ ] Legal review before any Data Protection marketing claims.

---

*Update checkboxes and Top 10 as decisions land. Assessment detail remains in [`hr-modernization-assessment.md`](./hr-modernization-assessment.md).*
