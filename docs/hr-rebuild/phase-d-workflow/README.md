# Phase D step 1 — Workflow engine, leave first

Branch `claude/phase-d-workflow-leave-94c7ec` (cut from `release/v0.10.0`). Scope from IMPLEMENTATION-ROADMAP §2.1. **Not released.** Staging runs this build (`turhc-connect-app:wf-phase-d`; the previous staging image is kept as `turhc-connect-app:staging-pre-phase-d`).

## What it does

**One approval engine** (`src/modules/workflow/`), with leave as its first consumer.

| Capability | How |
|---|---|
| Single and multi-level steps | Definitions with ordered steps; each step approves or acknowledges |
| Routing order | **Person override → position chain → department head → HR**, per step (`lib/route-resolver.ts`) |
| Position chain | Same rules as today's leave router: assignment reports-to override first, walk up past vacant / unusable / governance seats, acting holders first |
| Alternate approvers and dated delegation | `core.workflow_delegations`: a *delegation* hands approvals over between two dates; an *alternate* steps in only while the approver is away (approved leave covering today, or `ON_LEAVE`) |
| Reminders, then escalation | Background job `workflow-reminders-escalation`, **off by default** (`workflow.engine` setting). Escalation moves the step one usable seat up, else to HR, updating the leave step and the engine task together, with an audit event |
| Return for correction | New action on the current step. Request → `RETURNED`, reserved days released (same ledger movement as withdrawal), employee gets **Correct and resubmit**; the correction is a new request linked to the returned one |
| Comments and history | `core.workflow_events` (append-only); shown on the leave record to the people who can already see it |
| Self-approval blocked | The subject is never routed, never a delegate, and blocked from acting (`lib/actor-authority.ts`) |
| Audited overrides | Existing pattern reused: `leave.manage` + written reason, separate `OVERRIDE` audit event; override flag and reason also on the engine task |
| Board members | Never routed (chain skips Board-held seats as well as governance seats); Board subjects refused |

Pay-run and ACH approvals are **not** moved; their two-person checks are unchanged.

## Side by side with today's routing

- **Default `SHADOW`**: today's leave routing decides, exactly as before. At submit the engine resolves its own route for the same policy, stores it as a `SHADOW` instance with a comparison (`agreesWithLegacy`), and every legacy decision (approve, reject, acknowledge, return, withdraw, cancel) is mirrored onto the engine tasks. Shadow writes are best-effort and can never block or alter a leave decision.
- **`AUTHORITATIVE`** (Settings → Leave approval routing; needs `leave.manage` and a fresh two-step verification; confirm dialog; audited): new requests' step rows are created from the engine route, later steps are resolved by the engine, and dated delegates / alternates can act. Requests already in flight keep their route.
- **No duplicate decisions**: the decision is recorded once, on the existing leave step rows, by the existing actions (status-guarded `updateMany`, advisory locks). Engine tasks mirror it.
- **Balances**: every balance movement still happens in the existing leave actions. Return for correction releases the reservation with the same ledger entries as withdrawal (`REQUEST_RELEASED`, plus vacation slice).

### Leave profiles → engine definitions (additive)

Each policy source × category becomes one immutable, content-addressed `core.workflow_definitions` row (+ steps): the org `leave.workflow` category pipelines and every `LeaveWorkflowProfile`. Changing a profile produces a new definition row; the profile and setting rows are only read. Definitions are created on first use, by the agreement script with `--sync-definitions`, and when the engine is made authoritative.

## Agreement report (old vs new)

Script: `scripts/workflow/leave-route-agreement.ts` (read-only unless `--sync-definitions`). It compares:

1. **Every existing leave request** — its legacy step rows vs the engine's resolution of the request's frozen policy.
2. **Every employee × leave category** — exactly what submit would do today, legacy resolver vs engine.
3. **Board** — no engine route names a Board member; Board subjects refused.
4. **Balances** — per request, the open reservation on the ledger matches the request's state; per balance, `reserved` equals the open reservations.

**Run on a fresh copy of staging** (staging = the newest production backup, restored and anonymised by `refresh-staging.sh`, plus every request the staging E2E created). Full output: [`agreement/agreement.md`](agreement/agreement.md), [`agreement/agreement.json`](agreement/agreement.json).

| Section | Compared | Identical | Explained differences | Unexplained |
|---|---|---|---|---|
| Historic and test requests | 7 | 7 | 0 | **0** |
| Employee × category matrix (11 HR-managed employees × 4 categories) | 44 | 40 | 4 | **0** |

