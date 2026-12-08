# EdgeConnect hybrid shell — implementation report

Branch `claude/hybrid-shell`, cut from `feature/tt-paye-phases` at v0.73.0 (`f6abe24`).
Tested on the staging host against the staging database. **Not released, not deployed to production.**

## What changed

The single left sidebar is replaced by a four-part shell, styled on the concept the owner supplied:

| Region | Size | What it does |
|---|---|---|
| Global header | 56px | Navigation toggle, EdgeConnect lockup + environment badge, breadcrumbs and record pager, search (Ctrl/⌘ K), New, Messages, notification bell, focus toggle, account menu |
| App rail | 72px | Switches between applications: Home, Me, People, Finance, Assets, Registry, Insights, then All apps and Settings at the foot |
| Context panel | 224px | The selected app's own pages, in labelled groups (MANAGEMENT, LEAVE, RECORDS…) |
| Workspace | Remaining width | The page itself; the lightest layer |

All four are driven by **one registry**, `src/config/app-modules.ts`. The rail, context panel, tablet flyout, phone drawer, All apps launcher and the command palette's *Applications* and *Navigate* groups all read from it. There is no second navigation list to keep in step.

### Navigation modes (per person, remembered)

* **Rail and panel**: the default on screens 1100px and wider.
* **Rail only**: the panel folds away. Clicking the open app, or the header toggle, opens the panel as a flyout over the page.
* **Focus**: hides the rail and panel. Use the header button or Ctrl+Shift+\\.
* Ctrl+\\ shows or hides the panel.

The choice is stored in the `nx-nav-mode` cookie, so the server renders it on first paint with no jump. The account menu offers the same three choices.

| Width | Behaviour |
|---|---|
| ≥ 1100px | Rail and docked panel |
| 768–1099px | Rail; the panel opens as a flyout |
| < 768px | Header only; the toggle opens a drawer with the rail and panel side by side |

### Per-app navigation memory

* Each app remembers the last page opened in it. Clicking that app in the rail returns there; clicking the app you are already in goes to its start page.
* Memory survives refresh and is stored per user in `localStorage` (`ec-shell:v1:<userId>`).
* Deep links, back and forward all select the right app and link. Every update comes from the URL.
* A page reachable from two apps (for example Payroll settings from Finance or from Settings) stays in the app it was opened from.
* A page that turns out to be *Page not found* (for example a deleted record) is never remembered. Print routes, other users' paths and pages the viewer can no longer open are never restored.

### All apps launcher

* Lists recent apps and every app the viewer can open, each with a description.
* Pin and unpin apps on the rail.
* Reorder the rail by drag and drop, or with the up and down buttons (keyboard and screen-reader friendly, with spoken confirmations).
* Reset restores the default rail.
* An unpinned app still appears on the rail, dashed, while it is open.

### Permissions

Each app and link carries the same permission codes as the page it opens, taken from the existing `navigation.config`, `settings-nav.config`, the Me tab rules, `getAssetAccess` and the report catalogue. A unit test keeps report categories equal to the report catalogue.

An app with no visible links is left off the rail. Board members never see HR-only links.

**This is display only.** Every page and action still makes its own server-side checks, unchanged.

### Look and feel

* The design is built on the existing theme tokens. The rail and panel are slightly darker tonal layers over the mica background, and the workspace is the lightest layer.
* Each app has a subtle accent, used for its rail tile and the active link tint.
* Every organisation palette and dark mode work.
* Motion uses the existing `--motion-*` timings and switches off under both the system *reduce motion* setting and the app's own motion preference.

### Kept as they were

* The EdgeConnect lockup and the STAGING badge.
* The product signature ("A product of Inverted Edge Solutions Limited", © current year, dynamic version), now at the foot of the account menu.
* Area colours, density, colour scheme, the announcement banner, page transitions, record tabs and all page content.
* The module tab strips (Payroll, Assets) hide only while the docked panel already shows the same links, and reappear in rail-only, focus, tablet and phone layouts.

### Fixed along the way

