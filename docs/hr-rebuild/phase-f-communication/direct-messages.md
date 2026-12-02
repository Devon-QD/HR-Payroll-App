# Phase F step 7 — Direct messages

> **Round 5 (Dec 2026):** Help & requests and the Help desk now live in **Messages**, one list with direct messages. Old `/help` and `/desk` links redirect. For where each feature moved, see [unified/README.md](unified/README.md).

Branch `claude/phase-f-direct-messages-26c1f2`, cut from v0.11.0 and merged with `release/v0.11.0` at `0a3e753` (v0.11.1 candidate: production HTTPS through the edge proxy, host build guard). Scope: IMPLEMENTATION-ROADMAP Phase F row 7, owner decisions Q8 (encryption at rest + no admin read path) and Q15 (retention), and the approved mock-up (screen 12 *Staff messages, participants only*). Release target **v0.12.0**. **Off by default**: it ships switched off and stays off in production until the HTTPS cut-over is done.

## What staff get

- **Messages** in the sidebar (Home group, under Inbox) with an unread count. It appears only while Messages is switched on; Board members never see it.
- **One-to-one and small group conversations** (up to 12 people, including whoever starts it), started with **+ New**: search people, pick one or more, optionally name the group, write the first message. Starting a one-to-one with someone you already talk to reopens that conversation.
- **Conversation list**: name (or group name · N people), last message preview (`You: …`, `Morgan: …`), time, unread count, mute icon. A search box filters the list.
- **Conversation**: day separators (*Today*, *Yesterday*, dates on the Trinidad clock), bubbles with times, **seen** under your latest message (groups: *Seen by 2*, *Seen by everyone*), and the lock line in the header: **"Only the N of you can read this conversation."**
- **Composer**: **Enter sends, Shift+Enter adds a line**; up to 4,000 characters. Footer: *Messages are encrypted and readable only by the people in this conversation: no admin access, not shown in email previews or logs. For HR requests, use the Help desk so they're tracked.*
- **Delete your own message, at any time** (v0.12.2, owner request of 2 Dec 2026; the original 15-minute window is gone): everyone then sees *Message deleted*. The ciphertext is erased, not hidden; previews, notifications and email never held the text. Only the sender can delete a message — nobody else, administrators included.
- **Delete conversation** (header button, every conversation; v0.12.2): removes it **for you only** — your participant row is marked left; nothing of anyone else's is touched.
  - *Group*: you leave; the others keep their copy and see *X left the conversation*.
  - *One-to-one*: the other person keeps their copy and is not told. If either of you writes again (a new message from them, or **+ New** to them from you), it comes back for you **with the new messages only** — the old history never returns for you.
  - **When the last person deletes it, it is erased**: the wrapped data key is deleted first (crypto-shredding: the ciphertext can never be decrypted again, even from a backup taken before), then the messages, participant rows and the conversation row, in one transaction. A later message between the same people starts a brand-new conversation.
- **Mute** (no notifications, not counted in the sidebar badge; still marked in the list).
- **Live** (next release after v0.12.2): new messages, deletions (*Message deleted*) and *seen* appear in the open conversation without reloading, and the list and unread counts follow. See *Live updates and sidebar counts* below. Opening a conversation marks it read (and its notifications).
- **Phone**: the list, then the conversation full-width with a back arrow.
- **No attachments** (they need malware scanning first, Phase F step 6).

## Privacy guarantees and how they are enforced

Owner decision: **messages are readable only by the people they were sent to.**