- **Historic requests:** production had **no leave requests** in the backup used (the first request on staging, `LR-20261201-0001`, was created by the earlier staging E2E right after the refresh). All 7 requests on staging — pending, returned, corrected and approved — agree step for step.
- **The 4 explained differences** are the General Manager (employee 15) × 4 categories: the GM reports only to the Board, so today's router refuses to route ("No available leave authorizer was found above General Manager"); the engine routes to HR (routing-order fallback). See *Decisions for the owner*.
- **Board:** 8 Board members checked — the engine refuses them and never names a Board member on any route.
- **Balances:** 65 balances and every request's ledger checked — open reservations match each request's state (returned and withdrawn requests hold nothing; approved ones moved to taken), and each balance's `reserved` equals its open reservations. **0 findings.**
- **Stored shadow instances:** 6 created by the staging E2E, 6 agreeing.
- **Definitions converted:** org pipelines → 4 definitions (no named profiles exist yet), inserted into the copy only.

The same report on the dev copy, after switching it to `AUTHORITATIVE` and adding a live delegation, classifies every difference as `DELEGATION` (explained) and still finds 0 unexplained, 0 Board and 0 balance findings — the classifier separates intended engine behaviour from real disagreement. Note: historic rows are compared against *today's* organisation, so a delegation active today shows up on old requests too (labelled `DELEGATION`).

## Wizard double-submit (`/me/leave/new`) — real, fixed

Cause: the footer showed **Continue** (`type="button"`) on steps 1–6 and **Submit request** (`type="submit"`) on the review step, in the same place in the React tree. Clicking Continue on the *Authorization* step set the step to *review*; React reused the same `<button>` element and switched its `type` to `submit` while the click was still being handled, so the browser submitted the form — the request was created before anyone clicked Submit. (The old staging E2E even tolerated this with a conditional click.)

Fix (`leave-request-form.tsx`): distinct `key`s so the two buttons are never the same DOM element, and an `onSubmit` guard that only lets the explicit Submit button on the review step submit (Enter in a field no longer submits). Both E2E specs now assert the URL is still `/leave/new` after reaching review and only submit on the explicit click.

## UI

- **Leave record → Route**: whole route including steps not reached yet, who each step is with and why (reporting line, person override, department head, HR fallback, delegated by…, escalated, override), decisions with comments, then History. HR also sees the shadow comparison line.
- **Leave approvals** (`/people/leave/approvals`, linked from the leave workspace): one DataTable — *Waiting on me* (assigned, delegated to me, or my HR pool; never my own requests) and, for `leave.manage`, *All waiting*; waiting time with an overdue marker; *Delegate my approvals* drawer.
- **Settings → Leave approval routing** (`/people/leave/workflow/routing`): engine mode, reminders / escalation, delegations and alternates, person approver overrides (Drawer forms, ConfirmDialog to end).

Built with the shared PageHeader / CollectionTemplate / DataTable / Drawer / ConfirmDialog / Badge status tokens; token lint passes.

## Migration (additive only)

`prisma/migrations/20261202090000_workflow_engine/migration.sql`

- `CREATE TYPE` × 7 (`core.Workflow*` enums)
- `ALTER TYPE hr."LeaveRequestStatus" ADD VALUE 'RETURNED'`
- `CREATE TABLE` × 7: `core.workflow_definitions`, `workflow_definition_steps`, `workflow_instances`, `workflow_tasks`, `workflow_events`, `workflow_delegations`, `workflow_approver_overrides` (+ indexes, FKs to `core.organizations` and between the new tables)
- `INSERT … ON CONFLICT DO NOTHING`: one `core.domain_settings` row `workflow.engine` per organisation (`SHADOW`, reminders and escalation off)

**Proof that no existing row changed** (per-row md5 of every pre-existing table in `core`, `hr`, `payroll`, `notifications`, `audit`, `assets`, taken before and after `prisma migrate deploy`):

| Database | Existing rows checked | Changed | Deleted | Inserted |
|---|---|---|---|---|
| Dev copy of staging | 5,731 | 0 | 0 | 1 (`core.domain_settings`: `workflow.engine`) |
| Staging (`hr-staging`, applied by the app entrypoint on deploy) | 5,729 | 0 | 0 | 1 (`core.domain_settings`: `workflow.engine`) |

