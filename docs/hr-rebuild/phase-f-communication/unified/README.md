# Unified Messages (round 5)

One sidebar item, **Messages**, now holds direct messages, your help requests and,
for desk staff, the desk queue. It replaces **Help & requests** (`/help`) and
**Help desk** (`/desk`). Mock-ups: `docs/hr-rebuild/mockups/index.html?screen=unified`
(handler) and `?screen=unified-emp` (employee), rows 20–21 of the mock-up README.

Nothing was migrated in the database: no schema change and no migration. Tickets,
conversations, notifications and settings are the same rows as before; only where
you see them changed.

## Every old feature and where it lives now

### Help & requests (`/help`) → Messages

| Before | Now |
|---|---|
| Sidebar **Help & requests** with its own count | Sidebar **Messages**, one count: unread direct messages + my requests with news + my desk-queue work. `/api/nav-counts` still returns `helpRequests` and `helpDesk` as the breakdown. |
| **My requests** list (`/help`): number, desk, category, status in the requester's words, response-time bar, unread dot, last update | Messages → **My requests** filter (also in **All**). Each row has the desk icon, number pill, status chip (*Sent*, *Waiting for your reply*, *Resolved · please confirm*…), response-time chip, unread count, last activity. |
| **Contact HR / Accounts / Assets** button, new-request page (`/help/new`) with desk, category, targets, confidential handler choice | **+ New → Request help from HR / Accounts / Assets** opens the same form in the pane (`/messages/r/new?desk=…`). |
| Request page (`/help/[id]`): conversation, reply box, response time, details (handled by, priority, visibility) | `/messages/r/[id]`. The same chat window as direct messages. The header shows the number, desk, category, handler and status. A response-time strip shows the bar, the first reply, the request number and the priority. Below that are the chat and the reply box. |
| **Delete request** (before any desk reply) / **Withdraw request** (after) | Same rules, buttons in the request header. A deleted request lands on `/messages?deleted=HR-…` with the same confirmation banner. |
| **Confirm resolved** / **Reopen** | Same, in place of the reply box once the desk resolves it. |
| *Help desk queue* shortcut for desk staff | The **Desk queue** filter. |
| Dashboard / My Profile **Need help?** card | Same card; its links now open Messages (*My requests* and *Request help from …*). |

### Help desk (`/desk`) → Messages → Desk queue

| Before | Now |
|---|---|
| Sidebar **Help desk** with its own count | Part of the one **Messages** count. |
| Desk switcher (HR / Accounts / Assets, only desks you handle; HR for confidential handlers) | **Desk queue** filter with the same switcher, limited the same way. |
| Tabs *Open · Assigned to me · Waiting on staff · Resolved* with counts | The same tabs and counts under **Desk queue**. |
| Queue row: number, requester, assignee or *unassigned*, response-time bar, status, priority, **Restricted**, unread | The same in the unified row (confidential rows show the lock icon and **Restricted**; no response-time chip for confidential rows, as before). |
| Ticket detail: **Reply / Internal note** composer (amber note, "*HR only*"), *Wait for X's answer* | Same composer in the chat window. Notes are amber bubbles marked *Internal note · HR only*. Enter sends and Shift+Enter adds a line, as in direct messages. |
| Assignee and priority selects | **Details panel → Handling**. |
| Response-time card (resolution and first reply) | Response-time strip under the header, and **Details panel → Response time**. |
| Suggested action **Generate letter** (template picker) | **Generate letter** in the header and **Details panel → Suggested action** (template picker). |
| **Mark resolved** | **Resolve** in the header (same confirmation dialog) and **Details panel → Close**. |
| Confidential notice for HR | Bottom of the details panel. |
| **Settings** button (`/desk/settings`) | **Settings → Help desk** (`/settings/help-desk`, `desk.settings`). Same form: targets per category, auto-close days, confidential lead and backup. |
| Phone: list → detail → *Back to the desk* | Phone: list → request → back arrow. The details panel opens as a drawer from **Details**. |

### Unchanged rules, now in Messages

- **Confidential routing.** A confidential request shows only to its requester and its assigned confidential handler, or to the confidential handlers while it is unassigned. That applies to the list, the counts, search, the live version hashes, the inbox and direct links (`404`). The queries are unchanged (`deskWhere`). The list, the version endpoint and the counts all build on them.
- **Internal notes** never reach the requester. They are filtered on the server as before. The requester's live marker leaves out `updatedAt`, because notes move it, so a note never even changes the requester's hash.
- **Auto-close, response targets and settings, notifications and preferences, and inbox items** are unchanged. New notifications and inbox items link to `/messages/r/<id>`.
- **Delete and withdraw rules, and Board exclusion.** Board members have no Messages item and get `404` on `/messages`, as they had no help desk.
- **Direct messages** are unchanged. They are encrypted (AES-256-GCM, per-conversation keys), readable only by participants, and there is no admin read path. Search covers conversation names, never message text. While the feature is off, Messages still holds help requests, and **Message a person** is not offered.

### Old links

The proxy (`proxy.ts`) answers these with a `307`, so bookmarks, existing notifications and old emails keep working. The mapping is `legacyHelpDeskTarget` in `src/modules/communication/unified/lib/unified-rules.ts`.

| Old | New |
|---|---|
| `/help` | `/messages?filter=mine` |
| `/help/new?desk=X` | `/messages/r/new?desk=X` |
| `/help/<id>` | `/messages/r/<id>` |
| `/desk?desk=X&ticket=<id>` | `/messages/r/<id>` |
| `/desk?desk=X&tab=T` | `/messages?filter=queue&desk=X&tab=T` |
| `/desk/settings` | `/settings/help-desk` |

## Live updates

