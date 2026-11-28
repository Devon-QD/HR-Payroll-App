# HR Modernization Assessment — Q-NXUS (Configurable)

**Date:** 2026-11-26  
**Scope:** Codebase audit of `/Users/devon/Projects/q-nxus` (Next.js 16, Prisma/Postgres, Trinidad & Tobago–oriented HR + Payroll).  
**Dev:** `http://localhost:3100` (`npm run dev`).  
**Constraint:** Assessment and roadmap only — no wholesale redesign or decorative “production-ready” stubs in this pass.

**Companion:** [`hr-modernization-roadmap.md`](./hr-modernization-roadmap.md)

---

## 0. Executive posture

Q-NXUS is already a **strong modular monolith** for SMB→mid-market TT HR/payroll: employment contracts with lifecycle, leave with ledger + concurrency controls, employee file packs, onboarding/offboarding cases, TT statutory payroll (PAYE/NIS/HS), ACH/bank exports, notifications, audit, and fine-grained permissions. It is **not** a greenfield rebuild candidate.

Gaps vs modern HRMS (BambooHR / HiBob / Rippling / Personio / Workday / Zoho People / SuccessFactors) are concentrated in:

1. **Command-centre intelligence** (widgets, unified action inbox, drill-downs).  
2. **Employee 360 / effective-dated history UX** (data mostly exists; workspace is tabbed, not timeline-first).  
3. **Generic workflow engine** (domain-embedded approvals only).  
4. **Document platform depth** (storage + checklist yes; versioning/OCR/categories incomplete).  
5. **Workforce planning & recruitment** (org chart partial; planning/ATS missing).  
6. **Optional AI assistant** (absent; correctly deferred until permission-grounded RAG exists).  
7. **Modern UX power tools** (`cmdk` dependency present; no Cmd+K palette wired).  
8. **Security depth** (RBAC strong; MFA/SSO/field-level ACL largely missing).

**Chrome / IA note:** Shell modernization is **mid-flight**. Living contract: [`ia-chrome.md`](./ia-chrome.md), tokens [`design-tokens.md`](./design-tokens.md), mock `/design/shell-mock`. Shared pieces already in tree: `PageHeader` identity rows, `OverflowMenu`, `CreateModal`, `HubEmptyState` / `HubAttentionStrip`, Settings hub as catalog SoT (`src/config/settings-nav.config.ts`). Do **not** fight parallel chrome/IA work; new HR features should consume these patterns.

---

## 1. Comprehensive assessment of the existing application

### 1.1 Architecture snapshot

| Layer | Location | Notes |
| --- | --- | --- |
| Routes (App Router) | `app/` | Hubs: `/`, `/people`, `/payroll`, `/contracts`, `/assets`, `/reports`, `/settings`, `/me`, `/notifications` |
| Modules | `src/modules/{hr,payroll,admin,auth,notifications,audit,assets,jobs,reports}` | Modular monolith; good separation |
| Core chrome | `src/core/`, `src/components/`, `src/config/` | Nav, dashboard, hub UI |
| Schema | `prisma/schema.prisma` (~4.5k lines) | Multi-schema: `hr`, `payroll`, plus platform models |
| Auth edge | `proxy.ts` | Session cookie gate; public `/login`, `/privacy`; must-change-password |
| Jobs | `src/modules/jobs/scheduled-jobs.ts` + `instrumentation.ts` | Opt-in in-process interval or `npm run jobs:run` |
| Specs (aspirational) | `docs/business-domain/*`, `docs/ARCHITECTURE.md` | Rich target docs; implementation lag varies by domain |

### 1.2 Permission model (concrete keys)

Seeded in `prisma/seed-access-roles.ts`. Capability helpers: `src/modules/auth/lib/capability-check.ts`, `role-capabilities.ts`, `get-user-capabilities`.

**Self-service:** `notification.view_own`, `people.profile.view_own`, `leave.request`

**People / HR:** `people.directory.view`, `people.manage`, `contracts.view`, `contracts.manage`, `documents.view`, `reports.view`

**Leave:** `leave.request`, `leave.approve`, `leave.manage`

**Assets:** `assets.view`, `assets.manage`

**Payroll (broad + fine-grained):** `payroll.view|setup|manage`, tax profile, prior employment, statutory override, tax projection, bank accounts (incl. `view_sensitive`), ACH, allocations, payment batches, etc.

