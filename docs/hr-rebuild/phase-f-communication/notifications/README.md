# Notifications, To do and Archive (round 6)

This round has four owner requests (2 Dec 2026). The branch is `claude/notifications-archive`, cut from `release/v0.14.0`.

## 1. No pop-up while the chat is open

If a new direct message or desk reply arrives for the conversation or request you have **open on a visible tab**, it shows in the chat. There is no pop-up, the bell doesn't go up, and the notification is still created and marked read, so your history stays consistent. In every other case the pop-up, bell and sidebar counts work as before:
- you are on another page;
- you are on the Messages list or in another conversation;
- the tab is hidden;
- the message arrived before you opened the chat.

- **The rule** is `src/modules/notifications/lib/open-chat-suppression.ts`, with its tests. A notification is quiet when all of these hold:
  - its link is the path of the open chat (`/messages/<id>` or `/messages/r/<id>`);
  - the tab is visible;
  - it was created after the chat was opened or the tab came back (allowing 5 s for clock skew).
- **Wiring.** The bell provider applies the rule to every bell payload before showing it. Quiet notifications are marked read with an action that does **not** re-render the page. A re-render could swap the live chat for an older server copy, and staging caught exactly that. The Messages page asks the bell to look again as soon as its live poller sees a change, and once more 1.5 s later, so this doesn't wait for the 20 s bell poll.
- **On the server**, reading a request now also marks its notifications read, as reading a conversation already did.
- **E2E.** In `staging-notifications.spec.ts`, B has the conversation open and A writes:
  - nothing pops up and the bell doesn't move (17 → 17) for a full bell poll;
  - the notification exists and is read.

  With B on the dashboard, a pop-up appears and the bell goes up. `staging-helpdesk.spec.ts` checks the same for a request, on both the requester's and the handler's side.

## 2. /inbox → Notifications (To do · Notifications)

| Before | Now |
|---|---|
| Sidebar **Inbox** with its own count | Removed. The count moves to the **bell** and to the **To do** tab. |
| `/inbox`: To do · Waiting on others · Done, the type filter, list + detail pane, Approve / Reject / Return, reminders' *Mark done*, phone list → detail | `/notifications` → **To do** tab (the default), the same component and actions. |
| `/inbox?tab=…&type=…&item=…` | A `307` to `/notifications?tab=…&type=…&item=…`, the same view and item (`legacyInboxTarget`). |
| `/inbox/preferences` | `/notifications/preferences` (moved; the old link redirects). |
| `/notifications` "Action inbox" (Needs you + alerts) | `/notifications?view=notifications` → **Notifications** tab, with the same filters, Needs you, mark read/unread, *Clear history*, plus **Archived**, **Select**, Archive and Delete. |
| Bell "View all" | Opens the Notifications tab. The bell menu now starts with a **To do** row showing its count. |
| Daily digest email "Open inbox" | "Open To do", linking to `/notifications`. |

**The bell count** is unread notifications plus unread To do items, each counted once (`bellTotal`). A To do item that an unread notification already announces with the same link, such as a leave approval, isn't added again. Help-desk items are left out because they're counted on Messages. The sidebar counts share one poller (`use-nav-counts.ts`), and the sidebar component wasn't changed.

**E2E.** `staging-communication.spec.ts` was rewritten against `/notifications`:
- the approver reaches the leave item through an **old `/inbox?item=…` link** and approves it there;
- HR confirms;
- the phone list → detail flow works;
- To do lists announcements;
- there is no Inbox link in the sidebar, and the To do count shows on the bell.

## 3. /messages opens the newest item (desktop)

On desktop (≥ 1024 px), `/messages` opens the most recent conversation or request in the current view, so it looks like the conversation view. Phones still show the list first.
- **Exceptions.** It doesn't open anything after a deleted-request banner (`?deleted=`), and it never re-opens an item that just went away.
- **Opening reads it.** The auto-opened item is marked read, as if you had clicked it.
- **The list keeps its view.** Its filter, desk and tab now persist for the browser tab, so opening an item never resets the list. The URL still wins when it names a view.

## 4. Archive and Delete

