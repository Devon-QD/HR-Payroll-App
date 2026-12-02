# Phase F steps 1–2 — Unified inbox and announcements

Branch `claude/phase-f-inbox-announcements-f80116`, cut from the Phase D workflow branch (`claude/phase-d-workflow-leave-94c7ec`). Scope from IMPLEMENTATION-ROADMAP Phase F (orders 1, 2 and 4) and the approved mock-ups (screen 5 *Inbox*, screen 11 *Announcement editor + acknowledgements*, the dashboard announcement card). **Not released**; lands in v0.11.0 after staging verification.

## 1. Unified inbox (`/inbox`)

> **Moved (round 6):** the Inbox is now the **To do** tab of **Notifications** (`/notifications`); `/inbox` links redirect there. See [notifications/README.md](notifications/README.md).

A split view (list left, detail right; on phones the list, then the detail with *Back to inbox*). Tabs **To do / Waiting on others / Done**, a type filter, unread dots, and an unread count on the sidebar **Inbox** item.

### Where items come from

Items are computed from their sources on each request, so the inbox can never disagree with them. Only the per-person read / done state is stored (`core.inbox_item_states`). The persisted task model for leave is the Phase D engine's `core.workflow_tasks` (plus the legacy leave step rows it mirrors); no second task table was added.