| Guarantee | How it is enforced |
|---|---|
| Only current participants can read a conversation | Every read and write goes through one check, `activeParticipation(viewer, conversationId)` in `src/modules/communication/messages/services/messages-service.ts`: the caller must have a participant row for that conversation, not have left it, and be in the same organisation. Anything else is **not found**, the same answer as for a conversation that does not exist, so nobody can probe which conversations exist. |
| **No admin read path at all** | No page, report, export, search, audit view or support tool reads `direct_messages`. No permission grants access: the only messages permission is `messages.use` (use your own messages), and the service never looks at roles beyond it. **Super administrators and system administrators are treated like anyone else**; there is no bypass (the app has had no admin bypass since 20261201130000). Settings → *Direct messages* has only the switch and retention, never content. A test checks there is exactly one `messages.*` permission. |
| People who join later or have left | You see only messages sent while you were in the conversation (from when you joined); after leaving a group you lose access entirely. |
| Encrypted at rest | Message bodies **and group names** are stored only as AES-256-GCM ciphertext (`dm1:<key version>:<base64>`). See *Key handling* below. The database, its backups and the staging copy hold ciphertext only. |
| Bodies never in the audit trail | Audit events (`moduleKey = messages`: `CREATE`, `SEND`, `DELETE` (own message), `LEAVE` (conversation deleted for yourself), `SHRED` (erased after the last person deleted it); `UPDATE` of the setting) record **metadata only**: conversation id, message id, sender (the event's user), participant count, kind. Never the text, a preview or a group name. |
| Bodies never in notifications, email or the digest | A new message creates one **in-app** notification per burst: title **"New message from X"**, message **"Open Messages to read it."** It is never emailed (`sendEmail: false`, no email body), so nothing reaches the email outbox. Muted conversations send nothing. Messages are not part of the daily digest. |
| Bodies never in logs | Route handlers never log requests; on an error they log only the error's *name*. Encryption happens before Prisma sees the data, so even a database error can only echo ciphertext. |
| Board is payroll-only | Board members cannot use Messages and cannot be added (same rule as announcements: `isCommunicationEligible`). Former staff and inactive accounts are excluded too. |
| CSRF / caching | Write APIs accept JSON only and refuse `Sec-Fetch-Site: cross-site`; every response is `Cache-Control: no-store, private`. |

**What an administrator *can* see:** that conversations exist through the audit trail (conversation id, who sent a message, how many participants, when). This is the metadata the owner allowed. A database administrator with the master key *and* database access could decrypt — that is the limit of encryption at rest (true end-to-end encryption was considered in Q8 and declined). The key lives only in the server environment (Portainer), never in the database or the repository.

**HTTP status of the page:** the APIs answer a real HTTP **404**. The pages (`/messages`, `/messages/<id>`) show the app's standard *Page not found* screen (with `noindex`); because the app's root `loading.tsx` streams, the HTTP status line of that page is 200 (Next.js documents this). The content is identical to a non-existent conversation and contains nothing from it.

## Key handling and rotation

**Envelope encryption** (`src/modules/communication/messages/lib/message-crypto.ts`):

```
MESSAGES_ENCRYPTION_KEY (env, ≥ 32 chars)
  └─ key-encryption key = SHA-256("messages-kek:" + key); fingerprint = SHA-256("messages-kid:" + key)[0..16]
       └─ wraps one random 256-bit data key per conversation   → core.message_conversation_keys ("wk1:…", masterKeyId = fingerprint)
            └─ encrypts every message body and the group name   → core.direct_messages.bodyCiphertext / message_conversations.titleCiphertext ("dm1:1:…")
```

- AES-256-GCM everywhere, fresh 96-bit IV per value. The authenticated data binds each value to its place (conversation, message id, key version), so a ciphertext copied to another row or conversation fails to decrypt rather than showing someone else's text.
- **Fails closed in production**: without `MESSAGES_ENCRYPTION_KEY` (or with one shorter than 32 characters) Messages is unavailable and cannot be switched on. There is no fallback to `AUTH_SECRET` in production. Outside production a development key derived from `AUTH_SECRET` is used (same pattern as `MFA_ENCRYPTION_KEY`).
- Passed through in `docker-compose.production.yml` (`${MESSAGES_ENCRYPTION_KEY:-}`, `${MESSAGES_ENCRYPTION_KEY_PREVIOUS:-}`) and documented in `.env.production.example` / `.env.example`. Staging: `refresh-staging.sh` adds a random `MESSAGES_ENCRYPTION_KEY` to `~/.config/hr-staging/staging.env` once (never replaces an existing one; the staging compose reads that file).
- **Losing the key loses every message.** Keep a copy in the password manager, like the other keys.

**Rotation (master key)** — per-conversation data keys mean no message is ever re-encrypted:

1. Generate a new key: `openssl rand -base64 48`.
2. In Portainer, set it as `MESSAGES_ENCRYPTION_KEY` and move the old value to `MESSAGES_ENCRYPTION_KEY_PREVIOUS`; redeploy. Reading keeps working (the app tries the current key, then the previous one); new conversations use the new key.
3. Copy `scripts/messages/rewrap-message-keys.mjs` into the app container and run it (plain Node + pg):
   `node rewrap-message-keys.mjs` (dry run, counts only), then `node rewrap-message-keys.mjs --apply`. For every conversation it **adds** a row holding the same data key wrapped by the new key. Existing rows are never changed or deleted; one transaction; safe to re-run; prints counts and key fingerprints only.
4. Remove `MESSAGES_ENCRYPTION_KEY_PREVIOUS`, redeploy, and destroy the old key.

The data-key `keyVersion` (1 today) leaves room for rotating a conversation's data key later; not needed for master-key rotation.

## Settings, retention and the feature flag

**Settings → Notifications → Direct messages** (`/administration/messages`, visible with `administration.view`; changes need `administration.manage_domain_setting` or `administration.manage`):

- **Turn on direct messages for staff** — organisation setting `messages.enabled` in `core.domain_settings`. **No row exists until someone saves the page; no row = off.** While off, Messages does not exist for anyone: the sidebar item is hidden, the pages show *Page not found* and every API answers 404. Existing conversations are kept.
- Switching on is refused unless **the encryption key is set** and **the app is served over HTTPS** (`APP_BASE_URL` starts with `https://`). The page shows the status of both.
- **Keep messages for**: *Keep (default)*, 1, 2 or 5 years. With a period set, the background job `messages-retention` clears the text of older messages (a *Message removed (retention)* marker stays). With the default nothing is ever cleared. Q15 suggested 2 years; the owner chose *keep* as the default for now.
- Changes are audited (`messages` / `UPDATE` / `DomainSetting`, old and new values — on/off and the retention period only).

## Owner's steps to switch it on (after HTTPS)

1. **Finish the HTTPS cut-over first**: deploy v0.11.1 (edge proxy + local CA), so the app address is `https://…` (`APP_BASE_URL` now defaults to `https://10.1.1.40` in `docker-compose.production.yml`). Messages cannot be switched on before that.
2. Generate a key on the server: `openssl rand -base64 48`. Save it in the password manager (and, like the MFA key, under `~/.config/hr-secrets/production-MESSAGES_ENCRYPTION_KEY`).
3. **Portainer → Stacks → hr-app → Environment**: add `MESSAGES_ENCRYPTION_KEY` with that value. Make sure `APP_BASE_URL` is the `https://` address. **Update the stack** (redeploy).
4. Sign in as an administrator → **Settings → Direct messages**. Check *Encryption key: set* and *HTTPS: yes*, tick **Turn on direct messages for staff**, choose retention (default keep), **Save**. Status shows **On**.
5. Staff see **Messages** in the sidebar within 30 seconds (or on their next page load).

To switch it off again, untick and save: Messages disappears immediately; conversations are kept (encrypted) for when it is switched back on.

## Permissions

- New permission **`messages.use`** — *Send and read your own direct messages (no access to anyone else's)*. Granted **additively** to the built-in **EMPLOYEE** role (matched by code *and* `isSystem`, so a hand-made role is never touched); every staff login holds EMPLOYEE (18 of 18 active users on staging). Also to SYSTEM_ADMINISTRATOR, which holds every permission explicitly — that lets an administrator *use* messages as a participant and nothing more.
- Legacy role grants stay frozen (the v0.9.0 digest test now ignores only this one EMPLOYEE addition); no catalogue role besides EMPLOYEE gets it.
- Using Messages needs: the setting on, the key configured, `messages.use`, and not being a Board member.

## Data model and migration (additive only)

`prisma/migrations/20261204120000_direct_messages/migration.sql`

- `CREATE TYPE` × 2: `core."MessageConversationKind"` (DIRECT, GROUP), `core."DirectMessageKind"` (MESSAGE, SYSTEM)
- `CREATE TABLE` × 4: `core.message_conversations`, `message_conversation_keys`, `message_participants`, `direct_messages` (+ indexes; foreign keys only between these new tables; user ids are plain columns)
- **No `ALTER` of any existing table** and no setting row.
- `INSERT … ON CONFLICT DO NOTHING / WHERE NOT EXISTS`: 1 permission, 2 grants (EMPLOYEE, SYSTEM_ADMINISTRATOR).
- `role-catalogue-grants.test.ts` checks: only EMPLOYEE gets `messages.use`; exactly one `messages.*` permission; no `UPDATE` / `DELETE` / `DROP` / `ALTER TYPE`; `ALTER TABLE` only on tables it creates; no `domain_settings` insert.

**Proof that no existing row changed** (`scripts/workflow/row-fingerprint.sh` before and after `prisma migrate deploy`; `row-fingerprint-diff.sh` exits 1 on any change or deletion):

| Database | Existing rows checked | Changed | Deleted | Inserted |
|---|---|---|---|---|
| Scratch Postgres restored from a `pg_dump` of staging (`hr-staging`, 1 Dec 2026 23:26 UTC) | 5,794 | 0 | 0 | 1 `core.permissions`, 2 `core.role_permissions` (EMPLOYEE, SYSTEM_ADMINISTRATOR) |
| Staging (`hr-staging`, fresh anonymised copy, applied by the app entrypoint on 2 Dec 2026 01:07 UTC) | same data as above | — | — | 1 `core.permissions`, 2 `core.role_permissions` (EMPLOYEE, SYSTEM_ADMINISTRATOR); checked after the run |

`prisma migrate diff` (migrated database → `schema.prisma`): *empty migration*.

**Rollback:** the v0.11.0 image ignores the new tables; nothing to undo. The tables and the permission stay (harmless).

## Files

- `src/modules/communication/messages/` — `lib/message-crypto.ts` (envelope encryption), `lib/message-rules.ts` (pure rules: limits, setting, seen, day separators, composer keys), `lib/messages-transport.ts` (HTTPS check), `lib/message-types.ts`, `services/messages-service.ts` (the only read path), `api/route-helpers.ts` (404 / CSRF / no-store wrapper), `components/messages-client.tsx`, `components/messages-settings-form.tsx`, `actions/messages-settings-actions.ts`, `hooks/use-messages-badge.ts`.
- Pages `app/messages/page.tsx`, `app/messages/[id]/page.tsx`, `app/administration/messages/page.tsx`; APIs under `app/api/messages/` (`badge`, `people`, `conversations`, `conversations/[id]`, `…/messages`, `…/messages/[messageId]` DELETE, `…/read`, `…/mute`, `…/leave`).
- `scripts/messages/rewrap-message-keys.mjs` — master-key rotation.
- Shell edits (minimal, for the Help desk merge): `src/config/navigation.config.ts` (Messages item, `badge: "messages"`, `feature: "messages"`), `src/components/layout/app-sidebar.tsx` (hide while off + badge), `src/components/command-palette.tsx` (one line: feature-flagged items stay out of the palette), `src/config/settings-nav.config.ts` (Settings item), `src/modules/jobs/scheduled-jobs.ts` (retention job).
- Built from shared components and tokens (PageShell, Modal, ConfirmDialog, EmptyState, Badge, PageAlert, Button, Input, Textarea; `bg-tint`, `text-primary`, `border-border`, …); token lint passes.

## Tests

| Check | Result |
|---|---|
| Unit tests (`vitest run`) | **1,749 passed** (275 files, after merging `release/v0.11.0`), incl. 37 new (plus the DELETE-route check): crypto (fails closed in production, ciphertext not plaintext, fresh IVs, ciphertext bound to its conversation / message, wrong key or conversation cannot decrypt, rotation script ↔ app agree), rules (setting off by default, HTTPS gate, limits, Enter / Shift+Enter, 15-minute delete window, seen, day separators on the Trinidad clock), and the **service + route handlers against an in-memory database**: a super administrator who is not a participant gets not-found from the service and **404 from the API** for read, send, read-marker, mute, leave and delete (the same answer as an unknown id); a third colleague and someone who left get nothing; Board members and people without `messages.use` cannot use or be added; **bodies and group names are ciphertext in the stored rows**; **audit rows, notifications and the email outbox contain no body or group name** (notifications say only "New message from X"; nothing is emailed); one nudge per burst; muted = no nudge and no badge; one-to-one reuse; tombstones; retention only when set |
| Typecheck (`tsc --noEmit`) | passes |
| Lint (`eslint .`) | **0 errors**; no warnings in new or changed files (the remaining warnings are pre-existing) |
| Token lint, permission-catalogue scan, server-action auth audit | pass |
| Staging E2E | New spec `e2e/staging-messages.spec.ts` (6 tests). Image `turhc-connect-app:phase-f-dm` built with `safe-build.sh`, then under `flock ~/.config/hr-staging/.lock`: `refresh-staging.sh` (fresh anonymised copy; this migration applied by the entrypoint) + `run-e2e.sh --baseline`: **29 / 29 passed** (2 Dec 2026 01:07 UTC) — messages 6, communication 8, critical 6, workflow 5, write 2, baseline 2. Messages: with the setting absent `/messages` is *Page not found* and the sidebar has no Messages → admin switches it on (Settings → Direct messages; **staging only**, left on there) → **A messages B** → **B sees the sidebar unread badge** and the unread count on the conversation, opens it, **replies** (Enter sends; Shift+Enter makes a two-line message) and the badge clears → **A sees the reply and "· seen"**, sends and **deletes** a message (tombstone *Message deleted*) → **an administrator who is not a participant** (system administrator) gets **404** from `GET` and from send / read / mute / leave on the conversation API, the conversation is not in their list, and the page is *Page not found* containing none of the text → **phone**: list, conversation (list hidden), back. |
| Ciphertext in the staging database | After the run: `core.direct_messages` holds 4 rows, 3 as `dm1:1:<base64>` ciphertext and 1 empty (the deleted message); the data key is wrapped (`wk1:…`, master fingerprint `8490c421a6518a19`). A text search for phrases from the test messages across **every table in all six schemas** finds **0 rows** — including `audit.audit_events` (the 6 `messages` events carry conversation id, message id, sender and participant count only), `notifications.notifications` (3 rows, all "New message from <name>" / "Open Messages to read it.") and the email outbox `notifications.email_deliveries` (0 rows from messages). The app's container log has no message text either. |

## Screenshots

Staging (anonymised data), from the E2E run of 2 Dec 2026:

| | |
|---|---|
| [Conversation — B replies, two-line message (desktop)](screens/13-messages-conversation-desktop.png) | [Conversation — A: reply, "seen", deleted message (desktop)](screens/14-messages-conversation-a-desktop.png) |
| [Conversation list (phone)](screens/15-messages-list-phone.png) | [Conversation with back arrow (phone)](screens/16-messages-conversation-phone.png) |
| [Non-participant administrator: Page not found (desktop)](screens/17-messages-admin-not-found-desktop.png) | [Settings → Direct messages, on (desktop)](screens/18-messages-settings-desktop.png) |

Known cosmetic nit: on a conversation the breadcrumb reads *Messages › Messages* (the shared breadcrumb resolver has no label for the conversation id; left alone to keep shell edits minimal).

## v0.12.2: deleting (owner request, 2 Dec 2026)

Built on `release/v0.12.0` (merged at `6885fc0`). **No migration**: the existing `leftAt` / `joinedAt` columns carry it.

| Check | Result |
|---|---|
| Unit tests | **1,793 passed** (278 files), messages 43 (was 37). New: only the sender deletes, at any age (a 90-day-old message), the ciphertext is erased and the other person gets a tombstone; nobody else (another participant: refused; an administrator: 404); deleting a one-to-one hides it for you only, the other keeps every message, and writing again (by either side) brings it back with the new messages only; the last person to delete erases the conversation, its messages, participant rows and data key — and nothing else; groups: leaving shows the line, the last one out erases it; a non-participant administrator gets 404 from `DELETE /api/messages/conversations/<id>` and changes nothing; audit `LEAVE` / `SHRED` are metadata only |
| Typecheck, lint | pass; 0 lint errors, none in changed files |
| Staging E2E | Image `turhc-connect-app:phase-f-dm` (`safe-build.sh`), fresh `refresh-staging.sh`, then `run-e2e.sh` with `E2E_SPECS=e2e/staging-messages.spec.ts` under the staging lock (2 Dec 2026 02:05 UTC). **Phase 1: 6 / 6.** Then `run-e2e.sh` made that test conversation an hour old in the staging database (staging test data only) and ran **phase 2, `e2e/staging-messages-delete.spec.ts`: 3 / 3** — A deletes their hour-old first message → B sees *Message deleted* (and the API gives B `body: null, deleted: true`); A deletes the conversation → gone from A's list and 404 for A, still in B's list with the replies and "Only the 2 of you"; B deletes it → gone for B. **Database check by id afterwards: 0 rows** left in `message_conversations`, `message_conversation_keys`, `message_participants` and `direct_messages`. Its audit trail: `CREATE`, 3 × `SEND`, 2 × `DELETE`, `LEAVE`, `SHRED` — ids and counts only. |
| Full staging run on the same build | 37 / 39: every messages test passed; 2 failures in other specs — *announcements: a never-published draft can be deleted* (from `release/v0.12.0`; it expects HTTP 404 from a page, but with the root `loading.tsx` a page's `notFound()` streams with status 200 — the same nuance described above) and *pay runs … ACH preview* (`net::ERR_TOO_MANY_RETRIES`, a browser network error). Neither touches messages; reported to the release session. |

`run-e2e.sh` now takes `E2E_SPECS="…"` to run a subset (default: all).

Screenshots (staging): [B sees A's hour-old message deleted](screens/19-messages-delete-old-message-b-desktop.png) · [B still has the conversation after A deleted it](screens/20-messages-after-a-deleted-b-desktop.png).

## Live updates and sidebar counts (owner requests, 2 Dec 2026)

**Live chat — short polling of an opaque version marker.** SSE was considered: a held connection per open tab through the edge proxy, plus an in-process fan-out, buys little at this size over a cheap poll, so the page polls instead (no new infrastructure).

- `GET /api/messages/version?conversation=<id>` returns two **16-character hashes and nothing else**: `list` (changes when any of your conversations changes, or your own read / mute state) and `conversation` (that one). **No text, names or ids of anyone else.** It needs a signed-in messages user like every messages API, and answers **404** for a conversation you are not a current participant of (administrators included) and while Messages is off.
- Every write bumps the conversation's `updatedAt`: send, delete a message, *mark read* (only when the read marker moves — that is how the sender's "seen" appears), and deleting a one-to-one for yourself. One indexed read per poll is enough.
- The page checks every **2.5 s** while the tab is visible, **5 s** after a quiet minute, **not at all while hidden** (an immediate check on return). It fetches the conversation or the list — the same participant-only endpoints as before — only when a marker changed, and tells the sidebar to refresh its counts when the list changed.
- **Load on staging (20 people, 2 minutes)**: opt-in spec `e2e/staging-messages-load.spec.ts` (`E2E_LOAD=1`) — 20 simulated people with a conversation open doing exactly the page's polling (version every 2.5 s, nav counts every 30 s) while two of them exchange a message every 10 s: **1,031 requests (8.6/s), p50 15 ms, p95 32 ms, max 178 ms, 0 errors**. The app container (`docker stats` every 4 s): idle ≈ 0 % CPU and 394 MiB; under that load **≈ 9 % of one CPU on average (peaks 44 %)** and **+66 MiB** (to 460 MiB of its 1.5 GiB limit), back to 395 MiB afterwards.

**Sidebar counts — one endpoint.** `GET /api/nav-counts` returns `{ inbox, messages, helpRequests, helpDesk, announcements }` (numbers only; `null` = no badge / item not for you). The sidebar polls it every **30 s** while visible, on every navigation, when the tab comes back, and immediately after actions (`inbox:changed`, `messages:changed`, `nav-counts:changed`); this replaced the separate Inbox and Messages polls. Each source is computed independently (one failing shows no badge rather than breaking the rest).

| Item | Count | Clears when |
|---|---|---|
| Inbox | unread *To do* items (as before) | the item is opened / acted on |
| Messages | unread messages, muted conversations excluded; `null` hides the item while Messages is off | the conversation is read |
| Help & requests | your own requests (not closed) with activity you have not read (desk replies, status changes) | you open the request |
| Help desk | active tickets in your desks' queues that are unassigned or assigned to you and unread by you; confidential tickets only for confidential handlers (the desk queue's own visibility rule, `deskWhere`) | you open the ticket |
| Announcements | announcements you still have to acknowledge | you acknowledge |

Board members get no Messages, Help or Announcements counts.

**Notification bell**: a 40 px outline button like the search field (it was 32 px ghost on wide screens), 20 px icon, and the count on the button's corner up to *99+* (it used to clip at *9+*). Screenshots: [header bell and sidebar counts](screens/21-header-bell-and-sidebar-counts-desktop.png) · [live conversation (phone)](screens/22-messages-live-phone.png).

**Verification** (image built with `safe-build.sh`; staging under the lock, 2 Dec 2026 02:30 UTC): unit tests **1,800 passed** (279 files; new: version markers change on send / read / delete and never carry text, 404 for non-participants and while off; nav-count rules); typecheck and lint clean. Staging: full suite **39 / 40** — the only failure is again *announcements: a never-published draft can be deleted* (expects HTTP 404 from a streamed page; not messages). Messages run: **7 / 7** including the new live test (B's message reached A's open conversation in **2.8 s**; then *seen* and a deletion, all without a reload), phase 2 **3 / 3**, **0 rows** left by id; load run as above.

## Bugs found and fixed during verification

- **Same-millisecond ordering**: a message created in the same millisecond as the recipient joined, or as a read marker, was not counted as unread. Message times now strictly increase within a conversation, and *mark read* records the newest message's time.
- **Sidebar badge kept a request open**: on a 404 (Messages off) the hook did not read the response body, so pages never went network-idle (the first staging run's baseline and critical specs timed out). The hook now always reads the body.
- **DELETE refused**: the API helper required a JSON content type on every write, so deleting a message (no body) got 415. Now only POST / PUT / PATCH need JSON; the cross-site refusal still applies to all writes. Unit-tested.

## Not in this step

- Attachments (after upload malware scanning, Phase F step 6).
- Adding people to an existing group, renaming a group, reactions, editing, message search.
- Server-sent events (polling is enough at this size).
- A data-key rotation per conversation (the key version is stored, so it can be added later without a migration).