* Registry references were never shown in command palette results. The *References* group was missing from the palette's group list.
* Header controls using Tailwind's responsive `hidden` classes were overridden by the shell's button class. The search icon showed twice on desktop and the avatar was pushed off-screen on phones. These now use plain CSS breakpoints.
* The account avatar falls back to initials when the photo file is missing. On staging the photo record exists but the file does not, which showed a broken image.

### No database change

Preferences live only in a cookie (mode) and per-user `localStorage` (pins, order, recents, memory). No migration and no data touched.

## Old sidebar → new home

| Old sidebar item | Now |
|---|---|
| Home › Dashboard (`/`) | Home › Overview |
| Home › Messages | Home › Messages, plus the header Messages button with its count |
| Home › Announcements | Home › Announcements |
| Home › My Profile | **Me** app (profile tabs, plus My work and Security) |
| People › People | People › Employees |
| People › Contracts | People › Contracts |
| People › Cases | People › Cases |
| People › Appraisals | People › Appraisals for HR; Me › Appraisals for everyone else |
| Finance › Payroll | **Finance** app |
| Finance › Assets | **Assets** app |
| Finance › Reports | **Insights** app |
| Organisation › Registry | **Registry** app (named as the organisation calls it) |
| Organisation › Settings | **Settings**, anchored at the foot of the rail, with the full settings catalogue in its panel |
| Sidebar user card | Header account menu |

## Route map (from the registry)

Generated from `APP_MODULES` for a viewer with every permission. Each person sees the subset their permissions allow.

### Home

Owns: `/`, `/messages/…`, `/announcements/…`, `/notifications/…`, `/sign-off/…`, `/guides/…`, `/whats-new/…`, `/comments/…`. An app with no visible links is left off the rail.

| Group | Link | Route | Who sees it |
|---|---|---|---|
| Activity | Overview | `/` | Everyone signed in |
| Activity | Notifications | `/notifications` | Everyone signed in |
| Activity | Messages | `/messages` | Everyone signed in; hidden for Board members; count: messages |
| Activity | Announcements | `/announcements` | Everyone signed in; count: announcements |
| Help | Guides | `/guides` | Everyone signed in |
| Help | What's new | `/whats-new` | Everyone signed in |

### Me

Owns: `/me/…`, `/account/…`, `/expenses/…`. An app with no visible links is left off the rail.

| Group | Link | Route | Who sees it |
|---|---|---|---|
| Profile | My profile | `/me` | Same rules as the My Profile tabs (`filterMeProfileTabs`) |
| Profile | Team | `/me/team` | Same rules as the My Profile tabs (`filterMeProfileTabs`) |
| Profile | Leave | `/me/leave` | Same rules as the My Profile tabs (`filterMeProfileTabs`) |
| Profile | My documents | `/me/documents` | Same rules as the My Profile tabs (`filterMeProfileTabs`) |
| Profile | Contracts | `/me/contracts` | Same rules as the My Profile tabs (`filterMeProfileTabs`) |
| Profile | Assets | `/me/assets` | Same rules as the My Profile tabs (`filterMeProfileTabs`) |
| Profile | Pay | `/me/payslips` | Same rules as the My Profile tabs (`filterMeProfileTabs`) |
| Profile | History | `/me/history` | Same rules as the My Profile tabs (`filterMeProfileTabs`) |
| Profile | Job description | `/me/job-description` | Same rules as the My Profile tabs (`filterMeProfileTabs`) |
| My work | Appraisals | `/appraisals` | `people.profile.view_own`; hidden when the viewer also has `people.manage`; hidden for Board members |
| My work | Team letters | `/people/team-documents` | `people.profile.view_own`; hidden for Board members |
| My work | Security & sign-in | `/account/security` | Everyone signed in |

### People

Owns: `/people/…`, `/contracts/…`, `/cases/…`, `/appraisals/…`, `/documents/…`, `/change-requests/…`. An app with no visible links is left off the rail.

