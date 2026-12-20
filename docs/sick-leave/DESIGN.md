# Extended sick leave and the leave rules engine: design for approval (version 1)

*2026-12-20 · draft for the owner · nothing built yet*

**Based on:**
- the v0.218.0 code (main, 772874f3);
- your two briefs: "Extended Sick Leave Management" and "Leave Policy Engine";
- the existing Pay engine design (`docs/pay-engine/DESIGN.md`) and its fixed-rules list.

> **Ground rule, from your brief:** EdgeConnect supplies the mechanisms; the organisation defines the rules. Nothing below writes a number of days, a percentage, an approver or an NIS rate into the code. Items marked **[confirm]** are legal or policy points the organisation (or its accountant, the Chief Personnel Officer's guidance, or NIBTT) must check before they reach production.

---

## 0. The short version

- **Most of the machinery already exists.** Leave already has pay in steps, an NIS benefit offset, return-to-duty sign-off, date changes, governed approvals with conditions, a notification outbox, Home alerts, the shared calendar and Excel reports. Extended sick leave becomes **a layer over these**, not a new module beside them.
- **Four new things are really needed:**
  1. a **sick leave policy** (versioned, with scopes, precedence and stages);
  2. a **sick leave case** that groups every request, certificate, decision and pay period of one illness;
  3. **classified periods**: date ranges inside a case saying how they are paid, each one *proposed* by the policy and *final* only once someone with authority decides;
  4. a **leave rules evaluator**: one server function that works out the split, the documents needed and the route, used by the form, the submit action, imports and date changes alike.
- **One request, not two.** The employee asks for "sick leave". The evaluator tags each day *ordinary* (charged to the sick balance) or *extended* (beyond it), on the request's existing day rows.
- **Built in 9 steps**, each its own release (section 11). Step 0 is a fix to something that is wrong today (section 2.1).

---

## 1. What exists today, and what we reuse

| Need in your brief | What the app already has | Reuse as is / extend / new |
|---|---|---|
| Sick leave balance | `LeaveType` category SICK, `EmployeeLeaveBalance` per contract year, `LeaveBalanceTransaction` ledger | Reuse |
| Counting days | `buildChargeableLeaveDays` (`hr/lib/leave-day-math.ts`): weekends 0, public holidays 0, "weekend between" rule per type | Extend: calendar-day counting option; working week is still fixed Mon–Fri |
| Public holidays | `OrganizationHoliday` + T&T presets | Reuse |
| Splitting one request over two balances | Personal leave taken from vacation (`vacationSliceQuantity`, `planPersonalLeaveFromVacation`) | Pattern only. The new split is per day, not one number |
| Pay in steps | `LeaveType.paySteps` (up to 3 steps, by % of pay, counted per leave or per leave year) → "at reduced pay" payslip line | Extend: stages come from the policy and the case's decided periods |
| Proration method | Pay rules `unpaidLeave`: calendar days, working days or hours; unpaid leave before or after tax | Reuse (already a dated setting) |
| NIS sickness benefit | `NisBenefitOffset`, one row per leave request, taken off pay once and marked by the run that took it | Extend: a claim record (NI15/NI15A, status, estimated vs confirmed) that feeds this offset |
| Posted pay is never edited | Post is atomic; correction runs; `BackPayDecision` (taxed when paid) | Extend: back pay and recovery for leave reclassified after posting (today leave lines are left out of back pay on purpose) |
| Approvals | Governance engine: stages, conditions on fields, delegation, acting, alternates, escalation, return for correction, acknowledgement, signatures with "authority reference" | Reuse. New request types and condition fields only |
| Return to duty | `DutySignOff`: expected date, early return, recall, shorten leave | Reuse |
| Extend / shorten approved leave | `LeaveChangeRequest` (DATES, RETURN, CANCEL) through governance | Reuse |
| Documents | `LeaveAttachment` (a stored key only); `StoredFile` (versions, checksum, retention, legal hold); medical correspondence is HR-only and its downloads are logged | Extend: case documents go on `StoredFile` |
| Notifications | `createSystemNotification` (fixed id = no duplicates), governance outbox, 15-minute scheduled jobs | Reuse |
| Home "Needs you" | Action list + rotation kinds + per-person switches | Extend: new kinds |
| Calendar | One shared calendar; modules add event kinds behind a permission | Extend: review dates, certificate expiry (HR only) |
| Reports | `REPORT_DEFINITIONS`, shared corporate Excel style, print pages | Extend. **There is no PDF export for reports today**, only print pages (see question Q9) |
| Reference numbers | Numbering service (`allocateSystemReference`) | Reuse: new sequence for case numbers |
| Employment categories | `EmploymentType` (permanent, contract, temporary, part-time, intern, consultant), departments, job classifications | Reuse. **There is no "collective agreement" in the app** (Q3) |
| Cases | `EmployeeCase` is discipline and grievance only, with fixed stages | Not reused: wrong shape, and it is gated to `cases.manage` |

### 1.1 Things the brief asks for that are deliberately **not** new
- No second approval engine and no fixed hierarchy: every route is a Governance workflow the organisation edits in Workflow Studio.
- No second calendar, no second notification system, no second document store.
- No copy of the sick balance on the case: the case **reads** the ledger.
- No separate "extended sick leave application" form for the employee.

---

## 2. What is wrong or missing today

### 2.1 A real fault (fix first, step 0)
Sick leave by default ends **Recorded** (`RECEIVED`), not **Approved**: its default route is "acknowledge", not "approve". But the payroll queries look only at `APPROVED` leave:
- pay in steps (`payroll/data/get-stepped-leave.ts`);
- the NIS benefit offset on the payslip and when saving it (`get-employee-payslip-preview.ts`, `services/nis-benefit.ts`);
- paid hours (`get-period-hours.ts`).

So **if an organisation sets pay steps or the NIS offset on sick leave today, payroll silently ignores recorded sick leave.** It needs one shared "leave that counts for pay" status list used by all four places. This is small and independent, so it can ship on its own.

### 2.2 Gaps
- The document rule is one threshold on one request ("more than N days"). Two back-to-back requests of 2 days each never trigger a "more than 3 days" rule.
- A request may not cross a leave year. A long illness will often do so.
- Pay steps count per request or per leave year. There is no idea of one continuing illness across several requests.
- Pay steps are a percentage only; there is no "NIS-supported", "employer top-up" or organisation-defined pay class, and no "proposed until decided".
- Leave attachment downloads are not logged (medical correspondence downloads are).
- Nothing stores *why* a request needed a document or was routed the way it was.

---

## 3. The main ideas

### 3.1 Sick leave policy
A policy says, for the people it covers, how sick leave beyond the ordinary entitlement is handled.

- **Policy** (name, description, active or not) has **versions**. A version is edited as a draft, checked, then **activated** from a date. An active version is never edited: changing it means a new version. This is the same pattern as Approval policy and Pay rules.
- **Who it covers (scopes):** any mix of employment type, department, job classification, location, and (if we add it, Q3) collective agreement. An empty scope means "everyone not covered by a more specific policy".
- **Precedence:** each policy has a rank. When several cover the same person, the highest rank wins. **Activation is refused** if two active policies with the *same* rank cover anyone in common, and the screen names the overlap. A "who does this cover?" preview lists the people.
- **The ordinary entitlement stays where it is**: on the sick leave type and the contract leave year (`sickDays`). The policy does not hold a second copy (one source for each fact). It may set *eligibility* conditions on top (minimum service, contract type).
- **Model:**
  - **Structured**: ordered stages, as many as needed. Each stage has a length (days, weeks or months; working or calendar days), a pay class, whether a decision is needed to enter it, the documents needed, and a review interval.
  - **Discretionary**: no stages; an authorised officer sets the length and pay class for each period, within optional limits (maximum length, allowed pay classes).
  - **Hybrid**: stages give the default; the officer may change it where the version allows.
- **Counting:** continuous (one illness) or cumulative (all extended sick leave within a rolling window, e.g. "in any 3 years" **[confirm per organisation]**). Gaps that still count as continuous are a setting (e.g. "up to N working days back at work", and whether weekends and holidays in between break the chain).
- **Policy changes during a case:** the case keeps the version it started on unless an authorised officer moves it, with a reason. Shown on the case.

### 3.2 Pay classes
Organisation-defined list, each with:
- a name and colour;
- **pay %** of normal pay (100, 50, 0, or any number);
- whether it is **NIS-supported** (expects an NIS claim);
- whether the employer **tops up** NIS to a target % of pay (and the target);
- whether it counts as service for gratuity/seniority **[confirm]**.

Full pay, half pay, no pay, "NIS + top-up to 100%" are then just rows. Shipped as editable starting rows, never fixed.

### 3.3 Sick leave case
One case per continuing illness of one person. It opens automatically when a sick request first goes past the ordinary balance (or by hand from HR), and later sick requests that continue the same illness join it automatically (by the continuity rule) or by HR's choice.

The case holds (all by reference, nothing copied):
- reference number (e.g. `SLC-2027-0001`), person, policy version;
- the linked leave requests (and so the ordinary days used, read from the days and the ledger);
- **classified periods** (3.4);
- documents and certificates (section 6);
- decisions (the governance signatures, read from the engine);
- review dates;
- NIS claims;
- pay effects per pay run (read from payslips);
- expected return date (from the duty sign-off);
- status: Open → Under review → Closed (with reason), and Reopen.

### 3.4 Classified periods
A period is a date range inside a case with a pay class. Its states:
- **Proposed**: the policy's default, or HR's recommendation. Not final.
- **Decided**: signed through the governance engine (or recorded from an outside authority such as the Chief Personnel Officer, with the letter attached).
- **Replaced**: a later decision changed it. Kept as history, never deleted.

Rules enforced in the database, not just the screen:
- Decided periods in one case **cannot overlap** (a date-range exclusion constraint).
- Every extended day of every linked request is covered by exactly one live period (checked at decision and before a pay run is approved).
- **Reaching a time limit never decides anything.** When stage 1 runs out, the next stage is *proposed* and an alert goes out; pay for days not yet decided follows the organisation's "until decided" setting (Q1).

### 3.5 The leave rules evaluator (your second brief)
One pure function, `evaluateLeaveApplication`, takes the person, the dates, the leave type, their history (approved *and* pending), the policy and the rules, and returns:
- days asked for (working and calendar);
- available entitlement;
- the **split**: which days are ordinary, which are extended, and the proposed stage and pay class for the extended ones;
- **documents required**, and *why* (which rule fired);
- the route it will take (from Governance, as the existing "steps preview" does);
- anything still outstanding (missing certificate, waiting period, notice).

It is used, unchanged, by:
- the request form, live as dates or type change;
- the submit action (server: the only one that counts);
- date changes, extensions and early returns;
- historical entry and any bulk import.

The result, plus the rule and policy versions used, is **saved on the request** at submit (like today's frozen route snapshot), so we can always say why a request was treated as it was.

---

## 4. Leave rules: documents, continuity, missing documents, exceptions

### 4.1 Document rules per leave type
On each leave type in Settings → Leave → Leave types, a **Documents** section replaces the single "after N days" box with a list of rules joined by **all of / any of** (one level of grouping, which covers the examples without becoming a programming language):
- always;
- never;
- continuous absence longer than N days (working or calendar);
- total of this leave longer than N days within a period (contract year, leave year, last N months);
- more than N separate absences within a period;
- ordinary entitlement used up;
- extended leave;
- each extension of an extended period;
- each new period after a gap (re-certification);
- reaching a policy stage marked "certificate needed".

Each rule names the **document kind** it asks for (section 6.1). Existing settings carry over exactly: "requires document" + "after N" becomes one rule "continuous absence longer than N days"; nothing changes for anyone until an administrator edits it.

### 4.2 Continuous absence
"Continuous" joins this request with earlier approved, recorded **and pending** requests of the same category when the gap between them is no more than a setting:
- the gap counted in working days or calendar days;
- weekends and public holidays in the gap either ignored (do not break the chain) or counted.

So two back-to-back 2-day requests count as 4 days for the document rule and for the case. This closes the "split it into small requests" route.

### 4.3 When a required document is missing
A setting per leave type (Q5):
- **Draft only**: cannot submit without it.
- **Submit, pending document**: submitted, but cannot reach a final decision until it arrives.
- **Recorded provisionally**: the absence is recorded for attendance and pay (subject to the "until decided" pay setting) and flagged.
- **Preliminary approval allowed**: an approver may give a preliminary decision; the final one waits.

Plus: days allowed to bring it, reminders (every N days), and who is told when it is overdue. The **server** blocks the final decision while a required document is missing, unless an exception was granted (4.4).

### 4.4 Authorised exceptions
- Waiving a document, changing the proposed split, or a pay class outside the policy is a **governed request** (request type `leave.sick.exception`), allowed only where the policy version allows it.
- It needs a reason and may carry documents. The signature is recorded with the officer's name, as every two-person step is today.
- Never automatic, and never based on age, diagnosis, disability or medical history: the evaluator never reads diagnosis (we do not store one as a field at all, see 6.2).

---

## 5. Approvals: through the existing Governance engine

New request types (children of `leave.sick`, so an organisation that sets nothing gets today's sick route):

| Request type | When it starts |
|---|---|
| `leave.sick.extended` | first time a case goes beyond ordinary leave |
| `leave.sick.extension` | a further period in an open case |
| `leave.sick.classify` | deciding (or changing) a pay class; conditions can route full pay, part pay and no pay differently |
| `leave.sick.exception` | anything outside the policy (4.4) |
| `leave.sick.retro` | a change to a period already paid in a posted run |
| `leave.sick.return` | return-to-duty decision where the policy needs a fitness certificate |

- New **condition fields** offered in Workflow Studio: pay %, pay class, stage number, extended days so far, retrospective (yes/no), exception (yes/no), certificate present (yes/no), outside authority (yes/no).
- Delegation, acting appointments, alternates, escalation, return for correction, "request clarification" (return) and the HR acknowledgement stage are already in the engine.
- **Outside authority** (e.g. the Chief Personnel Officer): a "Record outside decision" step on the case. HR enters who decided, the date, their reference and the letter; it is signed by the HR officer recording it with the authority reference, the engine's existing field for this.
- The employee is told **once**, when the final decision and any required HR acknowledgement are done (the engine's "notify employee" setting on the last stage).
- Starter workflows are shipped as editable templates, never as a locked chain.

---

## 6. Medical documents and confidentiality

### 6.1 Document kinds
Organisation-defined list, starting with: first medical certificate, continuing certificate, Medical Board report, fitness to work, return to duty, NI15, NI15A, other. A certificate may carry the dates it covers, so the app can warn before it runs out.

### 6.2 Storage and access
- Case documents are stored as `StoredFile` (versions, checksum, retention date, legal hold), linked to the case and optionally to one request or period. Existing leave attachments stay where they are and show on the case.
- New permission **`leave.medical.view`**: never automatic for administrators, the same as `cases.manage`. Only it opens certificates and HR notes.
- Supervisors and approvers without it see: dates, "sick leave", status, expected return, and "certificate received: yes/no". Not the file, not notes. (Today's calendar already hides sick reasons; this keeps that.)
- A governed stage may be given "can see documents" for a named role (the engine already has this), so a Medical Board reviewer or a Permanent Secretary can be allowed in on purpose.
- **Every view and download is logged** (who, when, which file), and shown on the case to `leave.medical.view` holders. Step 0 also adds this logging to today's leave attachments.
- Retention: years per document kind (default from the existing T&T retention guidance, 3 years for leave attachments **[confirm]**), run by the existing retention job; legal hold respected.
- No diagnosis field. If HR writes a note, it is free text under `leave.medical.view`, and never used by any rule.

---

## 7. Payroll

- **Days and pay are separate.** The leave side decides which days are ordinary or extended and their pay class. The payroll side turns those days into money with the organisation's existing proration setting (calendar days, working days or hours) from Pay rules.
- **Where the money comes from:** the existing "at reduced pay" deduction is extended so that, for a sick type under a policy, it reads the case's live periods instead of the leave type's `paySteps`. Several pay classes in one month become one line each ("Sick leave at 50%: 6 days"). Leave types without a policy keep `paySteps` exactly as today.
- **Tax:** follows the existing "unpaid leave before tax" rule (your 2026-12-17 decision: default before PAYE, NIS and Health Surcharge). **[confirm]** whether employer top-up over NIS is taxable earnings (we assume yes) and whether NIS sickness benefit itself is ever on the payslip (we assume no: it is paid by NIBTT, and the offset only reduces employer pay where the organisation chose that).
- **NIS top-up:** if a pay class says "top up NIS to 100%", pay for those days is 100% minus the **confirmed** benefit. Until the benefit is confirmed, the organisation chooses (Q6): pay full and recover later, or pay the estimated top-up.
- **Not yet decided days:** follow the "until decided" setting (Q1).
- **After posting:** a posted run is never touched. A later decision that changes pay for posted days creates, through `leave.sick.retro`:
  - **underpaid** → back pay on the next regular payslip, taxed when paid (your 2026-12-16 rule), or a correction run where the organisation chose that;
  - **overpaid** → a recovery deduction on later payslips, kept within the existing deduction limit (Pay rules), split over months if needed.
  Each adjustment has a fixed key (case, period, pay run) so it can be made only once.
- **Finance preview:** before a classification or retro change is signed, Finance sees the effect per pay run: what was paid, what it should be, the difference, and the tax effect, from the same payslip calculation (no second calculator).
- **Daily and hourly paid** people: today they get no leave deductions (paid by time). Extended sick leave for them is **[confirm]**: we propose a paid-time line for each paid sick day at their daily rate × pay %.

---

## 8. NIS sickness benefit

- Optional per organisation (and per pay class).
- A **claim** belongs to a case and can cover one or more periods:
  - NI15 / NI15A tracking (document kinds), claim reference, submitted date, status (Not started, Submitted, Queried, Approved, Refused, Paid), NIBTT decision date and letter;
  - **estimated** amount (worked out from NIS earnings class and the dated rate setting) shown in grey with "estimate";
  - **confirmed** amount, only typed in by HR from NIBTT's decision; only this one ever reduces pay. It feeds the existing `NisBenefitOffset`, which payroll already takes off once.
- Waiting days, the claim deadline, the benefit % and the minimum contribution conditions are **dated statutory settings** next to the existing NIS rates **[confirm all values with NIBTT]**.
- Reminders: claim not started N days after the first sick day; deadline approaching; claim with no decision after N weeks; confirmed amount not yet reconciled with pay.

---

## 9. Alerts, screens and reports

### 9.1 Alerts (existing engines, fixed ids so nothing is sent twice)
| Alert | To | Home "Needs you" kind |
|---|---|---|
| Ordinary sick days almost used / used up | employee, HR | yes (rotating) |
| Request has extended days to classify | HR | yes |
| Certificate runs out in N days / has run out | HR, employee | yes |
| Document missing past its deadline | employee, HR | yes |
| Decision waiting | the officer (engine's own task) | existing |
| Medical review due | HR | yes |
| Next stage reached (proposal made) | HR | yes |
| Pay class changed | employee, Finance | — |
| Pay adjustment waiting | Finance | yes |
| NIS claim deadline | HR | yes |
| Expected return in N days | supervisor, HR | existing duty sign-off |
| Case looks ready to close | HR | yes |

Timing, recipients, thresholds and repeat intervals are one setting per alert, under Settings → Leave → Sick leave alerts. The carousel itself is not changed; these are new kinds, switched on per person in Customise Home as today.

### 9.2 Screens
- **Settings → Leave → Sick leave policies:** list (status, scope, rank, version) with Create, Duplicate, Import, Export. The **policy builder** has four tabs: Who it covers, Stages (a vertical stack of stage cards, drag to reorder, each with length, pay class colour bar, "decision needed", documents, review), Rules (counting, gaps, limits, discretion allowed), Check (overlaps, people covered, a worked example, "I have reviewed this" per section before Activate).
- **Settings → Leave → Pay classes** and **Document kinds:** simple lists.
- **People → Leave → Sick leave cases (register):** tabs Open / Waiting decision / Overdue review / Closed; filters for department, employment type, policy, date range, status; columns: reference, person, since, extended days so far, current pay class (colour chip), next action, due.
- **Case page:** header (person, reference, policy, status, expected return); a **timeline band** across the top showing ordinary days, each period in its pay-class colour, certificates as brackets under it, and today; below it, one "Next" card with the single next action; then tabs: Periods, Documents, Decisions, Pay, NIS, History.
- **Employee: Request leave** (existing form): pick Sick leave and dates; the panel under it says "3 days from your sick leave, 7 days extended sick leave — HR will confirm how these are paid", lists the certificate needed with an upload box, and shows the route. My Leave shows the case status in plain words, without pay detail until it is decided.
- **HR review:** the case page with the decision panel on the right (the engine's existing governed section), with the policy's proposal pre-filled and the Finance preview.
- **Finance review:** Payroll → Sick leave pay: one row per person per pay run with decided pay classes, adjustments waiting and NIS to reconcile.
- Existing look: Windows 11-style cards, your theme colours, the existing chips and loading states. No new decorative elements.

### 9.3 Reports (each with Download Excel in the shared style)
Active cases; people on extended leave by department today; days ordinary vs extended by month; days by pay class; waiting decisions; overdue reviews; pay effects by pay run; NIS claims and reconciliation; staffing availability by department. Filters: employment type, department, date range, policy, status. **No medical content** in any report; only `leave.medical.view` sees document counts. PDF: see Q9.

### 9.4 Policy templates
Five starting templates (Civil Service, government contract, statutory authority / state enterprise, private sector, collective agreement). They are **imported as drafts** with every number empty or marked "fill in from your policy", so a template can never be mistaken for a verified rule, and they cannot be activated until each section is reviewed. Policies export and import as a JSON file (pay classes and document kinds matched by name).

> I will not put specific Civil Service or other statutory day counts or percentages into the templates as facts. If you give me the regulation or policy text you want each template based on, I will fill them in from that and cite the source in the template's description (Q8).

---

## 10. Database changes (all additive)

New tables (schema `hr` unless noted):
- `sick_policies`, `sick_policy_versions` (draft / scheduled / active / superseded; effective dates; settings), `sick_policy_scopes` (one row per scope item), `sick_policy_stages` (version, order, length, unit, day basis, pay class, decision needed, review interval).
- `sick_pay_classes`, `leave_document_kinds`, `leave_document_rules` (leave type, group, rule kind, numbers, period, document kind).
- `sick_cases`, `sick_case_requests` (case ↔ leave request; one case per request), `sick_case_periods` (dates, pay class, stage, state, the decision that made it, replaced-by), `sick_case_reviews`, `sick_case_documents` (→ `StoredFile`, kind, covers from/to), `sick_case_events` (open, join, close, reopen, policy moved; with who and why), `document_access_log`.
- `payroll.nis_sickness_claims` (→ case; status; estimated and confirmed amounts; references); `payroll.sick_pay_adjustments` (case, period, pay run, amount, kind, applied run; unique key).

Changed tables (new nullable columns only):
- `leave_request_days.portion` (ORDINARY / EXTENDED, null = as today);
- `leave_requests.evaluation` (the saved evaluator result and versions);
- `nis_benefit_offsets.claimId` (null for existing rows).

Constraints: no overlapping live periods per case (exclusion constraint on a date range, needs the `btree_gist` extension, which this database does not use yet **[check on staging]**); unique adjustment key; one active version per policy; case numbers from the numbering service.

Nothing existing is changed or deleted. Existing sick leave keeps working exactly as now until an administrator activates a policy. Every new per-organisation default row is also added to `core.add_organization_defaults` (the lesson from v0.119.0).

---

## 11. Build steps (each a separate release, staged and tested)

| Step | What | Depends on |
|---|---|---|
| **0** | Fix: recorded sick leave counts for pay steps, NIS offset and paid hours; log leave attachment downloads | — |
| **1** | Leave rules evaluator + document rules + continuous absence + missing-document modes + saved evaluation (your second brief, for **all** leave types) | 0 |
| **2** | Pay classes, document kinds, sick policies with versions, scopes, rank, stages, builder, overlap check | 1 |
| **3** | One request split into ordinary + extended days; sick leave case opens and joins automatically; requests may cross a leave year for sick leave | 2 |
| **4** | Classified periods + governance request types and condition fields + outside-authority decision + exceptions + documents and `leave.medical.view` | 3 |
| **5** | Payroll: periods drive pay, several classes in one month, "until decided" rule, Finance preview, retro back pay and recovery | 4 |
| **6** | NIS sickness claims, statutory settings, link to offset | 5 |
| **7** | Alerts, Home kinds, calendar kinds, reviews, closing and reopening | 4 |
| **8** | Register, Finance view, reports and exports, templates, import/export | 6, 7 |

Tests at each step: pure tests for the evaluator and pay maths (exhausted and part-used balances, working vs calendar days, weekends and holidays, each employment type, structured and discretionary, policy change mid-case, several pay classes in one month, continuous and broken illness, several certificates, crossing years, early return, close and reopen); database tests for overlaps, duplicate and concurrent submits, idempotent adjustments, and access refused without permission; and the existing staging e2e suite (vacation, personal, ordinary sick, payroll, approvals) to show nothing else moved.

---

## 12. Risks and how we handle them

| Risk | Remedy |
|---|---|
| Changing how sick days reach payroll changes someone's pay unexpectedly | Step 0 is shipped alone with a list of affected people found on staging first; policies are off until activated |
| A wrong policy is activated | Draft → Check → Activate with review ticks and a worked example; versions, never edits |
| Two policies cover one person | Rank + activation refused on same-rank overlap |
| Splitting days across leave years breaks the "cannot cross a leave year" rule others depend on | Only sick leave under a policy may cross; each year's ordinary days come from that year's balance |
| Medical data seen by the wrong person | New permission not given to admins automatically, every access logged, no diagnosis field, reports carry no medical content |
| Paying on an estimate of NIS | Only confirmed amounts reduce pay; estimates are labelled |
| Retro changes double-pay or double-recover | Unique adjustment key; posted runs never edited |
| The feature becomes heavy for a small private company | Defaults: one policy, three pay classes, one route; advanced options folded away |
| Exclusion constraint needs a database extension | Check on staging; fall back to a locked check in the transaction if not available |

---

## 13. Questions for you before building

**Q1. Days not decided yet: how are they paid until someone decides?**
- (a) Full pay, adjusted later (recommended: nobody is underpaid by a slow decision; the system recovers within the deduction limit).
- (b) The policy's proposed class, adjusted later.
- (c) Held: no pay until decided.
- (d) A setting per policy, starting with (a).

**Q2. Scope of the first release.** Recommended: steps 0 and 1 first (they help every leave type and close the document loophole), then 2–8 one by one. Should I release each step to production as it is done, the way the other programmes run, or stop before each production install?

**Q3. Collective agreements.** The app has no collective agreement record. (a) Add a simple "Collective agreement" list and let contracts name one (recommended), (b) use job classification or department as the stand-in, (c) leave it out.

**Q4. Continuous absence gap default:** recommended "up to 2 working days back at work still counts as the same illness; weekends and holidays in between do not break it". Your choice of default?

**Q5. Missing document default:** recommended "Submit, pending document; final decision blocked; 5 working days to bring it; reminder every 2 days". Your choice?

**Q6. NIS top-up before the benefit is confirmed:** (a) pay full and recover the confirmed benefit later (recommended), (b) pay the estimated top-up.

**Q7. Daily and hourly paid staff:** include extended sick pay for them now (daily rate × pay %), or later?

**Q8. Templates:** can you send the policy or regulation text for each of the five templates (e.g. the Civil Service Regulations sections, your own staff handbook)? Without it, templates ship with empty numbers.

**Q9. PDF exports:** reports today export Excel and print from the browser. (a) Keep print-to-PDF for reports (recommended for now), (b) build server PDFs for reports (as payslips do), a larger piece of work.

**Q10. Who signs off on payroll classifications:** should Finance always see and acknowledge a pay class decision before it reaches a pay run (recommended: add a Finance acknowledgement stage to the starter workflow, removable), or only see the summary?

---

## 14. Decisions (owner, 2026-12-20: "held no pay until decided, use the recommended for the rest")

| | Decision |
|---|---|
| Q1 | **Held: no pay until decided.** Extended days whose pay class is not decided are paid nothing. Once decided, what is owed goes on the next regular payslip as back pay, taxed when paid. Because a slow decision now leaves someone unpaid, step 7's "decision waiting" alert names the pay that is held, and escalates by the workflow's own timings. |
| Q2 | Steps in order, 0 and 1 first, each its own release. Each is published; the owner presses Install (as with v0.220.0). |
| Q3 | Add a simple **Collective agreement** list; contracts may name one (step 2). |
| Q4 | Default: up to **2 working days** back at work still counts as the same absence; weekends and holidays in between do not break it. A setting. |
| Q5 | Default for new leave types: **Submit, pending document**; the final decision is blocked until it arrives; **5 working days** to bring it; reminder **every 2 days**. Existing leave types keep today's behaviour (document needed before submitting) until an administrator changes them. |
| Q6 | NIS top-up before the benefit is confirmed: pay full, recover the confirmed benefit later. |
| Q7 | Daily and hourly paid staff: **later** (after step 5), so the salaried case is right first. |
| Q8 | Templates ship with empty numbers until the owner sends the policy text. |
| Q9 | Reports: print-to-PDF from the browser for now. |
| Q10 | The starter workflow has a **Finance acknowledgement** stage before a pay class reaches a pay run; an administrator can remove it. |

**Change to the build steps:** document kinds move from step 2 to step 1, because step 1's document rules name the kind they ask for.

## 15. Step 3 as built (v0.226.0)

- The part past the balance is two columns on the request (`extendedQuantity`, `extendedFrom`) plus `leave_request_days.portion`; every balance movement uses one helper (`balanceQuantity`) so only ordinary days move a balance.
- A request names its case directly (`leave_requests.sickCaseId`; one case per request) instead of a separate `sick_case_requests` table. `sick_case_events` records opened and joined.
- Pay is held (Q1) from step 3: payroll reads the extended part of paid sick leave as unpaid leave, and stepped pay stops at the first extended day. Step 5 pays decided days as back pay.
- Deferred: one request crossing a leave year (the new year's request joins the case instead), and daily/hourly staff (refused with a message, Q7).

## 16. Step 4 as built (v0.227.0)

- **Decided periods** (`sick_case_periods`): dated stretches of a case's extended days with a pay class and, when it came from the policy, its stage. Never deleted. A later decision replaces the periods it touches. Where an old period reaches outside the new one, that part stays decided with its old class.
- **Decisions** (`sick_case_decisions`): HR proposes periods on the case page. The server works out the kind:
  - **Within the policy:** every day keeps the class the policy proposed. Days past the last stage, or under a policy where an officer decides, may take any class. These go to request type `leave.sick.classify`.
  - **Exception:** anything else. It needs a reason and goes to `leave.sick.exception`.
  - **Outside authority:** recorded by HR with who decided, their reference and the date, and applied at once.
- **Workflows:**
  - Only a workflow chosen for that request type itself is used; the `leave.sick` route is not inherited, so sick requests keep their own route.
  - With none chosen, a decision within the policy is applied at once in the HR officer's name, and an exception is refused.
  - Approvers see dates and pay classes, never documents or the reason.
  - One waiting decision per case; it can be withdrawn.
  - When a decision applies, the engine re-checks that the periods still fall on extended days.
- **Condition fields:** `payPercent` (the lowest decided) and `isException`, plus the existing `days` and `leaveCategory`.
- **`leave.medical.view`:**
  - Granted to the HR Officer catalogue role only (one person in production). Never automatic for administrators.
  - Only holders propose decisions, see reasons, and add, open or delete case documents.
  - Every view and download is logged. Leave managers see the case without documents or reasons.
- **Case documents** (`sick_case_documents`): a file with a kind and the dates it covers. Request attachments stay on their requests.
- **Deferred:**
  - Payroll still holds every extended day; step 5 pays decided periods.
  - Periods decided on days of a request later withdrawn stay recorded; step 5 uses only periods that fall on live extended days.
  - The request types `leave.sick.extended`, `leave.sick.extension`, `leave.sick.retro` and `leave.sick.return` come with steps 5 and 7.
  - Starter workflow templates come later.

## 17. Step 5 as built (v0.228.0)

- **Payslips read the decided periods.**
  - Each extended sick day in the pay period is held in full until decided, then by the share its pay class does not pay: (100 − pay %), or (100 − top-up %) for a class that tops up NIS.
  - The NIS top-up is paid in full now (Q6); the confirmed benefit comes off later through the leave's existing NIS benefit offset.
  - There is one line per leave type and class: "Sick Leave at 50% (Half pay)" or "Sick Leave past the balance (pay held until decided)". A day is valued as unpaid leave is (Pay rules: calendar days, working days or hours; allowances when chosen). The lines follow the unpaid-leave tax rule.
- **Held days decided later** (`payroll.sick_pay_charges`):
  - Every posted regular run records, per extended day, the share it held and the value of a day.
  - The next regular payslip compares what has been held with what the decided periods say now. It pays back the difference as "Sick leave back pay (decided since paid)", a taxable earning taxed when paid, or recovers it as "Sick leave overpaid (decided since paid)", a leave line.
  - It records what it settled, so the shares always add up to what was paid and nothing is settled twice.
  - A withdrawn or shortened request holds nothing for its old days, so what was held for them is paid back.
- **Case page:** a "Pay so far" table (per month: held on posted payslips, should be held now, difference), and payslip preview links for payroll. People with `payroll.view` can open the case without documents or reasons.
- **The step 3 helper is removed:** extended days no longer reach payroll as unpaid leave.
- **Deferred:**
  - A recovery larger than the deduction limit is not split over months; with leave before tax (the default) the limit does not apply.
  - The `leave.sick.retro` workflow is not used; the next payslip settles a change by itself.
  - Correction runs record nothing; only regular runs do.
  - Service and gratuity (`countsAsService`) are not read yet.
  - Days held before v0.228.0 on posted payslips have no record, so they are not settled by themselves. There were none in production.

---

## 18. As built: step 6 (NIS sickness claims)

- **Settings.** Pay rules (dated, editable) gain three NIS sickness values. Defaults, still to be confirmed with NIBTT:
  - waiting days: 3;
  - benefit: 60% of average weekly insurable earnings;
  - claim within: 7 days of the first sick day.

  Old saved versions read these defaults.
- **Table.** `hr.sick_nis_claims` (migration `20270319090000_sick_nis_claims`, additive) holds one row per claim on a case:
  - status (Not started, Submitted, Queried, Approved, Refused, Paid);
  - NIS reference;
  - the days it covers, which must lie within the case's approved or recorded requests;
  - sent and decided dates;
  - estimate and its basis;
  - confirmed amount, note, and the leave request it links to.

  Claims may not cover the same day twice.
- **Estimate (guidance only).** It is worked out when the claim is saved:
  - weekly pay = salary on the first covered day, capped at the top NIS band's monthly floor, × 12 ÷ 52;
  - × the benefit %, ÷ 7 per calendar day;
  - for the covered days, after the waiting days;
  - waiting days come off the case's first claim only.

  It is shown with its basis, for example "11 days after 3 waiting at 60% of 1,200.00 a week".
- **Confirmed amount.** Only payroll (`payroll.manage`) enters it, and only on an Approved or Paid claim, from NIBTT's decision. It is the only figure that reduces pay:
  - Each request's existing NIS benefit offset is set to the total of the confirmed claims linked to it. The link is the request holding the claim's last day.
  - It goes through the existing NIS benefit rules: it is not on your own record, it comes off the next regular payslip after the leave ends, it is taken once, and it is locked once a posted payslip took it.
  - If the leave type does not take the NIS benefit off pay, the amount is kept and the person is told nothing comes off.
- **Who keeps claims.** HR officers who decide sick leave (`leave.medical.view`) or payroll. A claim with a confirmed amount is deleted only by payroll, and never once its benefit was taken off a posted payslip. Deleting also needs record deletion to be allowed.
- **Case page.** A new "NIS sickness benefit" card shows:
  - the claim deadline;
  - the defaults in use;
  - each claim: status, reference, dates, estimate and confirmed amount, and whether the amount comes off the next payslip or was taken already;
  - add, change and delete.

  Everyone who can open the case sees it. The amounts are not medical.
- **Not in this step.** Reminders (claim not started, deadline near, no decision after N weeks, confirmed amount not reconciled) are step 7. NI15 forms go on the case as documents (step 4) with a document kind.

---

## 19. As built: step 7 (reminders, reviews, closing and reopening)

- **Reminders.** A pure rules file (`sick-case-alerts.ts`) works them out for each open case. Each has a fixed id (`sick-<kind>-<case>`), so it shows once and goes away when the thing is done.
  - **Pay held until decided:** shown from a week before the first undecided extended day. It names the held days, and stays until a decision is applied; it is hidden while a decision waits for approval, because the engine's own task covers that.
  - **Review due:** from the current stage's "review every N days". It counts from the start of the latest decided period with a stage, or from the last review, and shows N days ahead.
  - **Certificate runs out:** the latest day a case document covers, but only while the sick leave goes on past it.
  - **NIS claim not sent:** shown before the claim deadline (Pay rules: days to claim), until a claim is past Not started.
  - **Ready to close:** shown N days after the last sick day, when nothing is undecided or waiting.
- **Where reminders show.**
  - **Home "Needs you":** under the existing Leave kind, so they rotate with leave alerts and the Customise Home switch covers them. No new rotation kind was added.
  - **The shared calendar:** a new "Sick leave cases" kind with its own switch. Overdue reminders show on today. It shows only in the organisation-wide view, not team or department views.
  - Both are only for `leave.medical.view` holders. No medical detail is shown: only names, dates and case numbers.
- **Settings.** One setting, `hr.sickCaseAlerts`, edited under Sick leave policies → Case reminders:
  - review: 7 days before;
  - certificate: 3 days before;
  - NIS claim: 3 days before;
  - ready to close: 7 days after the last day.
- **Reviews.** "Record a review" (medical holders, a note is required) logs a REVIEWED case event (one new enum value, migration `20270320090000_sick_case_reviews`). The next review falls due from it. Review notes are hidden from people without medical access.
- **Closing.** Medical holders close a case with a reason. It is refused while a decision waits, while any extended day is undecided (its pay is still held), or before the last sick day has passed.
  - After closing, a later sick request starts a new case.
  - Decisions on a closed case are refused until it is reopened.
- **Reopening.** Done with a reason. It is refused while the person has another open case, so one case is open at a time.
- **Case page.** A "Case history" card shows open or closed, the close reason, every event (opened, joined, reviewed, closed, reopened) with who did it and when, and the actions.
- **Not in this step.** Some alerts from §9.1 are not built:
  - "Ordinary sick days almost used": the existing leave balance alerts cover it.
  - "Pay class changed" messages: the decision subject already messages the employee.
  - "Finance pay adjustment waiting": step 8's Finance view.

## 20. As built: step 8a (register, reports and the Finance view)

Step 8 is split in two. 8a (v0.231.0) is the register and the reports; 8b is the policy templates and policy import/export.

- **One loader.** `get-sick-case-register.ts` reads every case once: leave days (with their ORDINARY/EXTENDED portion), decided periods with pay class, and the same case facts the reminders use. Those facts now come from one shared function, `sickCaseFactsOf` in `get-sick-case-alerts.ts`, so Home, the calendar and the register agree.
- **Pure rules.** `sick-register.ts` (tested) works out each row:
  - ordinary, extended and not-decided **working days**, from the leave days, not calendar days;
  - the pay class now, from the latest decided period;
  - the next thing the case needs, from the same reminder rules with a longer look-ahead;
  - which tabs a case belongs to.

  It also adds up the report totals (by month, pay class and department, and who is on extended leave today) and Finance's rows.
- **People → Leave → Sick leave cases** (`/people/leave/sick-cases`):
  - tabs: Open, Waiting decision (a decision waits or days are undecided), Review due, Closed, All;
  - filters: department, policy, and the case's first day;
  - columns: case and status, person, since/to, ordinary, extended, not decided, pay class now (colour dot), next and when;
  - Download Excel, CSV and Print;
  - who can see it: `leave.medical.view`, `leave.manage` or `payroll.view`, the same people who can open a case without a workflow task. It is linked from the Leave page's "Leave actions" menu and the Ctrl+K palette.
- **Reports → People & HR → Sick leave:**
  - a date range (default 1 January to today) and a department filter;
  - tiles, then tables by department, by month (ordinary against extended) and extended days by pay class, with "Not decided yet" last;
  - the Excel file has three sheets;
  - permission `leave.manage` (plus `reports.view`, as for every report). Medical-only and payroll-only viewers use the register instead, so the Reports menu's permissions do not change.
- **Reports → Payroll → Sick leave pay** (the design's Finance view). Each case with something for pay:
  - extended days held with no pay until decided;
  - held on posted payslips so far;
  - what the next regular payslip settles (pay back, or overpaid), using the case page's own monthly sum, now shared as `sickPayByMonth`;
  - NIS claims still to confirm, with their estimate;
  - confirmed NIS still to take off. This counts only where the leave has a NIS benefit offset; that rule is now one function, `nisClaimPay`, used by the case page too.

  Payroll view permissions.
- **No medical detail** appears anywhere: no reasons, review notes or documents.
- **Left for 8b:** the five policy templates (imported as drafts with empty numbers, Q8) and policy export and import as JSON.

## 21. As built: step 8b (templates, import and export)

- **One file format** (`sick-policy-file.ts`, tested) for export, import and the templates. A file holds one version: its settings, stages and who it covers, plus the pay classes and document kinds it uses. Everything that is an id in the database travels by name:
  - pay classes and document kinds;
  - departments, job classifications, locations and collective agreements;
  - employment and contract types keep their value.
- **Download.** Each draft ("Download draft as a file") and each activated version ("Download version N as a file") downloads as `sick-leave-policy-<name>-v<N>.json`. Audited as an export.
- **Import** (Sick leave policies → Import a policy file). The whole file is checked first and refused in plain words if anything is wrong. Then, in one transaction:
  - a pay class or document kind with no row of that name is added from the file;
  - an existing one is used as it is, never changed. Where it pays differently, the message says so.
  - a named scope with no match is left out, with a note.

  The policy arrives as a new draft (version 1). It may be renamed on the way in, and a name already in use is refused.
- **Templates** (`sick-policy-templates.ts`): Civil Service, Government contract, Statutory authority or state enterprise, Private sector, Collective agreement. Each is the shape only:
  - stage names and pay classes (the starting Full / Half / No pay and NIS + top-up classes) and the documents each stage needs;
  - every stage length, window, limit and review interval **empty**, and no scope.

  They are imported through the same path as a file. No day counts or percentages from any regulation are written in (Q8). When the owner sends the policy text, fill them in and name the source in the description.
- **Empty numbers.** `sick_policy_stages.length` may now be empty in a draft; the activation check already asks for it ("give a length above 0"). Saving a draft keeps an unusable length empty instead of writing 1.
- **Review per section.** `sick_policy_versions.origin` records "Template: …" or "Imported from …". Such a draft shows a banner, and activation needs three ticks instead of one: How it works, Stages, Who it covers. This is checked on the server. A new version started from an activated one has no origin.
- Migration `20270321090000_sick_policy_templates` is additive: one new nullable column, and one column that may now be empty. Existing rows are unchanged.
- **Program complete.** Still open from earlier steps: daily and hourly staff (Q7); confirmed values for the NIS sickness settings (NIBTT); the template numbers (Q8).

