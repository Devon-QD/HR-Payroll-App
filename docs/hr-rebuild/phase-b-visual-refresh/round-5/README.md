# Round 5: area colours, high-resolution displays and the account menu

Owner requests from 2 Dec 2026, built on `release/v0.14.0` (`017d34d`).

1. **Area colours.** Each work area gets its own accent automatically, on top
   of the organisation theme.
2. **High-resolution displays.** Pages look right at 1920, 2560 and 3840px
   instead of sitting in a narrow strip.

## 1. Area colours

| Area | Default | Routes |
|---|---|---|
| **HR / People** | teal-blue `#0b6b8a` | `/people/**` (employees, leave, structure, documents, lifecycle/onboarding, team), `/contracts`, `/documents`, `/reports/people/**`, `/me/**` except the parts below |
| **Payroll & Finance** | emerald `#0f7a55` | `/payroll/**` (runs, payslips, Board members, payments, settings), `/reports/payroll/**`, `/me/payslips`, `/me/payslip/**`, `/me/gratuity` |
| **Assets & Settings** | indigo-violet `#5b4bc4` | `/assets/**`, `/reports/assets/**`, `/me/assets`, `/settings/**`, `/administration/**` |
| Organisation theme | — | Dashboard, Inbox, Messages, Announcements, Notifications, the Reports hub, Account |

These pages follow the record's own area rather than the route:

- **Board member records** wear the Payroll colour even though they live
  under `/people/employees/[id]`.
- **The organisation-theme picker** on Settings → Appearance always shows
  the organisation colour.

Every default passes WCAG AA (4.5:1) in all of these combinations:

- white text on the colour, as on the band and on primary buttons;
- the colour as text on white;
- the colour as text on its own tint, as on chips and active tabs;
- the colour against every organisation theme's canvas.

### How it works

- **Route to area.** `resolvePageArea(pathname)` in `src/config/page-accents.ts`
  maps routes to areas; the longest prefix wins.
- **Page scope.** `AppShell` sets `data-area` on the page region. It is
  rendered on the server, so the first paint is already right.
- **Dialogs and menus.** These portal outside the page region, so
  `AppShell` mirrors the area on `<body data-portal-area>` for them.
- **Sidebar.** Each sidebar item carries its own area. Its icon shows a hint
  of the colour, and the active pill uses the area accent.
- **Tokens.** Inside an area, `app/globals.css` sets `--area-accent`,
  `--area-hover`, `--area-tint` and `--area-foreground`, then maps them onto
  `--primary`, `--primary-hover`, `--primary-foreground`, `--tint`, `--ring`,
  `--brand` and `--focus-ring`. Every component that already uses these
  tokens follows the area automatically: the record and PageHeader bands,
  active tabs, chips, links, primary buttons, section labels and focus rings.
- **What stays on the organisation theme.** The organisation palette
  (`--palette-*`), headings, canvas, sidebar background, header and brand
  mark are untouched. The organisation theme stays the base, and all 6
  themes still work.
- **Off switch.** `<html data-area-colours="on|off">` controls the whole
  scheme. With it off, nothing changes from v0.14.0.
- **Print documents.** These render outside the shell, so they never get an
  area and are unchanged.

### Settings → Appearance → Area colours

- **Controls.** An on/off switch, plus a colour picker and a hex field for
  each area with a reset to the default.
- **Live preview.** One preview card per area, showing a band with tabs, a
  chip, a link and a button. The cards use the same token overrides as the
  app.