**Rollback note:** once a request has been *returned* (`RETURNED`), an older image cannot read it (its Prisma client does not know the enum value). Roll back only before any request is returned, or roll forward.

Other scripts: `scripts/workflow/leave-route-agreement.ts` (report), `scripts/workflow/run-workflow-reminders.ts` (one pass of the reminder / escalation job).

Tools: `scripts/workflow/row-fingerprint.sh` (per-row md5 of every pre-existing table) and `row-fingerprint-diff.sh` (inserted / changed / deleted per table; exits 1 on any change or deletion).

## Tests

| Check | Result |
|---|---|
| Unit tests (`vitest run`) | **1,669 passed** (265 files), incl. 40 new engine tests: routing order and fallbacks, legacy parity, Board exclusion, self-approval, delegation / alternates, escalation target, actor authority, reminder planner, settings, definition conversion, route comparison; token lint passes |
| Typecheck (`tsc --noEmit`) | passes |
| Lint (`eslint .`) | **0 errors** (42 warnings, all pre-existing; none in changed files) |
| Staging E2E (`deploy/staging/run-e2e.sh --baseline`) | **15 / 15 passed**, incl. the new write path `e2e/staging-workflow.spec.ts`: employee submits (asserts nothing is created before *Submit request*) → approver sees it in the queue and **returns** it → employee **corrects and resubmits** (linked) → approver **approves** → HR confirms → approved, two-step route, history |
| Authoritative mode (dev copy only) | Route-time delegation (step goes straight to the delegate, "For Avery Stone"), act-time delegation ("Approved · Sam Lee for Avery Stone", `delegatedFromUserId` in the audit event), escalation (job moved a stale step one seat up; leave step, engine task, `ESCALATED` event and `ESCALATE` audit together), reminders (one per interval) |

`run-e2e.sh` now also finds the employee's reporting-line approver and an HR user (`leave.manage`) for the workflow spec.

**Pre-existing, not fixed here:** after any leave decision the page takes ~20 s to refresh, although the server action answers in ~100 ms (seen with the existing *Approve* too). The page appears to update only on the 20 s notification poll. The E2E waits up to 45 s for this.

## Screenshots

Staging (anonymised data), from the E2E run:

| | |
|---|---|
| [Route — approved, two steps, history, shadow check](screens/01-leave-route-approved.jpg) | [Route — returned for correction, linked resubmission](screens/02-leave-route-returned.jpg) |
| [Route — after the manager step](screens/03-leave-route-after-manager.jpg) | [Approvals queue — approver](screens/04-approvals-queue-approver.jpg) |
| [Approvals queue — HR, all waiting](screens/05-approvals-queue-hr-all.jpg) | [Settings → Leave approval routing](screens/06-routing-settings.jpg) |
| [Authoritative mode (dev copy): delegate approved for the approver](screens/07-authoritative-delegate-timeline.jpg) | [Authoritative mode: delegate's queue](screens/08-authoritative-delegate-queue.jpg) |

## Decisions for the owner

- **General Manager's leave.** The GM reports only to the Board. Today's router refuses to route GM leave ("no available leave authorizer"); the engine, following the agreed order, falls back to **HR**. If HR approving the GM is not wanted, add a person approver override for the GM (Settings → Leave approval routing) before switching the engine on.
- **HR rights shortcut (existing rule, unchanged).** When whoever decides the first step also holds `leave.manage`, today's leave rules finalise the request in that one decision (the HR step is marked not needed). That now also applies when that person is a delegate. Say if delegates should not inherit it.
- **When to switch on.** Leave the engine in shadow until real requests have run through it and the report shows no unexplained differences, then switch it on in Settings (two-step verification required). Switching back is one click; requests in flight keep their route.

## What remains (later Phase D steps)

- Employee profile-change requests with approval (O4) and the bank-change cool-off (O12) as engine consumers.
- Hierarchy extras: dotted-line reporting, acting appointments as first-class records, department parent tree (person-level approver overrides exist now as the engine's first routing rule).
- Probation outcome flow (O5) and contract renewal board (O8).
- Onboarding / offboarding tasks; feeding engine tasks into the unified inbox (Phase F).
- Definitions editor in the UI (today definitions are converted from leave profiles); per-step reminder / escalation timers are stored but only settable in data.
- Comment threads on a request beyond decision comments (`COMMENTED` events are supported by the model; no UI yet).
