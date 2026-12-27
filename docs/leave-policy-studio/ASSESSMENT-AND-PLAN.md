# Leave Policy Studio: assessment and plan

Date: 2026-12-27. Base: v0.267.0 (`ba6fe2ac`). Branch: `claude/leave-policy-studio`.

This supplements the Workflow Studio upgrade (`docs/workflow-studio/ASSESSMENT-AND-PLAN.md` on `claude/workflow-studio`). Approvals stay with the governance engine; nothing here adds a second one.

## 1. What exists and is kept

| Area | Where it lives | Verdict |
|---|---|---|
| Leave types and their rules (notice, waits, carry-over, documents, pay steps, half days, negative balance) | `LeaveType`, `LeaveDocumentRule` | Keep. It stays the canonical catalogue. |
| Entitlement rules by employment type and months of service | `LeaveEntitlementRule` | Keep and extend. |
| Allowances per contract year | `EmploymentContractLeaveYear` | Keep. It is the approved contract exception and still wins. |
| Balances and full ledger | `EmployeeLeaveBalance`, `LeaveBalanceTransaction` | Keep, unchanged. |
| Leave years (contract, calendar, anniversary) | `leave.year`, `rolling-leave-cycles.ts` | Keep. |
| Personal leave out of vacation, one deduction only | `personal-leave-from-vacation.ts` | Keep. Later one case of a general rule. |
| Extended sick leave: versions, stages, scopes, cases, decisions, pay, NIS | `SickPolicy*`, `SickCase*` | Keep. Its version pattern is reused here. |
| Exceptions to waits, moved and kept days | `LeaveOverride` | Keep and extend. |
| No double leave on one day | `leave-day-clash.ts` | Keep. |
| Approval routes, delegation, escalation | governance engine | Keep. Workflow Studio extends it. |

## 2. Gaps

| # | Gap | Effect today |
|---|---|---|
| G1 | No employment terms profile. Employment type, contract type, acting status and pay basis are already separate fields, but nothing groups people by the terms they work under. | One set of leave options for everybody. |
| G2 | A leave type has one name for everybody. | "Vacation" cannot read "Annual leave" for one group. |
| G3 | The request form lists balances, and balances exist only for types that need one. | A type without a balance (jury duty, bereavement) can be created but never chosen. |
| G4 | Entitlement rules cannot look at salary, grade or profile. | HR types the days on each contract. |
| G5 | Service is counted from the hire date only. Links between contracts are not filled in. | Breaks and continuity are not evaluated. |
| G6 | Balance relationships are one fixed rule (personal from vacation). | No other sharing, no per-event allowance. |
| G7 | Only sick policies have draft, activation date and history. Other leave settings change at once for everybody. | No preview, no scheduling. |
| G8 | Days are counted Monday to Friday. | No calendar-day or shift-day leave. |
| G9 | No register of the Acts, circulars and agreements behind a rule. | The reason for a number is not recorded. |
| G10 | No simulator. | A change can only be tried live. |
| G11 | Four approval contexts: vacation, sick, personal, other. | Maternity and bereavement share one route. Workflow Studio step 4 adds a route per type. |
| G12 | About 40 places test the category or a code such as `VAC`. | Safe while the four categories stay; a renamed type must never be recognised by its name. |

Category names are guessed from text in `infer-leave-type-category.ts` when a type is created. Display names must never reach that function.

## 3. Rules for every step

1. Migrations only add. No existing row is changed or deleted.
2. A person with no profile keeps exactly today's behaviour. Nobody is assigned automatically.
3. Published versions are never edited. A change is a new version from a date.
4. Requests, balances and the ledger point at the leave type, never at a display name.
5. No day count, threshold or percentage from any Act or circular is written in code. Numbers live in dated versions; templates arrive as drafts.
6. What decides a request is the version in force on its first day.
7. Order of authority: approved employee or contract exception, then employment profile, then the organisation's leave type.

## 4. Steps

Each step is its own release, with its own additive migration and tests.

