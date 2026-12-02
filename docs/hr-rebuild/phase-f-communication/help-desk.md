# Phase F step 4 — Help desk (HR, Accounts, Assets)

> **Round 5 (Dec 2026):** Help & requests and the Help desk now live in **Messages**, one list with direct messages. Old `/help` and `/desk` links redirect. For where each feature moved, see [unified/README.md](unified/README.md).

Branch `claude/phase-f-help-desk-c68eff`, cut from the v0.11.0 deployment commit, with `release/v0.11.0` merged in (tip `0a3e753`: HTTPS v0.11.1, Basic information rows, host-guard build limits), then `release/v0.12.0` (tip `6885fc0`) for the v0.12.2 delete / withdraw work. Scope from IMPLEMENTATION-ROADMAP Phase F order 5 (Q13) and the approved mock-up (screen 10 *Service desk ticket, split view*). **Not released**; target v0.12.0 after staging verification and owner approval.

Staff message HR, Accounts and Assets through **tracked tickets**: confidential to their participants, with response-time targets, in the unified inbox.

## Staff side

- **Entry points** (hidden for Board members, who are payroll-only): sidebar **Help & requests** (`/help`), a **Need help?** card on the dashboard and on My Profile with *HR / Accounts / Assets* buttons, and the command palette.
- **New request** (`/help/new`): choose the desk, then a category, then subject and message. Each category shows its targets ("First reply within 1 working day · resolved within 3"). No attach button (attachments wait for malware scanning); the form asks people not to type bank or ID numbers.

  | Desk | Categories |
  |---|---|
  | HR | Letters & certificates · Personal details · Leave question · Policy or other HR question · **Confidential: grievance or workplace concern** · **Confidential: health** |
  | Accounts | Payroll or payslip query · Deductions: NIS, PAYE, Health Surcharge · Reimbursement or other Accounts question |
  | Assets | Problem with equipment · Request equipment · Return or hand over equipment |

- **My requests** (`/help`, DataTable): reference (`HR-2026-0001`, per desk and year), status in the requester's words (*Sent*, *In progress*, *Waiting for your reply*, *Resolved · please confirm*, *Closed*), response-time bar, unread dot.
- **Request page** (`/help/[id]`): the conversation (desk replies only — never internal notes), reply box while open; once resolved, **Confirm resolved** or **Reopen** (Drawer, asks what is still needed).

### Taking a request back (v0.12.2, owner request 2 Dec 2026)

- **Delete request**, only while nobody on the desk has replied or acted: no desk reply, no internal note, no assignment / priority / status change by a desk member, still *Sent*. The automatic assignment of a confidential ticket at creation does not count. Offered on **My requests** (row button) and on the request page, behind a ConfirmDialog ("Nobody has replied yet; it will be removed completely").
  - Removes the ticket with its messages and read marks (cascade), the related **bell notifications** (so desk members are left with no dead links), any help-desk **email still pending** in the outbox (cancelled, not deleted), and the inbox read state for it.
  - **Audit (`DELETE`) is metadata only:** ticket id, number, desk, category (`CONFIDENTIAL` for confidential ones), requester id, time, and how many notifications or emails were removed. Never the subject or any text, for any ticket.
  - **The server re-checks** under a row lock (`SELECT … FOR UPDATE`), so a desk reply landing at the same moment wins. A stale Delete button is refused with "The desk has already replied or acted on this request, so it can no longer be deleted. You can withdraw it instead."
- **Withdraw request**, once the desk has engaged, while not *Resolved* or *Closed*: a Drawer with an optional reason. The request closes (`closeReason = WITHDRAWN`); the reason is kept as the requester's last message, followed by the line "Withdrawn by {name} — no longer needed". The thread stays, read-only. The status shows **Withdrawn** everywhere (request page, desk list and detail, inbox).
  - Notifies the assignee, or the desk team if unassigned: "{number} withdrawn — no longer needed". For confidential tickets, only the assigned handler is told, with no details.
  - Audit (`WITHDRAW`): metadata only, plus whether a reason was given.
- Only the requester sees either action; desk members never do. Board members can't open tickets, so there is nothing to take back.

## Desk side (`/desk`, split view as in the mock-up)

