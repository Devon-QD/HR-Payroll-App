# Board members are payroll-only payees

Owner decision, 2 Dec 2026. The Board is the company's central authority. The app only **pays** Board members (PAYE only; they are already exempt from NIS and Health Surcharge). It does no HR work for them.

- **No app login.** A user linked to a Board employee cannot sign in, and an existing session stops working. Accounts are **not** changed by code: deactivating them is a separate, owner-approved step (see [Accounts the deactivation step will affect](#accounts-the-deactivation-step-will-affect)).
- **Hidden from People by default.** HR (`people.manage`) gets an **Include Board members** chip, kept in the URL (`includeBoard=1`) like the other filters.
- **Home: Payroll → Board members** (`/payroll/board`), with a payroll-only Board record.
- **Pay is unchanged.** Pay runs include Board members exactly as before. The payslip replay below shows identical figures.
- **No data changes.** No migrations; no existing row is changed or deleted.
- **Exception: assets** (owner follow-up, 2 Dec 2026, after v0.14.0). Board members may hold company assets, and those are tracked. See [Assets: Board-inclusive](#assets-board-inclusive).

## One rule

`src/modules/hr/lib/staff-only.ts`:

| Helper | Use |
|---|---|
| `staffOnlyEmployeeWhere()` | Spread into an employee where, or use as a relation filter. Keeps everyone but the Board. `{ includeBoard: true }` returns `{}` (People chip). |
| `staffOnlyUserWhere()` | Users not linked to an employee, plus users linked to staff. |
| `boardOnlyEmployeeWhere()` | Payroll → Board members only. |
| `isBoardMember()` / `isStaffMember()` | The same rule for one record. |

The older `hrManagedEmployeeWhere` / `isHrManagedWorkforce` (leave, accruals, inbox) are now thin aliases of this rule, and their 20 call sites use `staffOnlyEmployeeWhere()` directly.

### Guard test

`src/modules/hr/lib/staff-only-guard.test.ts` scans every data loader (`src/modules/**/data`, `src/core/dashboard`) for Prisma reads of `hr.employees`:

- employee list reads (`findMany`, `findFirst`, `count`, `groupBy`, `aggregate`)
- `employees` relation reads and `_count`s (departments, positions, workflow profiles)
- user reads that go through the employee

Each must apply the staff filter or carry `// board-allowed: <reason>` in the call or on the three lines above it. Point lookups by key (`findUnique`) are exempt. Payroll loaders say `// board-allowed: payroll pays Board members (PAYE only)`. Single-record-by-id reads say so too. The test also checks the scan still finds more than 40 reads, so it cannot pass by matching nothing.

## Where Board members appear now

| Screen / job | Board members | How |
|---|---|---|
| **Sign-in** (`/login`, two-step) | Refused: "This account has no access. Board members are paid through payroll only and do not sign in to the app." | `login.ts` after the correct password (like other status messages); audit `LOGIN_FAILED`, outcome `board_no_access` |
| **Existing sessions** | Treated as signed out on the next request | `getCurrentUser()` returns null; one audit event per refused session (outcome `board_no_access_session`); the session row is not changed |
| New user accounts | Never created | `provisionEmployeeUser` throws `BoardMemberNoLoginError`; saving a new Board member keeps the personal email as contact only; `seed-employee-users.ts` skips Board |
| Position role sync | No roles granted or revoked | `syncEmployeeAccessRoles` returns early for Board |
| Administration → Access: link a user to an employee | Board members not offered; linking refused | `getLinkableEmployees`, `save-user-access` (an existing link can still be saved, e.g. to disable it) |
| **People** (`/people`) | Hidden by default. HR's **Include Board members** chip shows them (and a Board members segment) | `getEmployees({ includeBoard })`; the page honours the chip only for `people.manage` |
| People live search, **command palette** (`/api/people/search`) | Hidden | `searchEmployeeDirectoryLive` |
| HR employee record `/people/employees/[id]` and its HR tabs (documents, history, assets, appraisals, lifecycle, job description, qualifications, training, credentials, assignments, contracts list, payroll tab) | Redirect to `/payroll/board/[id]` | `redirectBoardMemberRecord()` |
| Engagement contract pages, edit form | Still reachable (the Board engagement sets the fee) | unchanged |
| **Structure**: departments, positions (counts and holders), department and position pages | Hidden | `get-people-structure.ts` |
| **Org chart** | Names hidden; the Board stays as one governance unit with no names | `get-organization-chart.ts` (assignment holders) |
| Position assignment picker | Hidden | `get-employee-assignments.ts` |
| **Dashboard** headcount tile | Staff only ("Staff"; no "+ n board members") | `get-dashboard-summary.ts` |
| Dashboard "Needs you": leave, contracts ending, probation ending, on leave today | Hidden (kept) | `get-operational-home.ts` |
| Dashboard birthdays / work anniversaries | Not shown by the dashboard today | — |
| Team space, team documents, leave calendar (manager views) | Hidden | `get-manager-team-space.ts`, `get-team-documents.ts`, `get-leave-calendar.ts` |
| Leave: requests, approvals, balances, accruals, carry-forward, forfeiture, routing preview, new request | Hidden / refused (kept) | existing exclusion, now through the one rule |
| Leave workflow profiles (member counts) | Staff only | `get-leave-workflow-profiles.ts` |
| **Workflow routing** | Board never routes or approves (kept) | `route-resolver.ts` excludes Board itself; its loader carries `board-allowed` so the resolver can explain it |
| Reporting line / supervisor / pipeline assignee resolution | Board holders skipped | `resolve-employee-supervisor.ts`, `resolve-leave-reporting-line.ts`, `resolve-leave-category-pipeline-assignees.ts` |
| Employee file completeness | Staff only (was already `EMPLOYEE` only) | `get-org-employee-file-completeness.ts` |
| **Onboarding / offboarding** queue (`/people/lifecycle`) | Hidden | `getOrgLifecycleQueue` |
| Start onboarding / offboarding | Refused with the Board message | `manage-employee-lifecycle.ts` |
| Lifecycle task reminders (job) | Skipped | `notify-lifecycle-task-reminders.ts` |
| Probation-ending, contract-expiry, appraisal reminders (jobs) | Skipped (kept) | existing exclusion |
| Gratuity-ending reminders (job) | Skipped | `notify-gratuity-ending.ts` |
| Appraisals: supervisor picker | Staff only | `get-performance-appraisals.ts` |
| **Contracts** monitoring (`/contracts`) | Hidden | `getContractMonitoringDashboard` |
| **Asset** assignment picker, lookup, register, asset detail, movement history | **Included**, with a "Board" chip (see [Assets](#assets-board-inclusive)) | `getAssetAssignEmployees` (`board-allowed`), `asset-holder.ts` |
| **Asset reports**: register, outstanding returns, warranty | **Included**, with a Holder type filter (All / Staff / Board) | `get-asset-reports.ts` |
| **HR reports**: headcount, starters and leavers, contract type mix, contract expiry, leave balances, leave register | Hidden | report loaders |
| Payroll reports: prior-employment exceptions, NIS detail, payment exceptions, payslip delivery | Included (PAYE payees) | `board-allowed` |
| Announcements audience, help desk, messages | Excluded (already; verified) | `announcement-audience.ts`, `help-desk-directory.ts`, `messages-service.ts` |
| **Inbox** | Hidden (leave items, decisions, digest) | `get-inbox.ts`, `send-inbox-digest.ts` |
| Audit log labels | Names still resolve for ids already in the log | `board-allowed` |
| **Payroll → Board members** (`/payroll/board`) | **Listed**: name, fee, PAYE status, last payslip | new `get-board-members.ts`, CollectionTemplate + DataTable |
| **Board record** (`/payroll/board/[id]`, `/payslips`, `/assets`) | Band with name and a "Board member" chip; quick facts (contact, assets held, bank masked, payroll profile); tabs **Payroll**, **Payslips** and **Assets** | `board-member-record.tsx` |
| Payroll setup `/payroll/employees/[id]` | Included; uses the Board band instead of the HR employee tabs | unchanged forms |
| Readiness, salaries, pay runs, paysheets, payslips, ACH, remittance, what-if, gratuity accruals | Included exactly as before | `board-allowed` |
| **Posted payroll register** (Reports → Posted payroll, screen and Excel) | Included, with **Staff subtotal** and **Board fees** subtotal rows above the unchanged grand total | `payroll-register-document.ts` |

## Assets: Board-inclusive

Owner follow-up, 2 Dec 2026 (after v0.14.0): Board members may hold company assets, and those must be tracked. Everything else stays payroll-only.

| Where | What Board members get | How |
|---|---|---|
| Board record → **Assets** tab (`/payroll/board/[id]/assets`) | Same list and actions as the employee Assets tab: assigned assets, assign from the pool, **Return** (today, back to the pool), and the **assignment history**. Quick facts show **Assets held: N**. The HR `/people/employees/[id]/assets` redirects here. | `app/payroll/board/[id]/assets/page.tsx` |
| Who sees which tabs | Payroll staff: Payroll and Payslips. The Asset Officer (`assets.view` / `assets.manage`): Assets, without bank or payroll details. Both: all three. | `requireBoardRecordAccess()` |
| Asset assignment picker | Board members listed with "· Board", a search box (name, number or "board"), and a Board chip under the chosen person. Assign, transfer, return and lookup work as for staff. Bulk receive puts stock in the pool and has no person. | `asset-assign-return-forms.tsx`, `employee-label.ts` |
| Asset register (`/assets`), asset detail, movement history, lookup | Board holders by name with a **Board** chip; links go to the Board record's Assets tab. Asset detail shows "Held by Board member". The register export has a Holder type column. | `board-holder-chip.tsx`, `asset-holder.ts` |
| Asset reports: register, outstanding returns, warranty | Board-held assets included. **Holder type: All / Staff / Board** (default All), kept in print and Excel. Unassigned has no holders, so no filter. | `get-asset-reports.ts`, `asset-holder-report-ui.tsx` |
| Outstanding returns: term flags | Anything a Board member holds is listed and flagged when they **left** (terminated / retired / inactive, or a past termination date), their **term ended** (engagement expired or terminated, or its end date passed), or it **ends within 30 days**. A "Board term flags" count sits in the summary. | `boardTermState()` |
| Term ends / Board member leaves | No HR lifecycle. The Asset Officer (`assets.manage`; `assets.view` if nobody manages) gets an alert listing the assets still held, linking to the Board record's Assets tab. Sent right after the engagement is closed or the member is saved as left, and by the daily job `board-asset-return-alerts` (which also catches contracts that expire on their own). One alert per member and term state. | `notify-board-asset-returns.ts` |
| Receipt acknowledgement, reminders | Board members have no login, so nothing asks them to acknowledge (the self-service receipt badge never shows for Board holders; asset detail says so). Loan-overdue and warranty reminders already go to the Asset Officer, never to the holder. | — |

Proof (2 Dec 2026, branch `claude/board-assets`, image `turhc-connect-app:board-assets`):

| Check | Result |
|---|---|
| Unit tests | **290 files, 1,882 tests passed**, including the asset guard and `asset-holder.test.ts` (holder filter, picker search, term states) |
| Typecheck / lint | 0 errors / 0 errors |
| Staging E2E, full suite after a fresh refresh | **53 passed**, then messages phase 2 **3 passed** |
| `staging-board.spec.ts`, new test | A new pool asset is lent to a Board member through the searchable picker (Board label and chip), the asset shows "Held by Board member", the Board record's Assets tab lists it and "Assets held" goes up by one; it is in the register report with holder type Board (not Staff) and in outstanding returns with the Board chip; **Return** on the Board record brings the count back and the asset is Available again |

| | |
|---|---|
| ![Board record, Assets](board-record-assets.png) | ![Outstanding returns, Board](board-asset-outstanding-returns.png) |

(The screenshots come from a retry run, so they show three test loans.)

There is no "deactivate payroll profile" action in the app (`PayrollProfile` has no active flag), so the alert hooks are the engagement close, the employee save (status or termination date), and the daily job.

The guard test now also checks that the asset loaders do **not** apply the staff filter, and that each employee read there says `// board-allowed: assets are tracked for Board members (owner decision 2 Dec 2026)`. Everything else keeps the guard.

## Proof

All on 2 Dec 2026, branch `claude/board-payroll-only-9f7b59`, image `turhc-connect-app:board-payroll-only` (built with `safe-build.sh`).

| Check | Result |
|---|---|
| Unit tests (`vitest run`) | **287 files, 1,848 tests passed**, including the guard test and new tests for the rule, the sign-in check and the register subtotal |
| Typecheck (`tsc --noEmit`) | 0 errors |
| Lint (`eslint .`) | 0 errors (44 warnings, all already there) |
| Staging E2E, full suite after a fresh refresh (`deploy/staging/run-e2e.sh --baseline`) | **49 passed**, then messages phase 2 **3 passed** |
| New spec `e2e/staging-board.spec.ts` | 5/5: Board sign-in refused; absent from People by default and present with the chip (kept in the URL across a reload); absent from the structure chart and page, people search and the dashboard headcount (equals the staff count from the database); listed on Payroll → Board members (8); the Board record has exactly the Payroll and Payslips tabs, and the HR record and its tabs redirect to it |

### Payslip replay: identical

`scripts/replay-statutory-settings.ts` (read-only) run twice against the freshly refreshed staging database: once with the v0.13.0 code (`9977d15`) and once with this branch. Compared item by item (amounts stay in a private temp folder; counts only here):

| Replayed | Entries | Identical | Board entries identical |
|---|---|---|---|
| Posted payslips recomputed as a draft pay-run recalculation | 67 | **67** | **24 / 24** |
| Live previews, Dec 2026 (active payroll payees) | 19 | **19** | **8 / 8** |
| Live previews, Jan 2027 | 19 | **19** | **8 / 8** |
| Contract gratuity estimates | 10 | **10** | 0 (no Board contract is gratuity-eligible) |
| What-if (draft = current) equals the live figures | 67 rows, 4 periods | 67 on both builds | — |

Recompute equal to the stored posted snapshot: 65 / 67 on **both** builds (the same 2 pre-existing differences recorded in Phase E). The previews include all 8 Board members, so pay runs still pick them up.

### Screenshots (staging, fictional names)

| | |
|---|---|
| ![Sign-in refused](board-login-refused.png) | ![People, default](board-people-default.png) |
| ![People with the chip](board-people-included.png) | ![Dashboard](board-dashboard.png) |
| ![Payroll → Board members](board-payroll-list.png) | ![Board record, Payroll](board-record-payroll.png) |
| ![Board record, Payslips](board-record-payslips.png) | ![Structure chart](board-structure-chart.png) |

### Test harness note

The staging help-desk spec picked an HR Officer who enrolled an authenticator app in production on 1 Dec 2026, so it stopped at the second sign-in step. `run-e2e.sh` now prefers a qualifying user without an authenticator (the same pick as before when nobody has one). Not related to the Board change.

## Accounts the deactivation step will affect

**6 user accounts**, all `ACTIVE` and enabled, are linked to Board members. Not in the repository: the list (user id, status, active flag, linked employee id; **ids only, no names or emails**) is in `~/.config/hr-staging/board-user-accounts.txt` (mode 600) on the server. It was taken from the staging copy of last night's production backup, so the ids are production's. Production itself was not queried.

These accounts are blocked at sign-in now. Nothing in this change deactivates them: that is the main session's step, with the owner's approval.