**Archive** is a per-person hide stored in a **new table**, `core.user_archives` (`userId`, `kind`, `itemId`, `archivedAt`):
- **Conversations and my own help requests.** They are archived for me only. The other participants and the desk queue never change, and desk-queue rows can't be archived. They wait under the **Archived** filter, and *anything new brings them back* (a message, a reply or a status change after `archivedAt`). Archiving also marks them read, so archived items never count as unread.
- **Notifications** are archived (and read) until unarchived, under the **Archived** filter. *Clear history* keeps them.
- **Where to do it:**
  - the **Archive / Unarchive** button in the conversation or request header;
  - **Select** on the Messages list and the Notifications list (bulk Archive or Unarchive);
  - Archive / Unarchive in each notification's menu.

**Delete** keeps the existing rules, now in bulk too, always behind a `ConfirmDialog`:
- **Conversations** are deleted *for me only*, as before. When everyone has deleted one, it is erased.
- **Requests** can be deleted only before the desk has replied. Otherwise the summary says "can only be withdrawn", and Withdraw stays in the request.
- **Notifications** can be deleted freely. This is the existing *Dismiss*, so the notification row stays for the audit trail.

### Migration (additive only)

`prisma/migrations/20261205090000_user_archives/migration.sql` adds one enum (`core."ArchivedItemKind"`) and one table (`core.user_archives`). **No existing table is altered**, and no row is inserted, updated or deleted. I chose a new table over `archivedAt` columns because a new column would change every existing row's fingerprint.

**Proof that no existing row changed** (`scripts/workflow/row-fingerprint.sh` before and after `prisma migrate deploy`):

| Database | Existing rows checked | Changed or deleted |
|---|---|---|
| Scratch Postgres 16 restored from a `pg_dump` of staging (2 Dec 2026 06:04 UTC) | 6,325 | **0** |

`prisma migrate diff` (migrated database → `schema.prisma`) produced an *empty migration*. The scratch database was removed afterwards. Staging then applied the migration through the app entrypoint.

**Rollback:** the v0.14.0 image ignores the table, so there's nothing to undo.

## Screenshots (staging E2E, 2 Dec 2026)

| | |
|---|---|
| [Open chat: no pop-up](open-chat-no-popup-desktop.png) | [Chat closed: pop-up and bell](closed-chat-popup-desktop.png) |
| [Bell with To do](notifications-bell-todo-desktop.png) | [To do: leave detail, Approve](todo-leave-detail-desktop.png) |
| [To do (phone)](todo-list-phone.png) | [To do detail (phone)](todo-detail-phone.png) |
| [Notifications: Select](notifications-bulk-select-desktop.png) | [Notifications: Archived](notifications-archived-desktop.png) |
| [Messages: Select](bulk-select-messages-desktop.png) | [Messages: Archived](archive-conversation-archived-desktop.png) |
| [Bulk delete confirmation](bulk-delete-confirm-desktop.png) | [/messages opens the newest (desktop)](messages-landing-desktop.png) |
| [/messages list first (phone)](messages-landing-phone.png) | |

## Verification

- **Unit tests:** 1,902 pass. New and changed tests:
  - `open-chat-suppression.test.ts`: the suppression rule;
  - `notifications-page.test.ts`: old links and the bell count;
  - `archive-rules.test.ts`;
  - `unified-rules.test.ts`: archived rows and filters;
  - `get-unified.test.ts`: archive is the requester's view only and never the desk's; new activity brings an item back; archiving moves only that person's list hash;
  - `nav-count-rules.test.ts`.
- **Typecheck** (after `resource-check.sh --ignore-active-builds --min-mem-gib 7`) is clean. **Lint** has 0 errors.
- **Staging E2E** (image `turhc-connect-app:notifications-archive`, under `flock`):
  - main suite: 51/51;
  - direct-message delete phase: 3/3, 0 rows left;
  - `staging-notifications.spec.ts`: 8/8.
- **Live latency:** desk handler → requester 1.8 s, requester → handler 1.3 s, direct message 0.1 s (limit 5 s).
- **Bugs found on staging and fixed:**
  1. Marking a quiet notification read re-rendered the page, which could put an older copy of the open chat back. It now uses an action that doesn't re-render.
  2. A message that arrived between a chat's first render and the poller's first check updated the list but not the open chat. The open item now refreshes once on the first check.
  3. Opening an item could reset the list's filter. The view now persists.
  4. Auto-open could loop on a just-deleted item still in the cached list. Items that went away are skipped.