**Admin / identity / audit:** `administration.view|manage|*`, `identity.user.*`, `identity.role.*`, `identity.permission.view`, `audit.view`

**Role templates:** `SYSTEM_ADMINISTRATOR`, `HR_ADMINISTRATOR`, `HR_PAYROLL_ADMINISTRATOR`, `HR_CLERK`, `HR_LEAVE_OFFICER`, `PAYROLL_CLERK`, `PAYROLL_OFFICER`, `LEAVE_APPROVER`, plus `EMPLOYEE` self-service.

**Strengths:** Fine-grained payroll banking permissions; SYSTEM_ADMIN bypass explicit; admin write vs view split.  
**Limits:** Mostly **org-wide capability**, not department/manager record-scope or field-level ACL (except selective masking helpers e.g. bank crypto / `redact-identity`).

### 1.3 Domain-by-domain reality

#### A. Operational home / dashboard

- **Implemented:** `src/core/dashboard/get-operational-home.ts` + `dashboard-page.tsx` — pending leave for approver, contracts expiring (90d), probation ending, currently-on-leave count, vacation forfeiture warning, permission-gated metric tiles, hub chrome.
- **Partial:** Fixed metric set; no user-configurable widgets; limited drill-down beyond links; not a true “action centre” merging all actionable items.
- **Classification:** Partially implemented → Requires enhancement.

#### B. People directory & employee record

- **Routes:** `/people`, `/people/employees/new`, `/people/employees/[id]` (+ contracts, documents/file, job-description, appraisals, assets, assignments, credentials, qualifications, training, payroll deep-link).
- **Models:** `Employee`, `EmployeeAssignment`, `Department`, `Position`, workforce categories, statutory IDs (NIS/BIR), emergency contacts.
- **Tabs:** `employeeEntityTabs` — profile / contracts / file / JD / appraisals / assets / payroll.
- **Missing vs 360 vision:** Unified timeline of events; effective-dated field history UI; quick-action command surface; manager-scoped team views beyond leave approvals / team documents.
- **Classification:** Partially implemented (strong record; weak 360 UX).

#### C. Employment contracts

- **Routes:** `/contracts`, employee nested contract CRUD/renew/amend/edit, print flows.
- **Model:** `EmploymentContract` — types, change types, statuses, approval steps, signatures timestamps (`employeeSignedAt` / `orgSignedAt`), allowances, JD link, leave entitlement overrides, one-current partial unique, TTD default currency.
- **Lifecycle services:** activate, commence scheduled, expire ended, renew/amend, gratuity hooks, payroll readiness sync after activate.
- **Important behaviour:** Scheduled job `expire-ended-employment-contracts` moves past-`endDate` ACTIVE/SUPERSEDED → EXPIRED (status hygiene). This is **not** silent employee termination, but vision language “no auto-terminate” should be clarified in product policy (confirm vs auto status flip).
- **Missing:** External e-sign integration; contract templates library; Kanban pipeline board; visual SLA alerts beyond dashboard/notifications.
- **Classification:** Fully implemented for core lifecycle; Requires enhancement for pipeline/e-sign/templates.

#### D. Leave engine

- **Models:** `LeaveType`, `LeaveEntitlementRule` (accrual methods in schema), `EmployeeLeaveBalance`, `LeaveBalanceTransaction`, `LeaveRequest` + days, approval steps, acknowledgements, attachments.
- **Ops UI:** `/people/leave`, balances, types; Settings for leave workflow/holidays; ESS `/me/leave`.
- **Integrity:** Approver-scoped decisions, optimistic locking, balance math tests (`leave-balance-math.ts`), holidays via `OrganizationHoliday`, unpaid leave → payroll deduction (documented in `STATUS.md`).
- **Jobs:** vacation forfeiture reminders.
- **Gaps:** Team/org leave calendar UX; forecasting; full monthly accrual job automation vs annual grant; concurrency-safe but not “policy studio” rich; no carry-forward automation completeness audit in this pass beyond schema fields.
- **Classification:** Partially implemented → Requires enhancement (advanced leave).

#### E. Documents & employee file