| Group | Link | Route | Who sees it |
|---|---|---|---|
| Management | Employees | `/people` | `people.directory.view`, `people.manage` |
| Management | Organisation | `/people/structure` | `people.directory.view`, `people.manage` |
| Management | Contracts | `/contracts` | `contracts.view`, `contracts.manage`, `people.manage` |
| Management | Appraisals | `/appraisals` | `people.manage`; hidden for Board members |
| Management | Cases | `/cases` | `cases.manage`; hidden for Board members |
| Leave | Leave requests | `/people/leave` | `leave.approve`, `leave.manage`, `people.directory.view` |
| Leave | Approvals | `/people/leave/approvals` | `leave.approve`, `leave.manage` |
| Leave | Who's out | `/people/leave/calendar` | `leave.manage`, `leave.approve`, `people.directory.view` |
| Leave | Balances | `/people/leave/balances` | `leave.manage`, `people.manage`, `leave.approve` |
| Records | Employee documents | `/people/documents` | `people.manage` |
| Records | Hire / exit queue | `/people/lifecycle` | `people.manage` |
| Records | Change requests | `/people/change-requests` | `people.manage` |
| Records | Drafts | `/people/drafts` | `people.manage`, `people.intake.submit` |
| Records | Expense claims | `/payroll/expenses` | `people.manage`; hidden when the viewer also has `payroll.view`, `payroll.setup`, `payroll.manage` |

### Finance

Owns: `/payroll/…` · app needs `payroll.view`, `payroll.setup`, `payroll.manage`. An app with no visible links is left off the rail.

| Group | Link | Route | Who sees it |
|---|---|---|---|
| Payroll | Readiness | `/payroll` | `payroll.view`, `payroll.setup`, `payroll.manage` |
| Payroll | Pay runs | `/payroll/runs` | `payroll.view`, `payroll.setup`, `payroll.manage` |
| Payroll | Salaries | `/payroll/salaries` | `payroll.view`, `payroll.setup`, `payroll.manage` |
| Payroll | Board members | `/payroll/board` | `payroll.view`, `payroll.setup`, `payroll.manage` |
| Payments | Expense claims | `/payroll/expenses` | `payroll.manage`, `people.manage` |
| Payments | Gratuity | `/payroll/gratuity` | `payroll.view`, `payroll.setup`, `payroll.manage` |
| Payments | Bank changes | `/payroll/bank-changes` | `payroll.bank_accounts.update`, `payroll.manage` |
| Statutory & reports | Statutory settings | `/payroll/settings` | `payroll.view`, `payroll.setup`, `payroll.manage` |
| Statutory & reports | Payroll reports | `/reports?category=payroll` | `reports.view`, `payroll.view`, `payroll.setup`, `payroll.manage`, `payroll.prior_employment.verify` |

### Assets

Owns: `/assets/…` · only when the assets feature is on. An app with no visible links is left off the rail.

Links come from the server (`getShellServerNav` → `getAssetAccess`), already filtered by asset access. As seen by a super admin on staging:

| Link | Route |
|---|---|
| Register | `/assets` |
| Locations | `/assets/locations` |
| Departments | `/assets/departments` |
| Verification | `/assets/verifications` |
| Find by tag | `/assets/by-tag` |
| Bulk receive | `/assets/receive` |
| Drafts | `/assets/drafts` |
| Asset reports | `/reports?category=assets` |
| Groups and categories | `/assets/setup` |
| Usage and ownership | `/assets/setup/lists` |
| Access | `/assets/access` |
| Classify records | `/assets/setup/classify` |

### Registry

Owns: `/registry/…` · only when the registry feature is on. An app with no visible links is left off the rail.

| Group | Link | Route | Who sees it |
|---|---|---|---|
| References | Register | `/registry` | `registry.generate`, `registry.view_department`, `registry.view`, `registry.manage` |
| References | Generate reference | `/registry/new` | `registry.generate` |
| Setup | Reference types | `/settings/registry` | `registry.manage`, `registry.numbering.manage` |

### Insights

Owns: `/reports/…`. An app with no visible links is left off the rail.

