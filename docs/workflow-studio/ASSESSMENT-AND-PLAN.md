# Organisation, Authority and Workflow Studio: assessment and plan

Base: v0.267.0 (`ba6fe2ac`). Branch: `claude/workflow-studio`. Written 27 December 2026.
Read with `docs/governance/ARCHITECTURE.md`, which describes the engine this extends.

## 1. The short version

About half of the brief is already live. The governance engine (v0.119.0 onwards) has run production leave since 14 December 2026. This program extends it. It adds no second engine, chart, calendar or structure page, and no new library.

| Engine in the brief | What does that job today | Verdict |
|---|---|---|
| Organisation and reporting | `Position`, `EmployeeAssignment`, `EmployeeJobChange`, `governance_rules`, People → Organisation | Extend: drafts, dates, history |
| Authority and delegation | `lib/authority.ts`, `signing_authorities`, `workflow_delegations` | Extend: acting scope |
| Workflow and approval | `lib/graph.ts`, `lib/plan.ts`, `services/engine.ts` | Extend: employee stages, going back to a stage, more actions |
| Conditional rules | `conditionPasses` in `lib/graph.ts` | Extend: groups, between, exclusion, more facts |
| Notification and escalation | `governance_outbox`, reminders and escalation per stage | Extend: recipients, deadlines, choices |
| Audit and versions | `workflow_decisions` (cannot be altered), `approval_policy_versions`, `audit_events` | Extend: review before publishing |

## 2. What is already met

- Positions exist without a holder, and reporting runs position to position, so a leaver does not break the line below them.
- Primary, secondary, functional, technical and project relationships, by person, position, classification, department, location or organisation, with dates.
- Circles are refused. Nobody signs for themselves. With nobody able to sign, a request is held, never skipped.
- Sequential, parallel and conditional stages; any, all or a minimum of a group.
- Published versions are immutable; a request keeps the version it started on; publishing can be scheduled.
- One transaction and lock per decision, a revision number, one decision per task, one message per event.
- Simulation uses the same code as live requests and says why each officer was chosen.
- Medical certificate rules, missing-document holds and extended sick leave cases (Settings → Leave).
- Approvers see overlapping leave, limited by the Who's Out visibility setting.
- Blind self and supervisor ratings; "acknowledging is not agreeing" on the appraisal signature.
- Probation decisions are made by a person, never by a rating.

## 3. Gaps found

### Faults to fix first

1. **An acting officer is passed over while the usual officer is away.** An acting appointment is an extra seat ranked behind the usual holder (`load-snapshot.ts:79`), and routing only looks at the first person in a seat (`authority.ts:252`, `484`, `488`). Requests go to cover, an alternate or the next superior instead.
2. **An acting officer in a vacant seat gets everything.** With the seat empty they are first in it, so they receive the position's full signing power, with no scope, limit or record of who authorised it.

Staging has no acting appointments, so correcting this changes nobody's route there.

### Organisation

3. Reporting lines are overwritten. There is no history, and a chart for an earlier date shows today's lines.
4. No drafts and no future-dated line changes. A change is reviewed, then applies at once.
5. No table view for bulk reassignment.

### Conditions

6. One level of all or any. No groups, "between" or "is not one of".
7. Missing facts: consecutive days, days taken in a period, balance, department, position, certificate needed, officer available; and every appraisal fact.
8. Routes follow four leave categories. Bereavement, maternity and custom types all share "Other leave".

### Workflow

9. The employee can never act on a stage, which rules out self-assessment, response and acknowledgement.
10. "Return" always ends the workflow. It cannot go back to an earlier stage.
11. The actions of an appraisal do not exist: self-assess, evaluate, moderate, respond, plan, record.
12. A stage cannot name who else is told, what information is needed, or who may see its notes.
13. One person can write and publish a workflow. Publishing shows no list of who it affects.
14. The library is a plain list. The Studio opens on two panels.

### Appraisals

15. The route is fixed in code (`appraisal-flow.ts`): nine stages, one query, HR, then General Manager. It uses the older resolver.
16. No appraisal types, second reviewer, moderation, appeal, or saved earlier ratings after a change.

### Duplicated logic

17. Two resolvers: `workflow/lib/route-resolver.ts` (expenses, requisitions, appraisals, leave opened before the switch) and `governance/lib/authority.ts`. Appraisals move in step 6. The others stay until each has a `WorkflowSubject`; removing the old one is outside this program.

## 4. Design decisions

