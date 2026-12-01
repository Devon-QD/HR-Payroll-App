# Phase B visual refresh — round 2

Captured 1 Dec 2026 with Playwright 1.65.1 (Chromium, reduced motion) against a
throwaway Postgres seeded with `prisma/seed.ts` plus ten fictional people
(no staging or production data). Each sheet compares **Round 1**
(`release/v0.10.0`, 8c315be) with **Round 2** (this branch) in **Trust Blue**
and **Modern Emerald**. Desktop 1440×900 at 60%; phone 390×844 at 100%.

| Sheet | Route |
|---|---|
| 01 dashboard (desktop, phone) | `/` |
| 02 people | `/people` |
| 03 employee | `/people/employees/[id]` (record overview) |
| 04 leave | `/people/leave` |
| 05 pay runs | `/payroll/runs` |

## What changed in round 2

- **Sidebar**: stronger organisation tint, hairline edge, larger 40px items
  and 18px icons; the active item is a raised white pill with a shadow tinted
  in the theme colour. Navigation regrouped like the mock-up: Home
  (Dashboard, My Profile) · **People** (People, Contracts) · **Finance**
  (Payroll, Assets, Reports) · **Organisation** (Settings), labels in a muted
  theme ink.
- **Page header band** (`PageHeader`, so every page): soft card washed with
  the theme tint, page icon in a white tile, 28px title, 15px subtitle,
  primary action on the right. Headers already inside a card or dialog stay
  flat.
- **Record header**: 64px avatar with a theme-coloured halo, 26px name,
  meta line (position · employee number), status chips on the right and a
  facts row (Department, Started) — read-only fields added to
  `getEmployeeEntityChrome`.
- **Metric cards** (`HubMetricTile`, used on ~70 screens and the dashboard):
  coloured icon chip (theme / success / warning / danger / info tokens) beside
  the label, 32px figure; only warning/danger tint the figure. On phones the
  chip stacks above the label.
- **Dashboard**: greeting band with date, organisation and "N things need you
  today", one or two primary actions (Request leave / Start pay run),
  attention chips; toned metric cards; Needs you + Quick actions as raised
  cards, quick actions with icon tiles.
- **Tables** (shared `DataTable`): rounded white frame with resting shadow,
  roomier cells, sentence-case 13px semibold header, theme-tint row hover,
  rounded header corners; phone cards are rounded with hover lift. No zebra.
- **Status chips**: success / warning / danger / info badges carry a leading
  dot (mock-up "● Active").
- **Empty states**: every `EmptyState` gets an icon (default inbox) on a
  theme-tinted disc with soft halos.
- **Type**: page titles 22→28px, record names 26px, descriptions 15px.

## Checks

- vitest 261 files / 1626 tests pass (includes the token lint); `eslint .`
  0 errors (42 warnings, unchanged).
- `tsc --noEmit`: one error, in `src/modules/auth/lib/role-catalogue-grants.test.ts:236`,
  which arrived with the role-catalogue merge on `release/v0.10.0` and is not
  touched here.
- Print: nine print routes pixel-identical to round 1 except the
  "Generated at" minute (8×9 px).
- Phones: no horizontal scroll at 390px on 11 main routes.

## Still short of the mock-ups

- Dashboard has no "Coming up", team-availability or announcements panels;
  there's no data source for them yet, so nothing was invented.
- No sparklines or trends: no existing query returns a series, and round 2
  added no new data queries beyond two read-only header fields.
- The record header doesn't yet show Manager / Contract / Location facts, and
  the record tabs sit below the header card instead of inside it (the tab bar
  is sticky, which a card wrapper would break).
- The pay-run tile shows status as text, not the mock-up's progress bar.
- The People list toolbar (search + filter chips inside the table card) and
  the preview drawer are still the round-1 layout.