| Group | Link | Route | Who sees it |
|---|---|---|---|
| Overview | All reports | `/reports` | `reports.view`, `payroll.view`, `payroll.setup`, `payroll.manage`, `payroll.prior_employment.verify`, `contracts.view`, `contracts.manage`, `leave.approve`, `leave.manage`, `people.directory.view`, `people.manage`, `assets.view`, `assets.manage`, `administration.view` |
| Overview | Overview | `/reports/overview` | `reports.view`, `administration.view` |
| Overview | Insights | `/reports/insights` | `reports.view`, `administration.view` |
| Reports | People & HR | `/reports?category=people` | `reports.view`, `contracts.view`, `contracts.manage`, `leave.approve`, `leave.manage`, `people.directory.view`, `people.manage` |
| Reports | Payroll | `/reports?category=payroll` | `reports.view`, `payroll.view`, `payroll.setup`, `payroll.manage`, `payroll.prior_employment.verify` |
| Reports | Assets | `/reports?category=assets` | `reports.view`, `assets.view`, `assets.manage` |
| Reports | Administration | `/reports?category=administration` | `reports.view`, `administration.view` |

### Settings

Owns: `/settings/…`, `/administration/…`. An app with no visible links is left off the rail.

Built from `filterSettingsGroups` (the existing Settings catalogue), so it shows exactly the settings pages the viewer could already open from /settings.

| Group | Links |
|---|---|
| — | All settings |
| Organization | Company profile, Appearance, Reference numbers, Departments & positions |
| Workflows & Approvals | Approval policies, Leave approval & forfeiture, Leave approval routing, Leave workflow profiles, Contract approval workflow |
| Registry & Numbering | Registry, Destinations & categories, Import an earlier register |
| People & HR | Employment configuration, Allowance categories, Letter templates, Job description library |
| Leave | Leave types, Leave year, Public holidays |
| Payroll & Tax | Statutory overview, Employer filing details, Accounting export, TD4 pay items, NIS contribution classes, NIS Class Z & eligibility, Income tax (PAYE), Health Surcharge, Gratuity policy, Recurring deductions & earnings, Payslip appearance |
| Banking & Payments | Banks, ACH bank routing, ACH salary file format, Payment file formats |
| Notifications | Outgoing email (SMTP), Direct messages, Help desk |
| Users & Access | Users, Roles & permissions, Access review, Role migration |
| System | Advanced settings, Email delivery log, System health, Backups, Two-step verification, Deleting records, Audit trail |
| About | What's new |


## Testing (real results)

All testing ran on the staging host: a dev server built from this branch, using the staging database (v0.73.0 data). Production was not touched.

| Check | Result |
|---|---|
| Unit tests (`vitest run`) | 374 files, **2654 passed**, 33 skipped (database tests, as usual) |
| Registry tests (`app-modules.test.ts`) | 14 passed |
| Typecheck (`tsc --noEmit`) | Clean |
| Lint on changed files | 0 errors; 8 `set-state-in-effect` warnings (effects that sync with media queries, storage and route changes) |
| New spec `staging-shell.spec.ts` | 4/4 passed: deep links, memory, back/forward, shared pages, modes, launcher, keyboard, palette, tablet flyout, phone drawer |
| Updated specs: brand, logo, organisation, assets-page, board, messages, messages-delete, helpdesk | All passed (48 tests, 1 skipped by design) |
| Other navigation-heavy specs: critical, record-tabs, me-tabs, motion, communication | All passed. `record-tabs` needed `data-nav-area` restored on the shell, which is done |
| Every context-panel link, per role | Opened without error or *Page not found* for employee, asset officer, finance/leave approver, HR admin + asset officer, and super admin (about 160 links) |
| Behaviour probe | 31/31 passed |
| Phone (390px), tablet (900px), laptop (1280px) | No horizontal scroll. The drawer and flyout open, switch app, close on navigate and on Escape, and return focus to the toggle. Header targets are ≥ 24px |
| Contrast (WCAG 1.4.3) | Six palettes × light/dark: active link, links, group labels, rail labels and breadcrumbs all ≥ 4.5:1. Rail labels were 4.15:1 and were fixed |
| Reduced motion | Transitions off. An earlier draft hid the panel under reduced motion; that was caught and fixed |