- **Current in one place, past and future in their own.** `positions.reportsToPositionId` stays the current line, because about 50 files read it. A past line goes to a history table when it is replaced. A future line lives in a change set until its day. No fact is stored twice.
- **Transfers and acting keep their process.** `employee_job_changes` already proposes, approves and dates them. Change review shows them beside structure changes.
- **An acting grant is separate from the appointment.** No grant means the acting officer holds the seat and signs nothing. It is a signing authority held by the appointment, so limits, scope, reason, reference, revoking and audit are the existing ones, and its dates are the appointment's. It can be given before the appointment starts.
- **The acting officer stands where the usual holder would.** They are tried when the seat is vacant or its holder is away, before cover and alternates. They never sign the holder's own requests.
- **The employee acts only on employee stages.** A new `SUBJECT` selector is allowed only with self-assess, respond and acknowledge. Approving your own request stays impossible.
- **Going back is a move, not a loop.** Graphs stay without circles. Returning to a stage reopens it and what follows as a new round; earlier decisions stay.
- **Appraisals switch the way leave did.** Make a workflow equal to today's route, compare, then switch. Appraisals in progress finish where they started.
- **No figures are built in.** Every threshold starts empty or copies what is configured.

## 5. Steps

Each is its own release, and each leaves the app working.

| Step | Brief | Contents |
|---|---|---|
| 1 | 11 | Acting authority: scope, limits, who authorised it, expiry; both faults fixed. Appraisals join as a kind of request in step 6, off until given |
| 2 | 3, 4 | Reporting history, change sets, dated activation, before and after, optional second approval |
| 3 | 4 | People → Organisation: Structure, Assignments, Route check and Changes |
| 4 | 7, 8, 12 | Condition groups and facts, a route per leave type, employee stages, going back, new actions, review and impact before publishing |
| 5 | 5, 6 | Three-panel Studio, library by category, phone layout |
| 6 | 9, 10 | Leave: overlap at each stage, exception queue. Appraisals on the engine, types, reviewers, moderation, appeal, follow-up |
| 7 | 13, 14 | Notification choices, deadlines, Needs you, employee progress view |
| 8 | 17, 18 | Load, phone, keyboard and reduced-motion checks; migration and rollback rehearsal |

## 6. Database plan

Additive only. No existing row is updated or deleted.

| Step | Change | Going back |
|---|---|---|
| 1 | No table. `signing_authorities.holderType` also accepts `ACTING` (one check constraint) | Put the old check back; existing rows are untouched |
| 2 | `hr.reporting_line_history` (positions' lines and people's own lines, written by a trigger, so no writer can miss it), `core.org_change_sets`, `core.org_change_items` | Drop the two triggers and their function, then the tables. The steps are at the top of the migration |
| 4 | New `WorkflowStepAction` values; review columns on `approval_policy_versions` | Values stay unused; finish requests that use them first. See "Step 4 as built" |
| 5 | `archivedAt` and `archivedByUserId` on `workflow_templates` | Bring archived workflows back, then drop the columns |
| 6 | Appraisal types, reviewers, rating revisions, appeals | Go back to the earlier process, as with leave |
| 7 | Notification choices per event | Drop the table |

Each migration runs on a throwaway database, then on the anonymised staging copy, before any release. New permissions or default rows must also go into `core.add_organization_defaults`, or new installs miss them.

### Step 2 as built (27 December 2026, live in v0.272.0)

- Only the replaced line is stored. The line in force stays on the position or assignment. History starts on the day the migration runs; nothing earlier is made up, and the chart says so.
- A set of changes is checked as a whole, on its own day, on top of anything already agreed for before then. It takes effect all together or not at all. One that no longer fits stays scheduled, says why, tells the people who agreed it, and is tried again every 15 minutes.
- The second approval is off by default, so today's behaviour is kept. It covers positions' lines. One person's own line, set from their approval path, still changes at once.
- Live routing never reads planned or past lines. Only the chart, the route check for another day and the job-change preview do.
- Not covered: who held each position on another day. The chart shows today's holders and says so.

### Step 3 as built (27 December 2026, live in v0.272.0)