| Type | To do | Waiting on others | Done (60 days) | Actions in the detail pane |
|---|---|---|---|---|
| **Leave** | Steps you can act on now: assigned to you, delegated to you (engine-routed), or your HR pool. Comes from the existing approvals queue, so it works in **SHADOW** (legacy steps) and **AUTHORITATIVE** (engine route, delegates, alternates). Never your own request. | Your own leave still with someone; leave you decided that has a next step | Leave you approved, rejected, acknowledged or returned (legacy steps + engine tasks, so HR-pool and delegate decisions count) | **Approve / Reject / Return for correction / Acknowledge** — the existing leave actions and forms (`decideLeaveRequest`, `acknowledgeLeaveRequest`, `returnLeaveRequest`). Decisions are recorded once, on the leave request. Overrides (someone else's step) are not offered in the inbox; they stay on the leave page with their written reason. |
| **Pay run** | Draft runs ready for review, for approvers (`payroll.pay_runs.approve`, or legacy `payroll.manage` without the preparer marker), not prepared by you | Runs you prepared, waiting for a second person | Runs you approved | Read-only link. Approval stays on the pay-run page: preparer ≠ approver, step-up MFA — unchanged. |
| **Payment (ACH) batch** | Batches pending approval, for batch approvers, not prepared by you | Batches you prepared | Batches you approved | Read-only link; two-person check unchanged |
| **Contract ending / Probation** | The reminders that exist today (same rules as the dashboard's *Needs you*: contracts in the 90-day window, probation ≤ 30 days; Board excluded) | — | Reminders you ticked off | Open contract; **Mark done** / *Move back to To do* (only reminders can be ticked off; approvals leave To do only when someone acts) |
| **Announcement** | Announcements you still have to acknowledge (including "changed — acknowledge again") | — | Announcements you acknowledged | **I have read and understood** |

Not in the inbox yet: bank-detail changes (shown in the mock-up). Help-desk tickets were added in step 4 — see [help-desk.md](help-desk.md).

### Unread count and real time

The sidebar badge is the number of unread *To do* items. It polls every 60 s while the tab is visible, refreshes after every navigation, and the inbox page pushes the exact count after each action. Opening an item marks it read. (Server-sent events are a later step; polling is enough at this size.)

### Notification preferences and daily digest (`/inbox/preferences`)

- Per person, per type (**Leave approvals**, **Pay-run and payment approvals**, **Contract and probation reminders**, **Announcements**): *in the app* and *email*. Default: both on. Applied to everything this phase sends (announcement publication, re-acknowledgement, reminders) and to the digest. Older notification senders (letters, payslips, assets, the existing leave emails) are unchanged for now — the page says so.
- **Daily digest email:** a count of what waits on you (leave to decide, pay runs, payment batches, announcements to acknowledge), once per Trinidad day at the organisation's hour, only when something is waiting. **Off by default twice over:** the organisation switch (`notifications.digest`, Settings for administrators on the same page; no setting row exists until someone switches it on) *and* each person's opt-in. Background job `inbox-daily-digest`. Emails go to the existing outbox; staging has no SMTP and its jobs are off, so nothing is sent from staging.

## 2. Announcements (`/announcements`)

### Editor (HR / Administrator)

- **Title** and **message** in a restricted rich text: bold, italic, heading, bulleted and numbered lists, links. Toolbar and live preview. **Sanitised by construction:** the body is stored as text and rendered by `renderAnnouncementMarkdown`, which escapes every character the author typed and emits only its own fixed tags; links must be `http(s)`/`mailto` and open with `rel="noopener noreferrer nofollow"`. HTML typed into the message is shown as text (the E2E checks a `<script>` stays inert).
- **Attachments:** PDF, PNG, JPEG, WebP only; 5 MB each, 5 per announcement; the file's leading bytes must match its type. **No virus scanning yet, so only authors (`announcements.manage`) can upload.** Removing an attachment hides it; the row and file are kept.
- **Audience:** all staff / departments / locations / roles, with a live head count. **Board members are always excluded** (enforced in `isCommunicationEligible`, whatever the audience; the Board department and Board roles are not offered). Former staff and inactive accounts are excluded too.
  - *Locations:* employees had no location, so a new optional table `core.employee_work_locations` holds one per person, set on **Announcements → Work locations** (`people.manage`; set or change only, audited). Employee records are not touched.
- **Publish now or schedule** (first publication only; the `announcements-publish-and-remind` job publishes when due, every 15 minutes) and **pin** (top of the dashboard card).
- Confirm dialog before publishing, stating who will see it and the acknowledgement consequence.

### Acknowledgement and versioning

- Optional **acknowledge by** date. Automatic reminders on **day 3 and day 1** before it, once each per version (missed days are caught up once, never repeated), to people who have not acknowledged, through their preferences.
- **Versions:** published versions are never changed. Editing a published announcement saves a **new draft version**; employees keep seeing the published one until it is published. When publishing it, **Material change** raises the acknowledgement baseline: everyone is asked again ("Changed · please acknowledge again"); otherwise earlier acknowledgements still count. Audience, acknowledgement settings and pin are part of each version.
- The audience is snapshotted at publication (`core.announcement_recipients`); later versions add newcomers and mark people who left the audience (rows kept).

### Tracking (authors)

Live progress (acknowledged / audience, %, opened), the **not-yet-acknowledged** list with "acknowledged version 1", "opened, not acknowledged" or "not opened", **Send reminder** (confirm dialog), **Export** (CSV; formula-safe cells; audited), version history, and *Preview as employee*.

### Employee view

- **Home card** on the dashboard and on `/me` (where employee-only accounts land): to-acknowledge first, then pinned, then recent, with *Read* and *I have read and understood*.
- **Banner** under the header on every page while something needs acknowledging (hidden on the announcement pages; *hide until next time* lasts for the browser session).
- `/announcements` feed and the announcement page with **I have read and understood**; announcements to acknowledge are also in the inbox.

### Permissions and audit

- New permissions **`announcements.manage`** (write, attach, track, export) and **`announcements.publish`** (publish, schedule, remind, archive), granted **additively** to the catalogue roles **HR Officer, Administrator, Super Administrator** (matched by their deterministic catalogue ids), and to **SYSTEM_ADMINISTRATOR** (which holds every permission explicitly). Legacy roles keep their frozen grants: a legacy *HR Administrator* gets announcements when moved to *HR Officer* in Role migration. Reading needs no permission — only being in the audience.
- Audit events (`moduleKey = announcements`): `CREATE`, `EDIT`, `SCHEDULE`, `PUBLISH` (version, material change, baseline, audience size), `ACKNOWLEDGE` (version), `REMIND`, `ATTACH`, `DETACH`, `ARCHIVE`, `EXPORT`; work location changes (`people` / `EmployeeWorkLocation`); digest setting changes.

## Shell changes (kept minimal for the visual-refresh merge)

- `src/config/navigation.config.ts`: **Inbox** and **Announcements** items (Home group) and an optional `badge` field.
- `src/components/layout/app-sidebar.tsx`: the Inbox unread badge (`SidebarMenuBadge`).
- `src/components/layout/app-shell.tsx`: one line, `<AnnouncementBanner />` under the header.
- `src/core/dashboard/dashboard-page.tsx` and `app/me/(profile)/page.tsx`: one line each, the announcements card.

Everything else is new files under `src/modules/communication/`, `app/inbox/` and `app/announcements/`, built with PageHeader, CollectionTemplate / DataTable, ConfirmDialog, EmptyState, Badge status tokens; token lint passes.

## Migration (additive only)

`prisma/migrations/20261203090000_communication_inbox_announcements/migration.sql`

- `CREATE TYPE` × 2: `core."AnnouncementStatus"`, `core."AnnouncementAudienceKind"`
- `CREATE TABLE` × 9: `core.announcements`, `announcement_versions`, `announcement_attachments`, `announcement_recipients`, `announcement_acknowledgements`, `announcement_reminders`, `employee_work_locations`, `inbox_item_states`, `user_notification_preferences` (+ indexes; foreign keys only on the new tables, and `announcements → organizations`)
- **No `ALTER` of any existing table**, so no existing row's contents can change.
- `INSERT … ON CONFLICT DO NOTHING`: 2 permissions; grants on the 3 catalogue roles (deterministic ids only, `WHERE NOT EXISTS`) and SYSTEM_ADMINISTRATOR.
- `role-catalogue-grants.test.ts` checks the grants match the catalogue, that legacy templates are untouched, and that the SQL has no `UPDATE` / `DELETE` / `DROP` / `ALTER TYPE` and only alters tables it creates. `prisma migrate diff` (applied migrations vs `schema.prisma`) is empty.

**Proof that no existing row changed** (`scripts/workflow/row-fingerprint.sh` before and after `prisma migrate deploy`; `row-fingerprint-diff.sh` exits 1 on any change or deletion):

| Database | Existing rows checked | Changed | Deleted | Inserted |
|---|---|---|---|---|
| Dev copy of staging (scratch Postgres, restored from `hr-staging`) | 5,890 | 0 | 0 | 2 `core.permissions`, 8 `core.role_permissions` |
| Staging (`hr-staging`, applied by the app entrypoint on deploy) | 5,890 | 0 | 0 | 2 `core.permissions`, 8 `core.role_permissions` |

The 8 grants: `announcements.manage` + `announcements.publish` on HR Officer, Administrator, Super Administrator (one organisation) and SYSTEM_ADMINISTRATOR.

**Board check on staging:** the E2E announcement went to 12 people; 6 Board members have logins and **0** of them are recipients.

**Rollback:** the old image ignores the new tables; rolling back needs no data change. The new tables and the two permissions stay (harmless).

## Tests

| Check | Result |
|---|---|
| Unit tests (`vitest run`) | **1,706 passed** (271 files, after merging `release/v0.11.0`), incl. 24 new: rich-text escaping (script/attribute/`javascript:` links), Board exclusion for every audience kind, versioned acknowledgement baseline, day-3 / day-1 reminder planner, CSV formula safety, inbox read/done state, sorting and de-duplication, preference parsing, digest timing; migration tests in `role-catalogue-grants.test.ts`; token lint and the permission-catalogue scan pass |
| Typecheck (`tsc --noEmit`) | passes (the Docker `next build` typechecks too) |
| Lint (`eslint .`) | **0 errors** (42 warnings, all pre-existing; none in changed files) |
| Staging E2E (`deploy/staging/run-e2e.sh --baseline`) | New spec `e2e/staging-communication.spec.ts`, write paths: **inbox** — employee submits leave → it appears in the approver's inbox with the sidebar unread badge → approver **approves from the detail pane** → it leaves To do and shows under *Waiting on others* → HR **confirms from the inbox** → approved; phone list → detail → back. **Announcements** — admin publishes (acknowledgement required, all staff) → employee sees the **banner** and the **home card**, opens it (the typed `<script>` shows as text) → **I have read and understood** → admin sees **1 / 12** → CSV export (header + one row per recipient) → edit → *draft version 2* → publish as **material change** → progress back to **0 / 12**, "acknowledged version 1" → **send reminder** → employee sees "Changed · acknowledge again" in the inbox and acknowledges there → **1 / 12**. Results: the 4 inbox tests passed in the full run together with every existing spec (critical 6, workflow 5, write 2, baseline 2); the 4 announcement tests passed in a later run after two spec fixes (selectors scoped to visible elements; waiting for the new announcement's own URL). No single run has all 23 green yet — see note. |

**Final single run (1 Dec 2026, 22:48 UTC):** this branch merged with `release/v0.11.0` (record page v2, Next 16.4.6), built, `refresh-staging.sh` (fresh anonymised copy; this migration applied by the entrypoint), then `run-e2e.sh --baseline`: **23 / 23 passed** — communication 10 (inbox 4, announcements 4, plus the two inbox steps above), critical 6, workflow 5, write 2, baseline 2.

**Duplicate inbox row reported on the v0.11.0 candidate:** the candidate carried the spec from `b601dc7`, whose selectors also matched the hidden copy of the previous page that Next keeps during a page transition (the same "2 identical rows, one hidden" seen earlier on this branch and fixed in the spec in `9fb19cf`). The leave queue itself yields one row per request and step. As a safeguard, the inbox now also keeps **one row per item key** (`dedupeInboxItems`: To do wins, then assigned > delegated > HR pool) and counts unread from that list; unit-tested.

## Screenshots

Staging (anonymised data), from the E2E runs:

| | |
|---|---|
| [Inbox — approver, leave detail with decision (desktop)](screens/01-inbox-approver-desktop.jpg) | [Inbox — list (phone)](screens/02-inbox-list-phone.jpg) |
| [Inbox — detail with *Back to inbox* (phone)](screens/03-inbox-detail-phone.jpg) | [Inbox — announcement to re-acknowledge (desktop)](screens/04-inbox-announcement-desktop.jpg) |
| [Announcement editor + tracking (desktop)](screens/05-announcement-editor-desktop.jpg) | [Version 2, material change, reminder sent (desktop)](screens/06-announcement-tracking-v2-desktop.jpg) |
| [Editor + tracking (phone)](screens/07-announcement-editor-phone.jpg) | [Employee home: banner + announcements card](screens/08-employee-home-banner-card-desktop.jpg) |
| [Employee view, acknowledged (phone)](screens/09-announcement-employee-phone.jpg) | [Announcements — manage list (desktop)](screens/10-announcements-list-desktop.jpg) |
| [Announcements — manage list (phone)](screens/11-announcements-list-phone.jpg) | [Announcements — employee feed (desktop)](screens/12-announcements-feed-employee-desktop.jpg) |

## What's left (later Phase F steps)

- **Contextual comments** (roadmap F3): employee-visible and internal comments with mentions on leave and other records, shown in the inbox detail pane (the mock-up's comment box). The engine already stores `COMMENTED` events; there is no UI yet.
- **Help desk** (F5: HR, Accounts and Assets desks, confidential routing, SLAs) **and upload malware scanning** (F6). Scanning is the prerequisite for opening attachments to everyone (help-desk and comment attachments, and announcement attachments beyond authors).
- **Direct messages** (F7): participants only, encrypted at rest, no admin read path, content kept out of logs and email — **after HTTPS** is in place, and last.
- **Real-time** inbox updates via server-sent events (polling today).
- Notification preferences for the older senders (letters, payslips, assets, existing leave emails); grouping in the bell.
- Inbox items for features that don't exist yet: bank-detail changes (O12), probation outcome flow (O5), onboarding / offboarding tasks, help-desk tickets.
- Unscheduling a scheduled announcement (today: edit it and publish now, or leave it).

## Scripts and staging

- `scripts/communication/run-communication-jobs.ts` — one pass of the announcement job (scheduled publish, day-3 / day-1 reminders) and the digest job (staging runs with background jobs off).
- Staging runs this build (`turhc-connect-app:phase-f`, tagged `staging`); the previous staging image is kept as `turhc-connect-app:staging-pre-phase-f`.