- **Implemented:** `StoredFile` (checksum, retention, legal hold, archive/purge jobs); employee file checklist + packs (`EmployeeFilePack*`); missing docs report; correspondence + templates; qualifications/credentials/training; ESS documents; team documents data path.
- **Routes:** `/documents` (thin), `/people/documents/*`, employee `/documents`, `/me/documents`.
- **Gaps vs vision:** True document versioning chain; category taxonomy beyond checklist item types; OCR verify-before-write; malware scan (spec only); DMS search.
- **Classification:** Partially implemented.

#### F. Job descriptions & positions

- **Implemented:** `Position`, `PositionJobDescription`, criteria, versioning-ish status enum, import Word parse (`job-description-word-parse`), attach to contract, ESS/HR print.
- **Structure UI:** `/people/structure` departments/positions/JDs.
- **Gaps:** Clean role vs position vs assignment product language in UI; AI draft (missing); headcount planning against positions.
- **Classification:** Partially implemented.

#### G. Org structure & workforce planning

- **Implemented:** Departments, positions, reporting lines (`update-position-reporting`), org chart data (`get-organization-chart.ts`).
- **Missing:** Scenarios, what-if headcount, budgeted FTE, succession, recruitment ATS (`docs/business-domain/RECRUITMENT.md` exists; **no** `app/**/recruit*` routes).
- **Classification:** Org structure partial; workforce planning **Missing**; recruitment **Missing**.

#### H. Employee & manager self-service

- **ESS (`/me`):** profile, JD, documents, contracts, gratuity, assets, leave, payslips — gated by self-service permissions + workforce category.
- **MSS:** Leave approve for assigned approvers; team documents; reporting-line vacation alerts. No dedicated manager home, team roster, or delegated profile edits beyond file-update requests.
- **File update requests:** model + actions exist (employee-driven corrections).
- **Classification:** ESS Partially→Fully for core; MSS Requires enhancement.

#### I. Workflow & automation

- **Embedded:** Leave approval steps; contract approval steps + workflow settings; pay-run approve/post; correspondence acknowledgement; lifecycle task checklists.
- **Jobs automation:** email queue, contract commence/expire, expiry/probation/appraisal/lifecycle/gratuity reminders, retention archive.
- **Missing:** Visual workflow builder; reusable workflow definitions (as in `WORKFLOW-AND-APPROVALS.md` aspirational); cross-domain automation rules UI.
- **Classification:** Domain workflows Partially implemented; generic engine **Missing** (Requires architectural improvement if pursued).

#### J. AI HR assistant

- **Status:** Not present. No LLM integration in app modules.
- **Classification:** Missing (defer to Phase 5; permissions-grounded only).

#### K. Reporting & analytics

- **Implemented catalog:** `src/modules/reports/lib/report-definitions.ts` — payroll remittance/year-end/readiness/NIS/prior-employment/payment exceptions/payslip delivery/approval log; people leave balances/register, contract expiry, missing documents; audit export.
- **Exports:** print pages + Excel builders.
- **Missing:** Ad-hoc report builder, scheduled subscriptions, trend analytics dashboards, cross-domain BI.
- **Classification:** Operational reports Partially→Fully for TT payroll/HR ops; builder **Missing**.

#### L. Employee lifecycle (recruit → archive)

- **Implemented:** Onboarding/offboarding cases + tasks + templates (`EmployeeLifecycle*`, `/people/lifecycle`); hire flow; archive flag; file freeze on offboarding; asset release hooks; access role sync on hire.
- **Missing:** Recruitment funnel before hire; configurable checklist UI polish vs vision; full archive legal-hold workflows beyond stored file fields.
- **Classification:** Partially implemented (post-hire strong; pre-hire missing).

#### M. Modern UX

- **In progress:** IA/chrome contract, hub empty/attention, overflow menus, create modals, Settings hub.
- **Present dep unused:** `cmdk` in `package.json` — **no** CommandPalette component wired.
- **User preference:** Prefer **Cmd+K command palette** over restoring a global search bar.
- **Gaps:** Saved views, bulk actions framework, systematic a11y audit, density modes.
- **Classification:** Requires enhancement (chrome mid-migration).

#### N. Notifications & action inbox

- **Implemented:** `Notification` + recipients; bell/provider; email delivery queue/attempts; many domain notify services; `/notifications`.
- **Partial:** Not a unified “action inbox” with approve/complete inline for all work types; severity model exists but product UX is notification-list oriented.
- **Classification:** Partially implemented.

#### O. Localization / TT policy config

