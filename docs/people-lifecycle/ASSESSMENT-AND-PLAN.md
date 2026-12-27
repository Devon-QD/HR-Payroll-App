# People Lifecycle Engine: assessment and plan

Branch `claude/people-lifecycle`, from `claude/governance-engine` plus `release/v0.116.0`. Not pushed, not released. 13 December 2026.

## The rule everything follows

The lifecycle engine is the connection between EdgeConnect's modules, not another HR module. A module that owns a fact reports it; the engine never stores a copy, and every open item links to the screen that settles it. It works for anyone, with or without an onboarding case.

## What exists and what happens to it

| Brief | Already in EdgeConnect | Decision |
|---|---|---|
| Authority, delegation, leave routes, simulator (13–15, part of 20) | Governance engine (unreleased) | Reuse. No second authority or workflow engine |
| Onboarding and offboarding cases, templates (6, 7, 19, 23) | 12 fixed task types, one list per template | Extend the same tables: own tasks, dependencies, owners, versions |
| Policies, versions, typed signatures (9) | Sign-off module | Extend: acknowledgement modes, clarification, named people |
| Asset Register, custody, receipts, returns (16, 17, 24, 25) | Complete | Reuse. The validated steps are form actions today; take out a shared service |
| Payroll readiness, opening balances, prior employment, correction runs (12) | Complete, except arrears | Reuse. Arrears is new payroll work |
| Contracts, probation decisions, job descriptions, appraisals (21, 22) | Complete | Reuse |
| Employee file checklist and packs (9, 10) | Complete | Reuse |
| Entry with second-person approval and duplicate check (4) | Complete for new people | Extend: registration modes, bulk import, rehire |
| Outbox, notifications, jobs, audit (27, 32, 33) | Complete | Reuse |
| To do, Home, `/me` (8, 30) | Three separate lists, no lifecycle source in To do | Add lifecycle as a source |

## How a module connects

`src/core/lifecycle/requirements.ts` is the contract. Each module has one `*-lifecycle-facts.ts` file, registered in `get-employee-readiness.ts`. A requirement is met, awaiting a check, outstanding, not applicable or unknown, and names what it holds back: starting work, its own area, final completion or final clearance. A module that fails to answer is unknown, which blocks.

Connected: contracts, placement, leave routes, payroll, assets, login, documents, policies, probation. Not yet: authority held by the person, appraisals, training, job description.

## Faults found

Fixed on this branch:

1. Tasks on closed or cancelled cases could still be completed, including switching off a login.
2. The exit step "Revoke system access" skipped the Access page's protection of administrators and did not end open sessions.
3. Completing a task left no audit entry.
4. A leaver showed as cleared while still holding equipment.
5. Onboarding never closed when its template had no contract or documents step, or one was skipped.
6. An optional document held up onboarding.
7. Onboarding could accept payroll as ready for someone with no payroll profile.
8. Case actions did not check the organisation.

Reported by the code survey, not fixed and not reproduced:

1. Rehiring someone with their old email is refused at approval, because the old record still holds it. Fixed in step 5: they come back on the old record.
2. A regular pay run leaves out people who are not payroll-ready without naming them when it is created.
3. `baseSalary` cannot be empty, so an unknown salary is stored as 0. The lifecycle engine words it as unknown.
4. Last working day and separation date are stored but nothing acts on them.
5. Marking someone Terminated does not close their login or open an exit case.
6. The contract edit page may show pay to a role without the pay permission.
7. Editing an asset that is in repair sets it back to Assigned; marking one lost during a check does not take the custody lock.
8. People asked to do an exit or onboarding task need `people.manage` to open it. Fixed in step 4: they do it from To do.

## Phases

| Step | Delivers | State |
|---|---|---|
| 1 | Assessment, baseline, safe task completion | Done |
| 2 | Shared contract, nine connections, readiness on the employee record | Done |
| 3 | Task engine on the existing cases: own tasks, owners by role or department, dependencies, deferral with a reason, waivers, template versions; tasks that settle themselves from readiness | Done |
| 4 | To do, Home and `/me` show lifecycle work to the employee and each department, with permissions for non-HR officers | Done |
| 5 | Registration modes, guided entry, rehire, bulk import | Done |
| 6 | Policy acknowledgement modes, clarification, campaigns | Done |
| 7 | Exit: live equipment reconciliation, scheduled access closure, handing over approvals | Done |
| 8 | Unknown salary and retrospective salary through payroll's own approval | Done |
| 9 | Transfers, promotions, acting, renewals with an impact check; probation plans | Done |
| 10 | Template designer, documents, reports, command centre, accessibility and performance | Done |