| Step | Delivers | Covers |
|---|---|---|
| 1 | Employment profiles with versions, dated assignment to people, which leave each profile offers and what it is called; checked on the server when leave is requested | G1, G2; brief 2, 4, 13 (part), 16, 17 |
| 2 | Leave without a balance can be requested; event-based leave: qualifying event, relationships, per-event allowance, frequency, documents, private to authorised users | G3, G6 (part); brief 3, 9 |
| 3 | Entitlements per profile version: salary, grade, service bands; impact preview; new contracts pick them up, existing balances only by a chosen, previewed action | G4, G7; brief 5, 13 |
| 4 | Balance relationships: independent, deducted from another, shared, conditional extension; day counting basis | G6, G8; brief 5, 6 |
| 5 | Contract continuity: breaks, recognised service, unused leave at expiry, renewal versus new employment | G5; brief 8 |
| 6 | Reference register, linked to versions; T&T templates as drafts, each number citing its source or marked for HR review | G9; brief 12 |
| 7 | Policy simulator, read-only, running the same code as real requests | G10; brief 15 |
| 8 | Exceptions with officer, reason, dates and documents; review and approval of a version before it is published; approval route per profile, through the governance engine | G11; brief 11, 13, 14 |
| 9 | One Leave Policy Studio page over all of it | brief 10 |

Sick leave recommendations (brief 7) already exist as sick policies and cases. Step 3 adds the profile as something a sick policy can cover; step 8 adds the occupational-injury review route.

Workflow Studio step 4 (a route per leave type) is live in v0.272.0, so step 8 can go ahead. Before v0.272.0 this branch leaves `src/modules/governance/**` alone, except for the leave name in `leave-subject.ts` and `leave-change-subject.ts` (display only).

## 5. Step 1 design

- `EmploymentProfile`: name, description, archived.
- `EmploymentProfileVersion`: number, draft / activated / discarded, effective date, change note, who activated it.
- `EmploymentProfileLeave`: one row per leave type in a version: offered or not, display name, help text, order. A type with no row is not offered, and the editor says so.
- `EmployeeProfileAssignment`: person, profile, first day, last day (empty = until changed), reason, who set it. Dates cannot overlap for one person; the database enforces it as well as the server. An assignment that has started is ended, not deleted. One that has not started may be cancelled.
- Employment type, contract type, acting status and pay basis are untouched. The profile never writes to them.
- The request form offers only the profile's leave, under its names. The server refuses a type the profile does not offer on the first day of leave. HR recording past approved leave is not stopped, so history can still be entered.
- Leave already requested or approved is unaffected. Changing the dates of an existing request does not re-check whether the type is offered.
- Before a version is activated or a person assigned, the page lists who is affected and who holds days or open requests in a type they would no longer be offered.

### As built (2026-12-27, not released)

- Migration `20270330090000_employment_profiles`. The no-overlap rule is a trigger, so no database extension is needed.
- Settings → Leave → Employment profiles (`/people/leave/profiles`), for `leave.manage`.
- `leave_requests.leaveTypeLabel` keeps the name a request was made under. It is display only.
- The profile's names show on the request form, My leave, the request itself, approval lists and messages about a request. Calendars, reports, vacation reminders and some Home cards still use the leave type's own name.
- A returned request can be corrected for the same leave even if the profile has since dropped it. HR sees left-out types on the form, marked, to record past approved leave.
- Offering a type without a balance is allowed; since step 2 the request form lists it.

- Staging check 2026-12-27, on top of v0.269.0: `e2e/staging-employment-profiles.spec.ts` passed, with the leave, workflow and settings specs. Run it after `staging-leave-no-double`: the profile it gives the test employee ends that same day, so the new names still show until midnight.
- Notes under a balance ("Sick leave does not roll over…") still use the standard names.

Tests share one database. Payroll database tests change shared rates, so run `*.db.test.ts` with `--no-file-parallelism` and `BANK_ACCOUNT_ENCRYPTION_KEY` set.

## 5b. Step 2 as built (2026-12-27, not released)

Leave without a balance
- A leave type with "Uses a balance of days" unticked is a choice of its own on the request form, marked "No balance". Nothing is taken from any balance, even if an old one exists. It is offered to everyone unless their employment profile leaves it out.