- **Strengths:** Default `TTD`; `en-TT` date formatting on dashboard; PAYE/NIS/Health Surcharge/gratuity models; org holidays; org timezone/currency/date format in company profile; compliance-oriented payroll reports (TD4 prep language).
- **Gaps:** No multi-locale i18n framework; holiday packs not “TT public holiday pack” one-click (manual `OrganizationHoliday`); avoid assuming US/EU leave statutes — mostly config-driven already.
- **Classification:** TT-capable Partially→Fully for payroll/HR config; i18n Missing (N/A until multi-country).

#### P. Security, privacy, governance

- **Implemented:** Session auth (`proxy.ts`); password change gate; RBAC; audit events + admin UI; bank account encryption scripts/crypto tests; identity redaction helpers; retention/legal hold on files; demo-data danger zone; permission-gated reports.
- **Missing / weak:** MFA; SSO (SAML/OIDC); default-deny middleware for all routes historically noted deferred in `STATUS.md` (edge session gate exists; fine-grained still page/action guards); field-level ACL; record-level manager scope; session device management; malware scanning.
- **Classification:** Baseline Fully/Partial; enterprise controls Require enhancement / Missing.

#### Q. Integration & architecture

- **Jobs:** Solid scheduled job runner + lock tests.  
- **Imports:** Job description import; banking backfills; limited generic CSV people import.  
- **Payroll integrations:** ACH / First Citizens export adapters.  
- **Missing:** SSO, DocuSign/HelloSign, generic webhook/outbox (architecture doc mentions outbox — not clearly productized), public API for partners.
- **Classification:** Partial; Requires architectural improvement for event outbox/API.

#### R. Testing

- **~167 first-party `*.test.ts`** (Vitest) covering leave math, contracts, payroll, ACH, capabilities, lifecycle, etc.  
- Scripts: `npm test`, `smoke:hr`, typecheck.  
- **Gaps:** Few/no browser E2E suites in-repo despite Playwright dependency; limited integration tests against real DB; a11y tests absent.
- **Classification:** Requires enhancement (unit strong; E2E thin).

---

## 2. Feature comparison vs proposed functionality

| # | Proposed capability | Benchmark intent | Current Q-NXUS equivalent | Gap class |
| --- | --- | --- | --- | --- |
| 3 | Intelligent HR command centre | HiBob / Rippling home | Operational dashboard metrics + queues | Requires enhancement |
| 4 | Employee 360 + timeline + effective history | Workday / Bamboo profile | Tabbed employee + assignments/contracts history | Requires enhancement |
| 5 | Advanced contract lifecycle + e-sign + Kanban | Rippling / Personio | Full contract spine + approvals + file attach; auto-expire status job | Partially implemented |
| 6 | Intelligent leave engine | Bamboo / Personio | Types, rules, ledger, approvals, holidays, payroll link | Requires enhancement |
| 7 | Document management + OCR | SuccessFactors DMS | StoredFile + checklist packs + correspondence | Requires enhancement |
| 8 | JD & position management + AI drafts | Workday | Positions + JD versions + Word import | Partially implemented |
| 9 | Org + workforce planning scenarios | Workday planning | Depts/positions/org chart | Missing (planning) |
| 10 | ESS / MSS | All vendors | Strong ESS; thin MSS | Requires enhancement (MSS) |
| 11 | Visual workflow engine | Workday / ServiceNow-like | Embedded leave/contract/pay approvals | Missing (generic) / Requires arch improvement |
| 12 | AI HR assistant | HiBob / Rippling AI | None | Missing (Phase 5) |
| 13 | Reporting + builder | All | Fixed report catalog + exports | Partially implemented |
| 14 | Lifecycle recruit→archive | Bamboo / Workday | On/offboarding cases; no ATS | Partially implemented |
| 15 | Modern UX (Cmd+K, views, bulk, a11y) | HiBob | Chrome mid-migration; `cmdk` unused | Requires enhancement |
| 16 | Unified notifications + action inbox | Rippling inbox | Notifications + email queue | Requires enhancement |
| 17 | TT localization / policy config | Local HRIS | TTD, PAYE/NIS/HS, holidays | Partially→Fully (TT) |
| 18 | Security / privacy / governance | Enterprise HRIS | RBAC + audit + bank crypto | Requires enhancement |
| 19 | Integrations | Rippling | Jobs, ACH, SMTP | Requires enhancement |
| 20 | Testing strategy | Enterprise | Vitest-heavy | Requires enhancement |