Every step is additive, changes no existing row, starts nobody on onboarding and sends nothing about the past. Each ends with the full suites.

## How the task engine works (step 3)

- Rules: `src/modules/hr/lib/lifecycle-task-rules.ts`. Changes: `src/modules/hr/services/lifecycle-tasks.ts`. Templates: `lifecycle-template-admin.ts`, edited at `/people/lifecycle/templates`.
- A case copies its template's tasks when it opens and records the template and version. Publishing never changes an open case.
- A task tied to a requirement settles when the owning module reports it met, when a case opens and then in the job `lifecycle-settle-tasks` (every 15 minutes). It reopens if that stops being true. A module that cannot answer changes nothing.
- A task put off does not stop someone starting work, never clears a leaver, and keeps the case open.
- Nobody may waive or check a task on their own case, and nobody may check their own work. Closing a login cannot be waived.
- Changing the start date or last working day moves only open tasks whose due date follows it.
- Cases opened before this step have no requirements on their tasks, so nothing settles them automatically.
- Rollback: the migration only adds, but makes `code` optional. An older version of the app cannot read a task without a code, so going back after own tasks exist needs those tasks dealt with first.

## Who sees a task (step 4)

- `src/modules/hr/services/lifecycle-task-owners.ts` decides ownership; `get-my-lifecycle-tasks.ts` is the one list that To do, Home and Me read. No permission was added: having the task is the permission, and it covers that task only.
- A named person comes first. Otherwise a department's live members, the current holders of a role, or the employee. Nobody gets a department's or role's task about themself.
- An owner sees the task, the person's name and the date. Not the reason for leaving, other tasks, or what a module reported. Links appear only to pages they may already open.
- An owner may mark their own kind of task done, or say why they can't; the HR officer on the case is told. Built-in steps are marked done by HR, and tied tasks close by themselves.
- HR's To do also shows tasks to check, and blocked tasks on the cases they run.
- Me shows someone who is joining only their own part, from the same readiness facts HR sees.
- Reminders go to the owners. If none of them can sign in, the HR officer on the case is told, and Home counts the task as having nobody who can do it.

## How people are added (step 5)

- People → Add person asks how first: new, already works here, already works here with things missing, or coming back. It saves as it goes; an unsent entry is seen only by the person writing it. A second HR person still approves every entry.
- `src/modules/hr/services/register-person.ts` is the one place a person is created or brought back. Single entries and imported ones both end there.
- Only a new or returning person gets the matching onboarding, and the entry can say not to. People who already work here get none, or only what HR ticks.
- An invitation is sent only when the entry asks for it, and never for an import. Entries written before this change behave as they did.
- `EmployeeRegistration` holds how someone was added and HR's word on their onboarding, with who and when. No row means "Not assessed"; the migration writes none. No completion date or task is made up.
- A returning person keeps their record, number, contracts and files. The earlier time is kept in `EmployeePreviousPeriod` and shown in History. Only what was changed in the entry overwrites the record. Their old login stays closed until Access opens it. An open exit, open onboarding or active contract stops the return.
- Import takes Excel or CSV, up to 500 people, shows every problem by line before anything is sent, and sends one batch for review. It does not bring in contracts, pay or leave balances.
- Changing job inside the organisation is step 9; the form only points to the person's record.
- Going back to an earlier version: the old code does not know the entry status `DRAFT`. Unsent entries must be sent or discarded first. Nothing else needs undoing.

## How policies work (step 6)

- Rules: `src/modules/signoff/lib/policy-modes.ts`. Who is asked and what counts: `services/policy-standing.ts`, read by the Policies page, To do, Home, readiness and the report. Changes: `services/policy-actions.ts`.
- Each version says what it asks: sign, acknowledge, confirm, read, answer questions, be checked afterwards, or information only. Policies that existed before keep asking for a signature, and their records are unchanged. Their wording was not stored at the time, and the record says so.
- Opening or downloading a policy records nothing. An acknowledgement keeps the exact version, document fingerprint, words shown, time, way of doing it, score, open onboarding case and who checked it. It shows what someone confirmed, not that they understood.
- A question holds the policy open. It goes to the policy's contact, otherwise to HR, and never to the person who asked. The policy can be finished once it is answered or taken back.
- A check is done by the person's manager or HR, never by the person. Sent back means doing it again; the earlier one stays on file.
- A new version counts earlier acknowledgements unless HR asks everyone again. Changing what is asked always asks again, except to information only.
- A campaign asks the people in the group on the day it starts; later joiners are not added. "Do it again" counts only what is done after the start. Stopping it keeps every record.
- People without an active login cannot be asked. Choosing a policy for one person keeps the request until they can sign in. The report leaves such people out and says so.
- Policies are PDF only. Reminders are sent by HR with a button; there is no automatic policy reminder.
- Rollback: an earlier version of the app does not know the audience "position", and allows one record per version, so policies for positions must be changed and second records considered first. It would also show every policy as one to sign.