Leave for an event
- Each leave type can have dated versions of its events (`leave_event_versions`, `leave_event_kinds`), edited at Leave types, Events. A draft is activated from today or later and never edited after. The version in force on the first day of leave decides. A version with no events stops asking.
- For each event: who it may concern, days for each event (working or calendar days), how often and over which time, when the leave may start around the event, and the document needed. Every number is entered by HR; the app has none of its own.
- The same event is the same kind, person concerned and date. Its requests add up towards the days allowed and count once for how often. Limits are counted again under the person's lock when saving, so two requests at once cannot both take the last days.
- HR recording leave already approved on paper may leave the event out, and limits are not applied. Making leave shorter always works. A change of dates is checked when it is asked for and again when it is agreed (one line in `leave-change-subject.ts`, beside the overlap check).

Privacy
- The event, its note and its documents (`leave_request_events`) are seen by the employee, whoever sent the request for them, and HR (`leave.manage`). The people deciding see them only where HR ticks that for the version. They are not written to the audit values, notices or the saved policy check.
- Colleagues see "Leave" in place of the name of any leave type that has, or once had, events in force: calendar, leave list, Home, timeline, and the "already on leave" message. The people deciding a request still see the name of its leave type.

Left for later steps
- Pay stays the leave type's own setting (paid, or paid in steps). Different days per employment profile: step 3. Extra approval for an event: step 8.

Migration `20270403090000_leave_events` only adds three tables and two types.

Staging check 2026-12-27: `e2e/staging-leave-events.spec.ts` passed, with the leave, calendar, duty, approval, settings and profile specs (56 passed), and the no-double, leave-year and contract-year specs on a fresh copy.
- Files run in name order, so run `staging-leave-no-double` in a run of its own: the profiles spec renames the test employee's leave until midnight.
- `staging-plan-leave` still fails, as it has since v0.183.0: it plans vacation inside the 11-month wait, which is refused. The spec needs new dates.

## 5h. Step 8 as built (v0.278.0)