### Production build on staging (2026-12-08)

A production image of this branch (`turhc-connect-app:hybrid-shell`) was built through `safe-build.sh` and run on staging with refreshed data:

| Run | Result |
|---|---|
| Full default `run-e2e.sh` suite plus `staging-shell.spec.ts` | **176 passed**, 4 skipped (as on releases), 0 failed after the fixes below |
| Asset-platform specs (asset-platform, departments, locations) | 15 passed |
| `staging-classify.spec.ts` alone on fresh staging | 3 passed, 1 skipped (the fresh data already holds asset categories) |
| Unit tests after the fixes | 2654 passed |

**Regression found and fixed.** The first full run had 5 failures (approvals, cases, employment-config, expenses, year-end), all strict-mode violations: some pages briefly existed twice.

React gives up hydrating a streamed page when any context above it changes before that page's content has arrived, even in a transition. It then renders the page again on the client, and for a moment the server copy and the client copy coexist. The old sidebar hydrated slowly enough to hide this; the lighter shell exposed it.

A logging copy of React's development build named the contexts involved: the bell (`NotificationProvider`), the shell, and the breadcrumb label registry. Each now provides a store that never changes, and only the components that use it (bell, header, rail, panel, palette, Messages) subscribe with `useSyncExternalStore`. Across 20 representative pages, no context reaches a page that is still loading, and `/me/expenses`, which client-rendered on most loads before the fix, now hydrates every time.

The same fix removes the doubling that made `staging-sign-off.spec.ts` flaky; it passes in the full run.

### Known limitations and follow-ups

* The Me profile tabs remain on the profile page as well as in the Me panel, because they belong to the record frame.
* Navigation mode is one setting for all apps, not per app, so the layout doesn't shift as you move between apps.
* Pins, order and memory are per browser. They are not synced across devices, since that would need a database table.
* `navigation.config.ts` stays because breadcrumbs and an access test use it. The old `app-sidebar`, `sidebar-user-card` and `app-header` components are deleted.

## Screenshots

| Before | After |
|---|---|
| ![](screenshots/before_admin_desktop_home.jpg) | ![](screenshots/after_admin_desktop_home.jpg) |
| ![](screenshots/before_admin_desktop_assets.jpg) | ![](screenshots/after_admin_desktop_assets.jpg) |
| ![](screenshots/before_admin_desktop-dark_home.jpg) | ![](screenshots/after_admin_desktop-dark_home.jpg) |
| ![](screenshots/before_employee_desktop_home.jpg) | ![](screenshots/after_employee_desktop_home.jpg) |
| ![](screenshots/before_admin_phone_home.jpg) | ![](screenshots/after_admin_phone_home.jpg) |

More: `concept_people.jpg`, `concept_dark_payroll_runs.jpg`, `mode_compact.jpg`, `mode_flyout.jpg`, `mode_focus.jpg`, `mode_launcher_after.jpg`, `mode_palette.jpg`, `tablet_flyout.jpg`, `phone_drawer_finance.jpg` and `palette_terracotta_dark.jpg` in `screenshots/`.

## Files

* New: `src/config/app-modules.ts` (+ test), `src/lib/shell/shell-preferences.ts`, `src/modules/shell/data/get-shell-server-nav.ts`, `src/components/shell/*` (context, header, rail, panel and flyout, launcher, account menu, phone drawer, forget-memory hook, `shell.css`), and `e2e/staging-shell.spec.ts`.
* Changed: `app/layout.tsx` (mode cookie + server nav), `app-providers.tsx`, `app-shell.tsx`, `command-palette.tsx`, the not-found state, the notification bell, the Payroll and Assets tab strips (`data-shell-duplicate-nav`), and seven e2e specs moved to the new selectors.
* Removed: `app-sidebar.tsx`, `sidebar-user-card.tsx` and `app-header.tsx`.