## How leaving works (step 7)

An exit has four parts that do not wait for each other: the tasks, the equipment, the login and the hand-over. All four are on the Joining and leaving tab.

- **Equipment.** The list comes from the Asset Register, never from what was issued at onboarding. What they held when the exit started is kept (`hr.exit_asset_items`). Anything given to them later is added and HR is told once. Each item is settled by the register: returned, given to someone else, retired, or removed. Lost, stolen or "awaiting check" is not settled. Furniture and office equipment is checked where it stands.
- **The final check.** Giving somebody equipment and closing their exit take the same lock, and the register is read again under it. A return task that was done is needed again while anything is outstanding. If the template has no return task, one is added. Once an exit is finished, nothing can be assigned to that person until they are brought back.
- **Exceptions.** One per item (they keep it, missing, damaged, disputed, other), by someone with the right to approve disposals, never for their own exit. The return task can't be waived while items are outstanding. An exception changes neither the register nor anybody's pay.
- **Returned computers and phones** go to the new status "Awaiting check" unless the person recording it says they were checked and wiped. They can't be assigned until then.
- **Login.** HR chooses: after the last working day, after another day, or by hand. The scheduler closes it after that day (Trinidad time, within 15 minutes), whatever else is outstanding. A day that follows the last working day moves with it. Administrator accounts are left open if whoever set the day may not change them, and HR is told. Nothing opens a login again: cancelling an exit stops the schedule only.
- **Hand-over.** Lists what is in their name in 19 places, who reports to their position, and whose leave route changes once they are gone. Eight kinds can be moved from there, each through the owning module's permission: waiting requests, approval rules, signing authorities, groups, backup approvers, leave exceptions, cases and tasks. The others link to their own page. Confidential cases are only counted.
- **On Me.** The leaver sees their last day, closing day and equipment only if HR turns it on. Never the reason.

Existing exits: no closing day is set, so nobody's login closes because of the upgrade. Their equipment is listed from the register on the first pass, and old news is not sent.

Limits: a hand-over happens now, not on a future date. A leaver whose login is closed has no restricted access afterwards; HR finishes their tasks for them. Leaving the organisation's email or other systems is still a task for a person.

Going back: the migration only adds. Do not run an older version once an asset is "Awaiting check" or an exit has the reason "Death in service", because it does not know those values; change them first.

## How unknown and back-dated salary works (step 8)

- **Not known yet.** A contract can be saved without a salary by ticking "Not known yet". It is stored empty, never as zero; an empty box alone is still an error. Leave, equipment, documents and tasks work as usual.
- **Registration.** Payroll is set up later, now (Payroll is told), or not here, with who pays them. Someone not paid here is not expected on any run.
- **Pay runs** leave out anyone without a contract or a salary for the month and name them with the reason, when the run is created and on the draft. Other missing details still stop the run, as before. Once ready, they can be added to that draft.
- **To do.** People who manage payroll see "Salary needed" and "Back pay to settle", without amounts. Others see only that payroll is not set up.
- **Dates.** The payroll page shows separately when the contract was signed and started, when work started, and when the salary applies from, was approved and was entered.
- **Changing a salary** is done on the payroll page from the day it applies. The earlier figure is kept for the days before it. Nobody can enter or change their own.
- **Back pay.** For each posted month the app compares what was paid with what the dated salary gives. Payroll prepares a draft run for the month, which then needs the usual second person to approve and post. Tax, NIS and health surcharge use that month's rates. The posted run is never changed. A month can instead be recorded as settled another way, and that can be taken back.

Limits:

- It looks back 24 months, and only at months with a posted regular run.
- People who have left can't go on a prepared run. Settle those by hand.
- A second change after a correction, or more than one full payslip in a month, is settled by hand.
- An overpayment is shown but never taken back automatically.
- Pay recorded as made outside the app is not added to their year. Enter it in Opening balances so the TD4 is right.
- When HR edits a known salary that has no dates from Payroll, it is overwritten as before and no back pay is worked out. Once Payroll has set dates, HR's edit is refused.
- A change from a future day goes through a contract change in HR.