- No table, permission or setting was added. The four views of the brief are tabs of the one Organisation page: Chart with Departments and positions, Assignments, Route check, and Changes.
- Bulk changes have no write path of their own. They become lines in a step 2 draft, so circles, clashes, the first day and the second approval are all checked there. Tried together with what the draft already holds.
- A bulk change moves positions. A person with their own line or rule keeps it, and the review names them.
- "Since" comes from the recorded history. An older line shows "Before" the day history began; no date is guessed.
- The route check uses the same resolver as live requests. It now also explains the workflow rule, each condition and who is next when nobody answers. The Studio's own simulation shows the same.
- Two faults in earlier previews were fixed, on the leave form, the reviews of a change and the checks of leave routes. A stage signed by "anyone with a permission" looked as if nobody could sign it, and "the employee signs for others" was always taken as no. Live requests were not affected.
- Not covered: appraisals, which join the engine in step 6. Leave facts such as colleagues away are entered by hand, not looked up.

### Step 4 as built (27 December 2026, live in v0.272.0)

- **Conditions.** Adds "between", "is one of" and "is not one of", and brackets that are judged on their own. New facts: leave type, days away in a row, days of this type taken this leave year or over a number of months, balance before and after, department, position, whether the leave rules ask for a document, and whether the usual officer can sign. Every figure starts empty, and an unfinished condition cannot be published.
- **Order of evaluation.** Every way whose condition is true is taken. "Otherwise" is taken only when none is, and it is required wherever every way has a condition. Facts are worked out when the request is sent and kept with it, so the same request always takes the same way.
- **Leave types.** Each has its own code (`leave.type.<id>`) under its category. One without a rule follows its category, then "all leave", so today's rules give today's routes. Nothing is stored until someone sets a rule. Deleting a leave type ends the rules that named it.
- **The employee's own stages.** Self-assess, respond and acknowledge only. They cannot approve, reject, return or be given an approval by hand. Those stages never move to someone else.
- **Going back.** A stage lists the earlier stages it may send a request back to. That stage and what follows run again; earlier signatures stay on the record and do not count for the new round.
- **More on a stage.** It can ask for a note or a document (leave only), keep its notes private, and tell others without giving them a part. A rejection or a return always gives the employee its reason.
- **"Notify" stages.** The officer shown on them was never used: only the employee was told. The screen now says so, and others can be added.
- **Before publishing.** Shows whose leave route changes, who would be put on hold, and how many open requests keep their version. The same is kept with the version.
- **A second person.** Off by default (Approval policy). When on, nothing is published until someone else who may publish approves it. Whoever created, last changed or sent it cannot, unless nobody else can, and the record then says so. It is waiting work under Needs you. It covers versions of a workflow, not the rules that say who uses it.
- **Going back to v0.267.0 or an earlier step.** Older code cannot read the new parts. First publish versions without them, finish the requests using them, and take back any version being checked.
- Not covered: appraisal facts (type, rating, disagreement), which come with step 6 because nothing supplies them yet. The appraisal actions can be chosen now but only do ordinary signing until then. Who would change is worked out for leave, on a usual five-day request; other kinds of request are named only.

### Step 5 as built (27 December 2026, live in v0.272.0)

- **Three panels.** Library, drawing and settings sit side by side where the Studio itself has about 960 pixels. With less room the library opens from its button. The library can be hidden, and stays hidden while moving between workflows.
- **Library.** Workflows are filed under Leave, Appraisals or Other requests by what they are used for. Until a workflow is used, the category chosen for it counts. The category never decides how a request is handled. It can be searched and shown by published, draft or archived.
- **Kinds of request.** Each category lists every kind, including each leave type, with the workflow it uses and why. Kinds the engine does not run yet (appraisals, overtime, assets, procurement, finance) say so.
- **Archive.** Ends the workflow's rules and keeps its versions and draft. It is refused while anyone would be left without a leave workflow, or a version is waiting. Bringing it back does not bring its rules back, so nobody is moved to it by surprise.
- **Copy.** Copies the stages into a new draft that nobody uses.
- **Ways out.** The drawing shows the ways back and when a stage moves on. The settings list everything that can happen at a stage.
- **The Quick list is gone.** It repeated the fields beside it. Quick, Custom and Advanced now decide how much the settings show; every level has the drawing.
- **Phone.** The route is a list in order, with its conditions in words. A step opens its settings in place. The drawing is not used.
- **Going back.** Bring archived workflows back, then drop the two columns.
- Not covered: appraisal types as separate kinds, which come with step 6.

### Step 6 as built (27 December 2026, live in v0.272.0)