- **Desk switcher** (HR / Accounts / Assets — only the desks you work) and tabs **Open · n / Assigned to me · n / Waiting on staff · n / Resolved**. Rows show reference, requester, assignee, response-time bar, unread dot; confidential rows show a lock and **Restricted**.
- **Detail** (record v2 `SectionCard`s): conversation; composer with **Reply** (the requester sees it; optional *Wait for {name}'s answer* → *Waiting on staff*) or **Internal note** (amber, "internal note · HR only", never sent to the requester — filtered in the query, not hidden in the browser).
- **Response time** card: resolution bar (working days used, "6 h left", amber from 75 %, red "Overdue by …"), and the first-reply target ("Replied in 22 min · on time").
- **Details**: requester, category, **assignee** and **priority** (Low / Normal / High / Urgent; change saves straight away). Replying to a pool ticket takes it.
- **Close request**: **Mark resolved** (ConfirmDialog) → the requester confirms, or it **auto-closes after N days** (background job `helpdesk-auto-close`; N from settings, default 3).
- **Suggested action** (Letters & certificates, for people with `people.manage`): **Generate letter** opens the existing correspondence-from-template page for the requester (`/people/employees/[id]/documents/new?templateId=…`), pre-filled from their record.
- Phones: list → detail with *Back to the desk*.

### Settings (`/desk/settings`, `desk.settings`)

Stored in one `core.domain_settings` row `helpdesk.settings`, created on first save (absent = built-in targets, 3-day auto-close):

- **First-reply and resolution targets per category**, in working days (Mon–Fri, organisation holidays excluded, Trinidad clock). New targets apply to new requests; open ones keep the targets they started with (stored on the ticket).
- **Auto-close** days after resolution (1–30).
- **Confidential lead and backup** (Q13). Only people holding `desk.confidential` can be named. Empty = everyone holding it.

## Confidential categories

- **Routed only to a confidential handler**: the requester chooses the **HR lead** or the **backup** (so a concern that involves one of them goes to the other). Without a choice, the lead — or their delegate under the workflow engine, if that delegate is also a confidential handler. The requester's explicit choice is never re-routed by a delegation.
- **Visible only to the requester and the assigned handler.** Not to the rest of the HR desk, not to the other confidential handler, not to administrators. `desk.confidential` is granted to **HR Officer only**; **System Administrator does not get it** (an explicit exception to "SYSTEM_ADMINISTRATOR holds every permission", per roadmap §2.2 "no automatic admin access"). Holding the permission is not enough on its own when a lead/backup is named.
- **Never in shared queues or counts**: desk queries include confidential tickets only for their assignee; tab counts are computed from what the viewer can see.
- **Never in digests or reports**: the daily digest has no help-desk lines; there are no help-desk reports yet.
- **Audit: metadata only, for every ticket**: number, desk, category (`CONFIDENTIAL` for confidential ones), status, assignee id, message length. Never the subject or any message text (unit test scans the service).
- **Notifications**: confidential ones say "New confidential request assigned to you" with no subject; emails say "Sign in to read it". For other tickets, emails carry the reference and category, never the message.

## Integration

- **Unified inbox**: new type **Help desk**. Requester: *Waiting on others* while it is with the desk; **To do** when the desk waits on them (a question, or "confirm resolved"); *Done* when closed. Desk handlers: **To do** for unassigned and assigned-to-me open tickets; *Waiting on others* when waiting on the requester. The inbox detail pane shows the full ticket with its actions. Unread = activity since you last opened it (a new reply makes it unread again), so the sidebar badge counts new replies.
- **Notifications** (`notifyWithPreferences`, new preference type **Help desk**, in-app and email, default on): new request → desk team; reply → requester or assignee; assignment, reopen. Email goes to the existing outbox only (production SMTP is off; staging has none).
- **Workflow engine**: assignment uses the engine's **dated delegations and away alternates** (`core.workflow_delegations`, for every workflow or the `helpdesk` key) — the same one-hop rules as leave routing. Assigning to someone who has delegated assigns their delegate ("Assigned to X (delegated by Y)"). Tickets do not create engine instances: a ticket is a conversation, not an approval chain, and confidential content must stay out of the shared `workflow_events` log.

## Permissions

New permissions (`desk.*`), granted **additively** to catalogue roles (matched by deterministic id):

| Permission | Granted to |
|---|---|
| `desk.hr.handle` | HR Officer, SYSTEM_ADMINISTRATOR |
| `desk.accounts.handle` | Payroll / Accounts Officer, SYSTEM_ADMINISTRATOR |
| `desk.assets.handle` | Asset Officer, SYSTEM_ADMINISTRATOR |
| `desk.confidential` | **HR Officer only** |
| `desk.settings` | Administrator, Super Administrator, SYSTEM_ADMINISTRATOR |

Raising a request needs no permission (any active, non-Board account). Board members: entry points hidden, pages say the desk is not for them, and the server refuses their requests. Legacy roles keep their frozen grants.

## Data and migration (additive only)

`prisma/migrations/20261204090000_communication_help_desk/migration.sql`

- `CREATE TYPE` × 4: `core."HelpDeskDesk"`, `"HelpDeskTicketStatus"`, `"HelpDeskPriority"`, `"HelpDeskMessageKind"`
- `CREATE TABLE` × 3: `core.help_desk_tickets`, `core.help_desk_messages` (requests, replies, internal notes, events), `core.help_desk_ticket_reads` (+ indexes; foreign keys only between these new tables)
- **No `ALTER` of any existing table.** `INSERT … ON CONFLICT DO NOTHING`: 5 permissions and their grants.
- `role-catalogue-grants.test.ts` checks the grants match the catalogue, that `desk.confidential` never reaches administrators, that legacy roles are untouched, and that the SQL has no `UPDATE` / `DELETE` / `DROP` / `ALTER TYPE` and only alters tables it creates.

**Proof that no existing row changed** (`scripts/workflow/row-fingerprint.sh` before and after `prisma migrate deploy`; `row-fingerprint-diff.sh` exits 1 on any change or deletion):

| Database | Existing rows checked | Changed | Deleted | Inserted |
|---|---|---|---|---|
| Dev copy of staging (scratch Postgres, restored from `hr-staging`, 1 Dec 2026) | 5,794 | 0 | 0 | 5 `core.permissions`, 10 `core.role_permissions` |
| Staging (`hr-staging`, fresh anonymised copy, applied by the app entrypoint on deploy) | — | — | — | the same 10 grants (checked after deploy) |

The 10 grants: `desk.hr.handle` + `desk.confidential` (HR Officer), `desk.accounts.handle` (Payroll / Accounts Officer), `desk.assets.handle` (Asset Officer), `desk.settings` (Administrator, Super Administrator), and `desk.hr/accounts/assets.handle` + `desk.settings` on SYSTEM_ADMINISTRATOR. After migrating, `desk.confidential` is held by **HR_OFFICER only**. `prisma migrate diff` (migrated database vs `schema.prisma`) is empty.

**Rollback:** the old image ignores the new tables and permissions; rolling back needs no data change.

## Tests

| Check | Result |
|---|---|
| Unit tests (`vitest run`) | **1,744 passed** (274 files, after merging `release/v0.11.0`), incl. new: catalogue, settings parsing, working days on the Trinidad clock with holidays, target progress / overdue, numbering, **who sees a ticket** (confidential: requester + assignee only; not the desk, the other handler or administrators), assignment (requester's choice never re-routed by a delegation; lead's engine delegate), status flow, auto-close, desk tabs and inbox placement; a privacy scan (audit metadata never includes subject or text; requesters never get notes; confidential notifications carry no subject; shared queues exclude confidential); migration tests in `role-catalogue-grants.test.ts`; token lint and the permission-catalogue scan pass |
| Typecheck (`tsc --noEmit`) | passes (the Docker `next build` typechecks too) |
| Lint (`eslint .`) | **0 errors**; 43 warnings, the same count as the branch base, none in changed files |
| Staging E2E (`deploy/staging/run-e2e.sh --baseline`) | **32 / 32 passed** in one run on the merged build (2 Dec 2026, 01:18 UTC, fresh anonymised copy): help desk 9, communication 8, critical 6, workflow 5, write 2, baseline 2. The same 32 also passed before the merge (00:04 UTC). |
| v0.12.2 delete / withdraw (2 Dec 2026, 02:12 UTC, merged with `release/v0.12.0`, fresh anonymised copy) | Unit tests **1,794 passed** (279 files), incl. `help-desk-removal.test.ts`: what counts as the desk engaging (reply, internal note, desk-authored event, status; not the automatic confidential assignment), delete vs withdraw for the requester only, never from *Resolved* / *Closed*. Typecheck passes; lint 0 errors (43 warnings, unchanged). Staging E2E: **all 12 help-desk tests passed**, incl. 3 new: **delete** before any reply → back on My requests with a notice → gone from My requests, the request page, both inboxes and every desk tab, and *Request not found* by direct link; **refused** — a page still showing Delete, HR replies, the click is refused by the server and the request stays, and Delete is no longer offered (page and list), Withdraw is; **withdraw** with a reason → *Withdrawn*, read-only, and the HR Officer sees it under *Resolved* as **Withdrawn** with the reason and the "Withdrawn by …" line. 41 of 43 passed overall. One failure is outside the help desk: `staging-communication.spec.ts` "a never-published draft can be deleted" (from `release/v0.12.0`, commit `6885fc0`) expects HTTP 404, but `/announcements/[id]` has a `loading.tsx` above it, so Next streams before `notFound()` and answers 200 with the not-found page. That test then stops its file, so the next one did not run. |
| Image build | Through `~/.local/lib/host-guard/safe-build.sh` (capped builder, 8 GiB hard limit, 4 `next build` workers): OK in 223 s, lowest available memory 7.3 GiB, 0 OOM kills |

New spec `e2e/staging-helpdesk.spec.ts` (write paths): employee opens an HR *Letters & certificates* request (no attach button) → it is in their inbox under *Waiting on others* → the HR Officer replies, then adds an **internal note** (amber, "internal note · HR only"; replying assigns it to them) → the employee sees the reply and **not the note** (not in the page HTML either) and answers → HR **marks it resolved** (confirm dialog) → the employee finds it in **To do** with the unread badge, sees *Resolved · please confirm* and *Reopen*, and **confirms** → *Closed*. Phone: My requests, ticket, desk list → detail → back. **Confidential:** employee opens a grievance for the HR lead (handler choice shown) → the HR Officer sees it under *Assigned to me* marked **Restricted** → the administrator, who works the HR desk, does **not** see it in any desk tab, by direct link (`/desk?ticket=…` and `/help/…` both say *Request not found*), or in any inbox tab.

`run-e2e.sh` now also finds an HR desk handler with the confidential permission (`E2E_DESK_HR_EMAIL`).

Also fixed in passing: `e2e/staging-write.spec.ts` looked for "20 Sept 2027" while the app shows "20 Sep 2027" (the Playwright image's Node prints "Sept" for `en-GB`); it now accepts both. App behaviour unchanged. One run also hit a transient `ERR_TOO_MANY_RETRIES` on the ACH page; it passed on re-run.

## Screenshots

Staging (anonymised data), from the E2E run on the merged build:

| | |
|---|---|
| [Desk split view: reply, internal note, response time, details, suggested letter (desktop)](screens/help-desk/01-desk-split-desktop.jpg) | [Confidential request, assigned handler's view (desktop)](screens/help-desk/02-confidential-handler-desktop.jpg) |
| [My requests (desktop)](screens/help-desk/03-employee-my-requests-desktop.jpg) | [Employee: resolved, confirm or reopen (desktop)](screens/help-desk/04-employee-resolved-desktop.jpg) |
| [My requests (phone)](screens/help-desk/05-my-requests-phone.jpg) | [Employee ticket, closed (phone)](screens/help-desk/06-ticket-employee-phone.jpg) |
| [Desk list (phone)](screens/help-desk/07-desk-list-phone.jpg) | [Desk detail with *Back to the desk* (phone)](screens/help-desk/08-desk-detail-phone.jpg) |
| [Withdrawn: employee view (desktop)](screens/help-desk/09-withdrawn-employee-desktop.jpg) | [Withdrawn: desk view, read-only (desktop)](screens/help-desk/10-withdrawn-desk-desktop.jpg) |

Staging runs this build as `turhc-connect-app:phase-f-desk` (selected with `HR_STAGING_IMAGE`; the shared `turhc-connect-app:staging` tag was not changed).

## What's left

- **Attachments, with malware scanning** (roadmap F6). The attach button is hidden; scanning must come first.
- **SLA reports**: first-reply and resolution performance per desk and category, overdue lists (confidential tickets counted only in aggregate, never listed). Not built: no help-desk data appears in any report today.
- **Pausing the clock** while waiting on staff (today the resolution target keeps running).
- **Sidebar count on Help desk** (the mock-up's "4"): desk To do is already in the Inbox badge; a separate desk badge needs a second poller in the sidebar, left out to keep shell edits minimal for the direct-messages merge.
- **Retention** (Q15: tickets 7 years): no purge job yet; nothing is deleted.
- **Canned replies** and **asset links** (pick the asset on an Assets request), and asset requests through the desk (roadmap Phase G).
- **Real-time** updates (polling / refresh today, like the inbox).