Going back: the migration only adds, and makes the salary optional. Do not run an older version while any contract has an unknown salary, because it can't read one. Enter those salaries first.

## How job changes and probation work (step 9)

- **A change is planned, then approved.** HR proposes a promotion, transfer, acting appointment or similar, with the day it starts. Someone else who manages people approves it. If nobody else can, the same person may, and the activity log says so. Nobody plans or decides their own.
- **What it affects.** Before it is sent, HR sees twelve areas: reporting, leave approval, signing, appraisals, app access, equipment, office, pay, leave entitlement, job description, policies and waiting work. Each says what changes by itself, what a person must do, and what could not be worked out. Salary amounts are never shown.
- **The day.** Nobody moves early. A daily job applies approved changes on their day. If the person changed position in the meantime, it stops and tells HR instead of overwriting.
- **History.** The old position is closed the day before and kept. Salary is not touched.
- **Acting and other extra positions** sit beside the person's own position and always have a last day. An acting appointment signs nothing by itself: someone says what it may sign, under Governance → Authority, and that ends with the appointment (see `docs/workflow-studio/ASSESSMENT-AND-PLAN.md`). Other extra positions sign as their holder does, on those days only.
- **Contracts and renewals** that change the position show the same list on the contract page. They keep their own approval.
- **Probation plans** are optional and made by hand: who reviews, when, and the objectives. The reviewer needs no HR permission. HR still records the decision. Confirming with reviews outstanding asks for a reason, and the plan can require that the reviewer does not decide.
- **Reminders.** The reviewer is told a week before and while a review is late. HR is told when it is a week late or the reviewer has no login.
- **Nothing is made for existing people.** A probation being open holds back nothing else.

Two older faults were fixed on the way. Moving someone inside a larger save updated their app access too early, from the old position, and an access error undid the move. And the type check had grown to its memory limit because of how the shared database client was typed; `lib/prisma.ts` now avoids that.

Limits:

- The employee is not told by the app about a planned change, and does not see the plan or its reviews.
- A review holds a reference, not an uploaded file.
- The usual length and review dates are suggestions in the form, not a setting.
- App roles, equipment and salary are listed for a person to change. They are not changed automatically.

Going back: the migration only adds three tables. An older version ignores them, so changes approved but not yet started would not take effect. Cancel or record those by hand first.

## How templates, documents and the People lifecycle page work (step 10)

- **Templates.** The list editor stays the one way to change a template. Tasks can be dragged or moved with the arrows. A new one can start from three ready-made lists or a copy. A task can be limited to employment types, departments, positions or locations; where more than one is filled in, all must match. That is checked once, when the case opens. Something not known about a person never drops a task.
- **Order and trial.** Below the list is a read-only picture of the order, worked out from "Do these first". "Try it" shows what one person would get, who would do each task and when it is due. It saves and sends nothing.
- **Documents.** HR issues 15 kinds from a person's Joining and leaving tab. Each gets a number (LD-2026-0001) and keeps what it said that day. A mistake is cancelled with a reason, never changed or deleted. No pay amounts, no task notes; identity numbers show only the last three characters. Equipment documents also need access to the Asset Register, and can be opened later only by whoever issued them or somebody who may see every asset.
- **People lifecycle page** (was the Hire / exit queue, same address and place in the menu). One line of stages, then people with what is open for each; every item opens the page where it is settled. A requirement that somebody already has a task for is shown as that task.
- **Report.** Reports, People, Outstanding lifecycle requirements, with the same filters, print and Download Excel.

A fault fixed on the way: writing in Messages while the other person erased the conversation could end in an error. It now starts a new conversation, as intended.

Limits:

- The order picture is for reading. Changes are made in the list.
- Not built: templates that start on a future date, templates inside templates, cases that open by themselves on an event, and several stages of escalation.
- Employees do not see issued documents in the app. HR gives them a copy.
- With the older leave process, only people who are joining are checked for leave approval on the new page, because that process answers one person at a time. With the governance engine everybody is checked.
- The app's green success message is slightly under the contrast guideline (4.25 against 4.5). It is shared by the whole app and was left alone.

Going back: the migration adds one empty column and one table. An older version ignores both: it would give everybody every task of a template, and issued documents can't be opened until the newer version is back.

## Baseline

Before changes: 3,168 unit tests passed, 3 failed (two colour-style checks; one Messages test that depends on timing and fails about one run in three).