---

## 3. Prioritized gap analysis

Classification legend: **Fully implemented** | **Partially implemented** | **Requires enhancement** | **Missing** | **Requires architectural improvement** | **Requires testing** | **Not currently applicable**

### P0 — Trust, integrity, foundations

| Gap | Class | Evidence | Priority rationale |
| --- | --- | --- | --- |
| Complete IA/chrome migration without regressing hubs | Requires enhancement | `docs/ia-chrome.md`, OverflowMenu/CreateModal rollout uneven | UX consistency; already in flight |
| Route/action auth audit (default-deny completeness) | Requires testing + enhancement | `proxy.ts` session gate; per-page `require*Access` | Security |
| Contract auto-expire policy clarity | Requires enhancement | `expire-ended-employment-contracts` | Align with “no auto-terminate” product rule |
| Leave concurrency + entitlement edge cases | Requires testing | Existing tests; accrual methods in schema | Payroll/leave money risk |
| Sensitive field masking consistency (NIS/BIR/ID) | Requires enhancement | `redact-identity`; bank crypto | Privacy |

### P1 — High business value extensions

| Gap | Class | Notes |
| --- | --- | --- |
| Command centre action inbox unification | Requires enhancement | Merge leave, contracts, lifecycle, correspondence, payroll exceptions |
| Employee 360 timeline + quick actions | Requires enhancement | Compose existing events; don’t rebuild profile |
| Contract pipeline board + templates | Requires enhancement | Reuse contract statuses; no new spine |
| Advanced leave (calendar, forecast, accrual jobs) | Requires enhancement | Extend leave module |
| ESS/MSS manager workspace | Requires enhancement | Reporting line already used for leave |
| Document versioning + completeness UX | Requires enhancement | Extend StoredFile / packs |
| Cmd+K command palette | Missing (dep present) | Prefer over global search bar |
| MFA + session hardening | Missing | Security Phase 1–2 |

### P2 — Platform leverage

| Gap | Class | Notes |
| --- | --- | --- |
| Generic workflow engine | Requires architectural improvement | Only if embedded approvals become unmaintainable |
| Report builder | Missing | After fixed-catalog coverage stable |
| Lifecycle recruit ATS | Missing | Large; after on/offboarding polish |
| Workforce planning scenarios | Missing | Phase 5 |
| SSO / e-sign / webhooks | Missing | Integrations Phase 4–5 |
| AI assistant | Missing | Phase 5 only; permission-grounded |

### Not currently applicable

- Multi-country payroll engines beyond TT (until expansion).  
- Full SuccessFactors-scale talent suite.  
- Restoring declined global search bar (unless Cmd+K fails usability review).

---

## 4. Recommended UX improvements

1. **Finish chrome/IA contract** per `docs/ia-chrome.md` — Settings SoT, identity rows, no stacked titles, OverflowMenu for secondary actions. Coordinate with mid-flight agent work.  
2. **Cmd+K command palette** (`cmdk` already installed): navigate hubs, “request leave”, “open employee”, “pending approvals”, settings destinations — permission-filtered. Do **not** reintroduce global search bar by default.  
3. **Dashboard → Action centre:** single “Needs you” stream (approve leave, sign/collect contract, complete lifecycle task, acknowledge correspondence) with deep links.  
4. **Employee 360:** keep tabs; add a **Timeline** panel (contracts, leave, correspondence, appraisals, lifecycle, payroll events) + sticky quick actions.  
5. **Contracts hub:** optional board view by status (Draft → Pending approval → Awaiting signatures → Active → Expiring) — same data, alternate presentation.  
6. **Leave:** team calendar + conflict hints on request form (read existing overlapping requests).  
7. **MSS home:** `/me` or `/people/team` manager slice — direct reports leave, probation, missing docs.  
8. **Bulk-safe patterns:** directory multi-select only where actions are already safe (remind missing file, export); avoid bulk terminate.  
9. **A11y pass:** focus traps on CreateModal/OverflowMenu, form labels, print routes.  
10. **Avoid decorative widgets** that aren’t backed by real queries/permissions.

---

## 5. Recommended DB / architectural improvements