- **Leave overlap.** The officer at every stage of a leave request, a change to leave or an absence notice sees who in the department is away now or on those days, and the staffing it leaves. Names follow the Who's Out visibility setting.
- **Exception queue** (Organisation → Exceptions). Requests nobody can sign, ones to check after the organisation changed, and late ones with nobody else to ask. Each shows only to people who manage that kind of request, and never to the person it is about. They can name an officer, with a reason, or check again.
- **Appraisals can use a workflow.** Off until someone switches it, in Approval policy: make a workflow from today's route, compare, switch. New rounds then use it. Appraisals in progress finish where they started, and there is a way back.
- **Kinds.** Annual, probation, contract and follow-up can each have a workflow; without one they use the general one. A probation or contract appraisal changes nothing about the person's employment.
- **Stages.** Self-assessment, evaluation, more reviewers, final ratings, the employee's answer, a second look only when they disagree, signatures, HR, a final officer, and a plan with a follow-up. Templates, questions and scoring stay in Appraisals.
- **Rating blind.** Nobody sees another's ratings until they have submitted their own. The employee never sees other reviewers' names, ratings or notes, in the page, the print or the history.
- **The supervisor stays the same** for every stage of one appraisal. An evaluation waits for a supervisor who is on leave, instead of moving to someone who does not know the work. HR can change them, with a reason; a new one starts from nothing.
- **Disagreement.** Signing is not agreeing. The ratings the employee disagreed with, their words and the answer are kept as an earlier version. Sending back also keeps a version, and both sign again. An appraisal can be sent back but not rejected.
- **Appeal.** Open for the days set on the template, once, and only when appeals have their own workflow. Nobody who took part can decide it. Upholding needs a changed rating, and the finished appraisal is kept.
- **Acting officers** can evaluate only when given authority for appraisals.
- **Going back.** Switch appraisals to the earlier process and let the open ones finish. Then the new tables and columns can be dropped.
- Not covered: choosing a template by role, scales other than 1 to 5, attached files as evidence, and follow-ups on the shared calendar (they are reminded three days before).

### Step 7 as built (27 December 2026, live in v0.272.0)

- **Which notices are sent.** Approval policy → Notices sets each one for the app and for email. New work, final decisions, "nobody can sign" and "signing cover needed" always show in the app, because work would stop without them.
- **Personal choices now count.** Workflow notices used to ignore each person's notification preferences. They now follow them. Two were added: Appraisals, and Your own requests.
- **New notices.** A deadline coming up, a request that moved to someone else, temporary signing authority starting or about to end, and an appraisal dispute (HR is told that there is one, not what was said).
- **No flooding.** Several reminders for one person go out as one. A deadline warning goes once. The number of reminders can be limited; there is no limit until someone sets one.
- **Needs you.** Home and the inbox also show leave returned to you, requests nobody can sign (one line however many), appraisal follow-ups, and your own appraisal when it waits for you.
- **Progress for the employee.** Their own leave and appraisal pages say where it is, with whom, the steps done, what they must do, papers still owed, comments they may read, the outcome and when they signed. Private reviewers stay hidden.
- **Going back.** Nothing in the database changes. Older code ignores the new setting.
- Not covered: notice wording cannot be edited, and permanent signing authorities do not warn before they end.

### Step 8 as checked (27 December 2026, live in v0.272.0)

- **Load.** 1,000 fictional people and 200 open requests: a waiting list 2 ms, starting a request 45 ms, signing 54 ms, the new lists 3 to 4 ms, reminders 21 ms, the 15-minute recheck 7.9 s. Figures are in `docs/governance/ASSESSMENTS.md`.
- **Migrations.** Run on a copy of the anonymised staging data. Every row of all 288 existing tables is the same before and after. Seven new tables, all empty.
- **Routes.** 11,088 combinations of person, kind of leave, length and one person away give the same officers with v0.271.0 and this version.
- **Going back.** The v0.271.0 code was run on the upgraded database and gave the same routes. Restoring a backup was not needed.
- **Phone, keyboard, less motion.** Browser tests cover the pages at 390 pixels, a setting and a workflow stage changed by keyboard alone, and nothing moving for someone who asked for less motion.
- Not covered: a screen reader used by a person.

## 7. Risks

- **Live leave.** Steps 1 and 4 touch code that routes production leave. The compare tool must show every route unchanged before release.
- **Merged with v0.271.0.** The five migrations were given later dates, `20270404090000` to `20270408090000`, in the same order. The new private leave names are also kept out of the overlap list and of notices to people who are only told.
- **Shared staging and memory.** One session at a time on staging; no type check or test run beside it.
- **Facts are fixed when a request is sent.** That keeps routing repeatable. Officer availability is the exception and is always read fresh.