- **Contrast.** A pick that is too light for white text is darkened until it
  reaches AA. The form says so ("Darkened to #4b7d5f so white text stays
  readable."), and the darkened value is what gets saved.
- **Storage.** The setting is saved in its own DomainSetting row,
  `ui.area_colours`, as `{ enabled, hr, payroll, assets }`. That row is
  created on first save, and later saves update only it.
  - With no row, area colours are **on with the defaults**, as the owner asked.
  - No migration is needed, and no other row is read or written.
- **Audit and access.** Each save writes an audit event (`UPDATE`, entity
  `ui.area_colours`). Saving needs the same permission as the organisation
  theme.

## 2. High-resolution displays

Below 1440px nothing changes.

- **Fluid step-up.** The root font size is `clamp(16px, 13.43px + 0.1786vw, 20px)`
  from 1440px: 16px at 1440, about 17px at 1920, 18px at 2560 and 20px at
  3840.
  - Type, spacing, the sidebar width and icons are all rem-based, so they
    grow together.
  - Media-query breakpoints do not move, and print documents keep 16px.
- **Width per template** (`PageShell data-template`):
  - **Collections** (lists, hubs, Settings): full width from 1920.
    `HubShortcutGrid` grows to 4 columns at 1920 and 5 at 2560.
  - **Records** (any page holding a `RecordShell`): capped at 140rem, which
    is 2800px at 3840. The main column grows, and `DetailList` moves from 3
    to 4 to 5 columns as its card widens, using a container query, so a
    half-width card keeps fewer columns.
  - **Dashboard**: full width. The key-number tiles auto-fit, and at 2560 the
    side column splits into two flowing columns.
  - **Forms**: same 72rem cap as before, which grows with the root size.
- **Phones.** No horizontal scroll at 390px on any of the seven pages
  captured.

## 3. Sidebar account card and menu

Restyled to the owner's reference (a dark app menu), kept in our light theme and tokens.
The code is `src/components/layout/sidebar-user-card.tsx` and the styles are in `nx-sidebar.css`.

- **Card:** avatar (photo or initials), the **first name**, a muted "· role" (for example
  "Devon · System Administrator") and an up/down chevron. The full name and role are in the
  tooltip. The collapsed rail shows the avatar only.
  - The role is the badge role, falling back to the first role the person holds, in
    title case ("HR Payroll Administrator").
- **Menu** (opens upward; 260px wide, 12px radius, soft shadow, 36px rows with 18px icons
  and a rounded tint on hover or keyboard focus):
  1. The email, small and muted, not clickable.
  2. My profile (only for people with an employee record) · Settings (only for people who
     can open Settings; hint **Ctrl+,**, or **⌘,** on a Mac) · Security & two-step sign-in ·
     Change password · Notifications.
  3. Help & requests (opens Messages → New request; hidden for Board members) ·
     What's new · Privacy notice.
  4. Sign out other devices · Log out.
- **Ctrl+, / ⌘,** opens Settings from anywhere, for people who can see Settings.
- **What's new** (`/whats-new`) shows the "What's in it" section of
  `docs/releases/v<running version>.md`. With no notes for this version, it shows the newest notes instead.
  Deployment, rollback and verification sections stay internal. The notes are traced into the
  standalone image (`outputFileTracingIncludes`).
- **Keyboard and roles** (checked in Chromium): the menu has `role="menu"` and each row is a
  `menuitem`; arrow keys move focus and Escape closes the menu.

| Sheet | What |
|---|---|
| `08-account-menu-1440.jpg` | Before closed · Before open · After closed · After open; Trust Blue and Warm Terracotta |
| `08-account-menu-2560.jpg` | The same at 2560 (the menu scales with the root size: 293px wide, 41px rows) |
| `09-whats-new-1440.jpg` | The What's new page on v0.14.0 |

## Sheets

Taken on 2 Dec 2026 with Playwright 1.65.1 (Chromium) against `next dev`,
using a **throwaway Postgres** that holds only fictional fixtures:

- `prisma/seed.ts`, access roles and leave types;
- `scripts/record-v4/screenshot-fixtures.ts`;
- `scripts/record-v5/more-fixtures.ts`, which adds 12 people and 9 assets.
  It is insert-only and refuses to run on any other database.

No staging or production data was used.

- **Before**: `017d34d` (v0.14.0).
- **After**: this branch.

Each sheet is a 2×2 grid. **Before | After** run across, and **Trust Blue**
and **Warm Terracotta** run down. Terracotta was chosen so all three area
colours stand apart from the base theme. Shots are scaled to 50% at 1440, 30%
at 2560 and 20% at 3840, and cropped to 1.3× the screen height. All three
area colours appear: People and the employee record are HR, the pay run is
Payroll, and the asset register, Settings and Appearance are Assets &
Settings.

| Page | Route | 1440 | 2560 | 3840 |
|---|---|---|---|---|
| Dashboard (theme colour) | `/` | `01-dashboard-1440.jpg` | `01-dashboard-2560.jpg` | `01-dashboard-3840.jpg` |
| People list (HR) | `/people` | `02-people-1440.jpg` | `02-people-2560.jpg` | `02-people-3840.jpg` |
| Employee record (HR) | `/people/employees/[id]` | `03-employee-record-1440.jpg` | `03-employee-record-2560.jpg` | `03-employee-record-3840.jpg` |
| Pay run (Payroll) | `/payroll/runs/[id]` | `04-pay-run-1440.jpg` | `04-pay-run-2560.jpg` | `04-pay-run-3840.jpg` |
| Asset register (Assets) | `/assets` | `05-asset-register-1440.jpg` | `05-asset-register-2560.jpg` | `05-asset-register-3840.jpg` |
| Settings (Settings) | `/settings` | `06-settings-1440.jpg` | `06-settings-2560.jpg` | `06-settings-3840.jpg` |
| Settings → Appearance | `/administration/appearance` | `07-appearance-1440.jpg` | `07-appearance-2560.jpg` | `07-appearance-3840.jpg` |
| Account card and menu | sidebar | `08-account-menu-1440.jpg` | `08-account-menu-2560.jpg` | — |

Measured on the after build:

| Width | Root size | Collection width | Record width | Horizontal scroll |
|---|---|---|---|---|
| 1440 | 16px | 1145px (unchanged) | 1145px | none |
| 2560 | 18px | 2230px (was 1536) | 2230px | none |
| 3840 | 20px | 3475px (was 1536) | 2800px (cap) | none |
| 390 (phone) | 16px | — | — | none on all 7 pages |

To reproduce:

1. Run `scripts/record-v5/capture.mjs <before|after> <url> <out> <ids.json>`.
2. Then run `python3 scripts/record-v5/make-sheets.py <out> <this folder>`.
3. For the account menu, run `scripts/record-v5/account-menu.mjs <before|after> <url> <out>`,
   then `python3 scripts/record-v5/make-account-sheets.py <out> <this folder>`.

## Verification

- **Typecheck**: clean, after the host resource check.
- **Lint**: 0 errors.
- **Tests**: all pass. New tests:
  - `area-colours.test.ts`: AA contrast, CSS/default sync, parsing, and
    that only area scopes remap `--primary`.
  - `page-accents.test.ts`: route to area, including Board, payslips and the
    pages that keep the theme.
  - The token lint still passes; no raw palette classes were added.
- **Settings form** (throwaway server): a light pick (`#7fd3a0`) is darkened
  to `#4b7d5f`, saved, and used on `/payroll`. Switching off gives
  `data-area-colours="off"` and the theme colour on `/people`. Switching back
  on restores the defaults.
- **safe-build and staging E2E**: see the report on the branch commit.

## What's left

- **Sidebar section labels** ("People", "Finance", "Organisation") stay in
  the theme colour, because the Finance group mixes Payroll, Assets and
  Reports. Regrouping the sidebar into the three areas would let the labels
  carry the colours. That belongs to the navigation work, which is changing
  in parallel.
- **The Reports hub** (`/reports`) keeps the theme colour, while its People,
  Payroll and Assets report pages take their area. A per-card hint on the hub
  could come next.
- **Wide data tables** (People, the asset register) stretch to full width at
  3840. A per-table column cap, or a density switch to show more columns,
  would make the very widest screens tighter.
- **Messages, Notifications and Inbox** are untouched apart from inheriting
  the root size step-up, by agreement with the direct-messages work.