1. **Preserve module boundaries** (`docs/ARCHITECTURE.md`) — extend `hr` / `payroll` / `notifications`; don’t invent parallel employee stores.  
2. **Event / outbox (selective):** for notifications and integrations, introduce durable outbox only when dual-write pain appears; jobs runner already centralizes side effects.  
3. **Document versioning:** either `StoredFileVersion` child table or immutable new `StoredFile` + `replacesFileId` — keep checklist items pointing at current.  
4. **Effective-dated employee attributes:** today many fields are mutable on `Employee`; for true history, prefer event log / `EmployeeFieldChange` before splitting every column.  
5. **Contract policy:** separate **employment termination** (`Employee.terminationDate` / offboarding case) from **contract status EXPIRED** after `endDate`; document and optionally require confirmation before expire job flips `isCurrent`.  
6. **Leave accrual runner:** if `LeaveAccrualMethod` beyond `ANNUAL_GRANT` is offered in UI, ensure a scheduled job posts ledger transactions (schema already supports methods).  
7. **Workflow:** delay generic workflow schema until ≥3 domains need shared engine; meanwhile extract shared “approval step” helpers.  
8. **Record scoping:** add optional `PermissionScope` (org / department / reports-to) before building MSS at scale.  
9. **Idempotency keys** on payment/ACH and leave decision already partially present via optimistic locks — extend pattern to lifecycle task completion.  
10. **No rebuild** of payroll statutory engine — it is a differentiator; HR modernization should **consume** payroll readiness, not fork it.

---

## 6. Security and privacy recommendations

| Area | Current | Recommendation |
| --- | --- | --- |
| Authentication | Session cookie + password | Add MFA (TOTP); consider passkeys later |
| Federation | None | SSO (OIDC) for enterprise tenants |
| Authorization | Capability RBAC | Keep; add record-scope for managers; avoid sprawl of one-off checks |
| Field security | Bank encrypt + redact helpers | Central sensitive-field policy (NIS, BIR, ID, salary) for UI + audit diffs |
| Audit | `AuditEvent` + admin UI | Ensure all P0 mutations emit events; retention policy |
| Files | checksum, retention, legal hold | Access checks on every download; virus scan before mark-verified |
| Sessions | Edge parse | Absolute/idle timeout config; revoke-all on role change |
| API | Minimal `app/api` | Keep server actions; if public API, separate auth + rate limit |
| Privacy | `/privacy` page | Data-subject export/delete runbooks (TT Data Protection Act alignment — legal review, don’t invent claims) |
| Secrets | `.env` | Never commit; rotate `AUTH_SECRET`; bank crypto keys ops runbooks already scripted |

---

## 7. Summary — implemented / pending / deferred / unsupported

### Implemented (production-shaped)

- Auth session gate, roles/permissions seed, capability checks  
- People directory, employee CRUD, structure (dept/position)  
- Employment contract lifecycle (draft→approve→sign marks→activate→renew/amend→expire status)  
- Leave types/rules/balances/requests/approvals/attachments/holidays  
- Employee file checklist/packs, correspondence, qualifications  
- Job descriptions on positions + contract attach  
- Onboarding/offboarding cases + template tasks  
- ESS `/me` surfaces  
- TT payroll engine, pay runs, payslips, ACH, statutory reports  
- Assets register  
- Notifications + email queue + scheduled jobs  
- Audit trail  
- Operational dashboard  
- Fixed reports catalog  
- Growing Vitest suite  

### Pending / in progress

- IA/chrome consistency across all hubs (mid-migration)  
- Unified action inbox / richer command centre  
- Cmd+K palette  
- Manager self-service workspace  
- Document versioning / OCR verify  
- Contract Kanban + e-sign vendor  
- Advanced leave calendar/forecast/accrual automation  
- MFA / SSO  
- E2E testing harness  

### Deferred (roadmap Phase 4–5)

- Generic visual workflow builder  
- Ad-hoc report builder + subscriptions  
- Recruitment ATS  
- Workforce planning scenarios  
- Predictive analytics  
- AI HR assistant  
- Broad third-party integration marketplace  

### Unsupported / out of scope for near term

- Multi-tenant SaaS isolation redesign (single-org oriented today)  
- Replacing working payroll with a generic global engine  
- Decorative AI features without permission grounding  
- Restoring global search bar as primary findability (palette first)

---

## 8. Major enhancement briefs (problem → touchpoints)