- **Routes per profile.** The existing engine has one more scope, "Employment profile", between position and classification. Nobody's route changes until HR sets one. A profile named by a route can't be archived or deleted.
- **Exceptions.** `hr.leave_overrides` gains an authorising officer, dates, a document, and two kinds: `EXTRA_DAYS` (an adjustment on one running balance, reversed on delete) and `OFFER_LEAVE` (leave outside the profile, from a day). Earlier rows are untouched. Nobody records or authorises their own.
- **Different days every year for one person** stay on the contract, where they are set today. They are not stored a second time.
- **Second check.** `hr.policy_version_checks` holds a yes or no on one draft as it stood (`versionStamp` = the draft's `updatedAt`). Anyone who wrote on the draft can't give it. Off until Leave rules switches it on. It is not an approval workflow: it only allows or refuses Activate.
- **Work injury.** `hr.leave_injury_reports`, apart from the request, so officers never load it. HR records an answer; pay, days and leave type stay as they are. Workflow Studio can use "Sick leave reported as a possible work injury" as a condition.
- **Sick documents.** A Leave rules setting keeps them between the employee and HR. On by default for officers, as before.

## 5i. Step 9 as built (v0.279.0)

- `/people/leave/studio` reads the settings that exist and links to the page that edits each one. It has no tables and no forms of its own.
- One section loads at a time. Approval routes come from the governance engine's own list, only for people who may view approvals.
- Copying a profile creates a new draft profile with the same leave, days and sources.

## 6. Rolling back

A step can be switched off by ending its assignments: without a profile the app behaves as before. The new tables are not read by payroll.

## 7. Trinidad and Tobago sources

Read directly unless marked. Nothing here is loaded into the app yet.

| Source | Status | What it says |
|---|---|---|
| Personnel Department circular PD(bm): 12/2/1 Vol. IV, 18 May 2006, Revised Guidelines for Contract Employment | Read. Later amendments not ruled out. | Vacation 15 working days up to $5,000 a month, 20 above, 5 more from the seventh consecutive year; not before the end of month 11. Personal leave 5 days, first year only, out of vacation. Sick 14 days a year, certificate after 2 days. Compassionate 3 days. Maternity 1 month full and 2 months half pay after 12 continuous months. Each contract is a separate period; an extension is part of the original. |
| Civil Service Regulations, Ch. 23:01 (L.R.O. 1/2006), regs 72 to 88 | Read, except the day table in reg. 72. Later amendments not checked. | Annual leave by salary and service, in working days; casual absence out of annual leave; accumulation limits of 90 and 60 days; sick leave 14 days with extensions; maternity 1 month full and 2 half. |
| Maternity Protection Act, Ch. 45:57 (4 of 1998, amended by 7 of 2012) | Read 2026-12-27 in full, unofficial consolidation to 31 December 2014 from laws.gov.tt. **HR to confirm nothing later amended it.** | s. 9: 14 weeks, from up to 6 weeks before the due date; employer pays one month full and two months half; if that plus the NIS benefit is less than full pay, the employer pays the difference. s. 8: 12 months' continuous employment at the due date (daily-rated: 150 working days in 12 months), written notice 8 weeks before, certificate, written intention to return. s. 10: up to 12 more weeks on medical grounds (6 half pay, 6 none), or 4 weeks unpaid for other reasons. s. 18: paid once in 24 months; leave itself has no limit. s. 19: on top of vacation and sick leave. s. 7(4)-(5): paid time off for prenatal visits. s. 5: better terms in a law, award or agreement win. |
| Maternity Protection (Amendment) Bill, 2026 | Read. **A Bill, no evidence it is law.** Listed for second reading on 15 September 2026. | Would add 14 days' paid paternity leave and 14 weeks' parental leave. Do not configure as an entitlement. |
| Administrative Framework circular, 18 January 2013, PD(bm): 12/2/1 (Temp) | Read 2026-12-27 (scan, 80 pages). **The published file stops at the title page of Appendix 3, so the sample contracts and leave schedules were not read. Needs HR review.** | Changes no vacation number. Para. 14: a contract under one year has no leave or gratuity. Para. 15: vacation follows salary and continuous service; any break ends continuity, except one made only of weekends or public holidays. Covers clerical, secretarial, manipulative, HR, communications and legal posts; others stay on the 2006 guidelines. |
| Procurement framework circular (from 1 May 2018) and Facilities, Project Management and M&E framework circular (29 November 2019) | Leave paragraphs read 2026-12-27. | Both repeat that a contract under one year has no vacation leave or gratuity and point to the 2013 sample contracts. The procurement one repeats the 2006 vacation rule and the weekend and holiday exception. |
| THA, teaching, protective services, RHA, statutory authorities, state enterprises, daily-rated agreements | **No text obtained. Needs HR review.** | |

Links:
- https://www.cpo.gov.tt/new/web/sites/default/files/2024-11/Circular%20-%20Revised%20Guidelines%20For%20Contract%20Employment.pdf
- https://www.cpo.gov.tt/new/web/sites/default/files/2024-11/Circular%20-%20Administrative%20Framework%2001-18-2013.pdf
- http://www.scd.org.tt/images/regulations/Civil%20Service%20Regulations.pdf
- https://www.ttparliament.org/publication/the-maternity-protection-amendment-bill-2026/
- https://www.ttparliament.org/wp-content/uploads/2026/09/os20260915.pdf

## 8. To check with HR

- The 2006 circular gives 20 vacation days above $5,000 a month. On the staging copy, some current contracts above that figure hold 15. Salaries on staging may have been altered, and contracts may have been agreed otherwise. Compare with the signed contracts; nothing is changed by this work.
- Carry-over is allowed for vacation in the live settings. The circular says unused leave does not pass to a new contract. Confirm which applies between years of one contract.
- Service for vacation: the 2013 circular counts only unbroken contracts (weekends and public holidays aside). Production counts from the hire date. The app's break setting is a number of days, so it can't tell a weekend from a working day; earlier service recorded for one person can.
- Maternity: the app can now follow each section of the Act. [MATERNITY-ACT.md](MATERNITY-ACT.md) lists the setting for each, for HR to check before use. Nothing is set up.

## 5c. Step 3 design

- `EmploymentProfileAmount`: days a year of one leave type in a version, limited by months of service, monthly salary and job class. Every number is typed by HR; none is in code.
- One service, `leave-grant-rules.ts`, decides the days for new contracts, later leave years, leave-year conversion and the forecast. Order: days typed on the contract, then the profile in force on the first day, then the leave type's own rule.
- An amount with a limit on something not known never fits. A daily or hourly rate is not a month's salary. If nothing fits, the leave type's own rule is used, and the page says so.
- Two amounts that fit the same person are refused. One for the person's own job class wins over one for any class.
- Balances remember the amount they came from (`profileAmountId`). Recalculating keeps it, and monthly build-up skips it.
- Balances people hold now change only when HR ticks them on the profile page. Days used, booked, carried or adjusted are never touched, a change below zero is refused, and a contract's own days are left alone.
- Leave a profile does not offer gets no new days from its first later leave year. Existing balances stay.
- The preview never shows anyone's salary.

## 5d. Step 4 as built (v0.274.0)

- `LeaveType.balanceLink` (ALSO_FROM, SHARED, WHEN_USED_UP) and `linkedLeaveTypeId`; null is independent. One pure rule, `lib/leave-balance-link.ts`, for the server check and the form.
- It uses the movement personal leave already had (`vacationSliceQuantity`, `apply-vacation-slice-movement.ts`): the request keeps `linkedLeaveTypeId` (null = vacation) and, when its own days ran out, `ownBalanceQuantity`. No second ledger.
- Personal leave from vacation stays in Leave rules, and sick leave past its days stays with the sick leave policies: one editor for each fact.
- A linked leave can't itself be linked, so there are no chains.
- `LeaveType.countsCalendarDays` changes what a request takes. Pay code does not read it, so pay follows working days.

## 5e. Step 5 as built (v0.275.0)

- `leave.year` setting gains `serviceFrom` (HIRE_DATE, UNBROKEN, CONTRACT) and `serviceBreakDays`; missing means the hire date and 0, as before. One pure rule, `lib/leave-service.ts`, for the server and the contract form.
- `employee_recognised_service`: earlier service for one person, one in force, history kept. It wins over the setting, and only for the hire date it was recorded against.
- Used by entitlement rules, profile days, monthly accrual and the minimum service of sick leave policies. Not by severance (Pay rules) or the anniversary leave year.
- `LeaveType.carryIntoRenewal`, with `services/contract-renewal.ts` deciding by dates whether the next contract is a renewal. The year-end job, the staff preview, the loss warnings and the payout all ask it.
- With no earlier contract on file, service starts at the first contract, not at an older hire date: nothing is assumed.

## 5f. Step 6 as built (v0.276.0)

- `hr.policy_sources` holds the register: kind, title, reference, issuer, staff, dates, link or document, notes and status (needs HR review, checked, not in force). Changing anything but the notes puts a checked source back to review.
- `hr.policy_source_links` says which leave type, profile version or sick policy version relies on a source. `employment_profile_amounts.sourceId` and `sourceClause` say where one number of days comes from. Neither changes a rule.
- A profile version can't be activated while a source it cites needs review, is not in force, or does not cover its first day. Versions that cite nothing work as before.
- Templates are data in `src/modules/hr/lib/policy-templates.ts`; no leave rule reads them. Only the contract template has numbers, all from the 2006 circular. The other eight have none.
- The 2006 circular also gives compassionate, maternity and personal leave. Those are in the source's notes, not set up: they depend on leave types and rules HR chooses.

## 5g. Step 7 as built (v0.277.0)

- `simulateLeave` runs `validateContractLeaveRequest`, the check behind real requests, inside a transaction set to READ ONLY. PostgreSQL refuses any write in it.
- The check takes an optional `assume`: balances, contract, person and earlier leave that stand in for saved records. Real requests never pass it. With it, no leave year is opened.
- Days come from the same planner that opens leave years (`planRollingLeaveCycleGrants`), with the version being tried in place of the one in force. Days already used stay used.
- The approval route comes from the same preview the request form shows.
- A database test compares every row of every table before and after a set of trials.