One poller per open Messages page asks `/api/messages/version`, with `?conversation=<id>` or `?request=<id>` for the open item. It polls every 2.5 s while the tab is visible, every 5 s after a quiet minute, and not at all while the tab is hidden. The answer is two opaque 16-character hashes, `list` and `item`. Only when one changes does the page fetch the list (`/api/messages/inbox`) or the open item. The open item is re-rendered on the server for requests, so the server decides again what this viewer may see. The endpoint returns `404` for anyone who may not open that conversation or request, administrators included.

- **Direct messages:** participant marker (as before).
- **Requests, handler:** `updatedAt` (moves with replies, notes, status, assignment and priority) plus the handler's read mark.
- **Requests, requester:** activity time, status, assignee, priority and close reason plus the requester's read mark. It never uses `updatedAt`.

## Files

- `src/modules/communication/unified/lib/unified-rules.ts` holds the pure rules: merge, filters, search, counts, markers and old-link mapping. Its tests are in `unified-rules.test.ts`.
- `src/modules/communication/unified/data/get-unified.ts` has the viewer, the list and the version. `get-unified.test.ts` checks that confidential requests don't leak through the list, counts or hashes.
- `src/modules/communication/unified/components/` holds `unified-shell.tsx` (the list, filters, search, + New and the single live poller), `live.tsx`, `request-pane.tsx` (header, response-time strip, chat, composer, details panel), `request-client.tsx` and `desk-mark.ts`.
- `app/messages/layout.tsx` keeps the list mounted. The panes are `app/messages/page.tsx`, `[id]/page.tsx` (direct), `r/[id]/page.tsx` (request) and `r/new/page.tsx`.
- `app/api/messages/inbox/route.ts` serves the list, and `app/api/messages/version/route.ts` now covers requests too.
- The Help desk settings page moved to `app/settings/help-desk/page.tsx`.
- `app/help/*` and `app/desk/*` were removed; `proxy.ts` redirects them.
- Small edits:
  - `navigation.config.ts`: one Messages item, two items removed.
  - `settings-nav.config.ts`: a Help desk item.
  - `get-nav-counts.ts`: the combined count.
  - Help-desk links (service URLs, inbox rows, help card, new-request form).
  - `ticket-client.tsx`: Enter sends, compact Resolve button, removal buttons in the header.
  - `messages-client.tsx`: now just the direct-conversation pane.
- `deploy/staging/run-e2e.sh`: the HR desk test account is now one without an active MFA factor, because specs can't answer the two-step prompt.

## Screenshots

`before-*` were taken from staging on v0.13.0 before this change; `after-*` come from the staging E2E run.

| Before | After |
|---|---|
| [Handler: desk queue (desktop)](before-handler-desk-desktop.png) | [Handler: request open, details panel (desktop)](after-handler-request-desktop.png) |
| [Handler: request (desktop)](before-handler-request-desktop.png) | [Handler: desk queue (phone)](after-handler-queue-phone.png) |
| [Handler: desk (phone)](before-handler-desk-phone.png) | [Handler: request (phone)](after-handler-request-phone.png) |
| [Handler: request (phone)](before-handler-request-phone.png) | [Handler: details drawer (phone)](after-handler-details-drawer-phone.png) |
| [Employee: My requests (desktop)](before-employee-help-desktop.png) | [Employee: + New menu (desktop)](after-employee-new-menu-desktop.png) |
| [Employee: request (desktop)](before-employee-request-desktop.png) | [Employee: request open (desktop)](after-employee-request-desktop.png) |
| [Employee: My requests (phone)](before-employee-help-phone.png) | [Employee: list (phone)](after-employee-list-phone.png) |
| [Employee: request (phone)](before-employee-request-phone.png) | [Employee: request (phone)](after-employee-request-phone.png) |
| [Employee: Messages before (desktop)](before-employee-messages-desktop.png) | |
| [Handler: Messages before (desktop)](before-handler-messages-desktop.png) | |

## Verification

- **Unit tests:** 1,863 pass. New: `unified-rules.test.ts` (merging, filters, search, counts, markers, old links) and `get-unified.test.ts`. The second checks that a confidential request never leaks into the list, the counts or the version hashes of anyone but its requester and assigned handler. Also a breadcrumb test (`/messages/r/<id>` reads *Messages › Request*).
- **Typecheck** (after `resource-check.sh --ignore-active-builds --min-mem-gib 7`) is clean. **Lint** has 0 errors.
- **Staging E2E** (image `turhc-connect-app:unified-messages`, under `flock`): the full suite passes, 45/45. The direct-message deletion phase passes 3/3, and 0 rows are left by id. `e2e/staging-helpdesk.spec.ts` was migrated to Messages and covers:
  - the full request flow;
  - the note never reaching the requester;
  - resolve, confirm, delete and withdraw (including the server refusing a stale Delete);
  - confidential requests hidden from the admin in the list, search, link, `/api/messages/inbox`, version `404` and inbox;
  - phone list → request → details drawer;
  - old links (`307`).
- **Latency check** (requester and handler with the same request open): handler → requester **1.8 s**, requester → handler **0.1–0.2 s** (limit 5 s), over three runs. Direct messages: 2.8 s.
- **Load check** (`E2E_LOAD=1`, 20 people with Messages open for 2 minutes; the version endpoint now also covers requests): 1,033 requests in 120 s (8.6/s), p50 16 ms, p95 34 ms, max 158 ms, 0 errors. The app container averaged about 8% of one CPU (peak 21%) at about 540 MiB, settling to 438 MiB afterwards.
- **Bug found and fixed on staging:** after deleting the open conversation, its row could stay in the list. The router's cached layout still had it, and the poller restarted with a fresh baseline after the URL changed. Now the list marker survives navigation, and leaving refreshes from the server.