### 8.1 Command centre / action inbox
- **Problem:** Work is scattered across leave, contracts, lifecycle, notifications.  
- **UX:** Dashboard “Needs you” + deep links.  
- **Existing:** `get-operational-home.ts`, notification centre.  
- **Modify:** dashboard data aggregator; optional `ActionItem` DTO; `dashboard-page.tsx`.  
- **DB:** Usually none (compose queries).  
- **Security:** Filter by capabilities + assignee.  
- **Testing:** Unit aggregator; permission fixtures.  
- **Priority:** P1.

### 8.2 Employee 360 timeline
- **Problem:** Tabbed profile hides chronology.  
- **UX:** Timeline on profile + quick actions.  
- **Existing:** contracts, leave, correspondence, appraisals, lifecycle, audit.  
- **Modify:** `employee-profile.tsx`, new `get-employee-timeline.ts`.  
- **DB:** Optional materialized event table later.  
- **Security:** Same as employee view + payroll section gating.  
- **Priority:** P1.

### 8.3 Contract pipeline + e-sign
- **Problem:** List UX doesn’t show funnel; signatures are timestamp flags.  
- **UX:** Board by status; e-sign links.  
- **Existing:** contract statuses, approval steps, `manage-employment-contract-lifecycle.ts`.  
- **DB:** Optional `ContractTemplate`; e-sign provider refs on `StoredFile`.  
- **Security:** `contracts.manage`; no auto-activate without rules.  
- **Priority:** P1–P2.

### 8.4 Advanced leave
- **Problem:** Ops need calendar/forecast; accrual methods may outpace jobs.  
- **Existing:** leave module + `OrganizationHoliday` + balance ledger.  
- **Modify:** leave services, new calendar page under `/people/leave`, jobs for accrual.  
- **Security:** `leave.*` + reporting-line scope for MSS.  
- **Priority:** P1.

### 8.5 Documents
- **Problem:** Completeness yes; DMS depth no.  
- **Existing:** `StoredFile`, packs, missing report.  
- **DB:** versions + categories.  
- **Security:** download ACL; verify-before-write for OCR.  
- **Priority:** P1.

### 8.6 Cmd+K palette
- **Problem:** Power-user navigation without search bar.  
- **Existing:** `cmdk` dep; `navigation.config.ts`; settings nav.  
- **Modify:** layout shell; permission-filtered commands.  
- **Priority:** P1 (UX).

### 8.7 MFA / governance
- **Problem:** Password-only risk.  
- **Existing:** auth module, audit.  
- **DB:** `UserMfa` / WebAuthn tables.  
- **Priority:** P0–P1 security.

### 8.8 Workflow engine
- **Problem:** Duplicated approval patterns.  
- **Existing:** leave/contract steps.  
- **Arch:** extract only when needed — **Requires architectural improvement**.  
- **Priority:** P2.

### 8.9 AI assistant
- **Problem:** Policy Q&A / draft JD help.  
- **Constraint:** Never approve leave/pay/terminate; cite permissions.  
- **Priority:** P3 / Phase 5.

### 8.10 Workforce planning
- **Problem:** No scenario modelling.  
- **Existing:** positions/FTE fields.  
- **Priority:** Phase 5.

---

## 9. Testing strategy (assessment view)

See roadmap § Testing for phased detail. Baseline:

- Keep Vitest pure-logic tests as gate (`npm test`).  
- Add DB integration tests for leave reserve/approve and contract activate.  
- Playwright smoke for login → dashboard → employee → leave request (dev :3100).  
- Permission matrix tests for new MSS/action inbox.  
- No “UI-only” features without data-layer tests.

---

## 10. Measurable acceptance criteria (assessment-level)

A modernization epic is “done” only when:

1. Cited routes remain permission-gated with automated tests for deny paths.  
2. Features reuse existing models/permissions rather than shadow tables.  
3. TT defaults (TTD, org holidays, statutory payroll) unchanged unless explicitly scoped.  
4. Chrome matches `ia-chrome.md` for touched hubs.  
5. No consequential AI decisions.  
6. Contract expire behaviour matches written product policy.  
7. Dashboard/action items show only actionable, authorized work.  
8. ESS regressions covered by smoke.  
9. Audit events for create/approve/activate/terminate paths.  
10. Complexity and dependency notes updated in roadmap when scope shifts.

---

*End of assessment. Implementation sequencing, estimates, and dependencies: [`hr-modernization-roadmap.md`](./hr-modernization-roadmap.md).*
