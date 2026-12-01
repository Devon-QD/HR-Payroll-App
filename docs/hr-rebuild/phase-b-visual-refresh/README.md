# Phase B visual refresh — before / after

Captured 1 Dec 2026 with Playwright 1.65.1 (Chromium, reduced motion) against a
throwaway Postgres seeded with `prisma/seed.ts` plus ten fictional people
(no staging or production data). Each sheet shows **Before** (`release/v0.9.0`)
· **After, Trust Blue** · **After, Modern Emerald**. Desktop 1440×900 (shown at
50%), phone 390×844 (80%).

| Sheet | Route |
|---|---|
| 01 dashboard | `/` |
| 02 people | `/people` |
| 03 employee | `/people/employees/[id]` (record overview) |
| 04 leave | `/people/leave` |
| 05 leave form | `/people/leave/new` |
| 06 contracts | `/contracts` |
| 07 payroll | `/payroll` (readiness workspace) |
| 08 pay runs | `/payroll/runs` |
| 09 assets | `/assets` |
| 10 reports | `/reports` |
| 11 settings | `/settings` |
| 12 appearance | `/administration/appearance` |
| 13 self-service | `/me` |

## What changed

- **Tokens** (`app/globals.css`): `--radius` now drives the whole `rounded-*`
  scale (controls 9–10px, cards 14px, dialogs 18px, pills round); three-step
  soft elevation (`shadow-card`, `shadow-lift`, `shadow-overlay`); soft focus
  ring (`--focus-ring`); mock-up neutrals; semantic status colours with soft
  washes (`bg-success-bg`, `bg-warning-bg`, `bg-destructive-bg`, `bg-info-bg`),
  identical in all six themes.
- **Shell**: tinted sidebar with a raised white active pill, small-caps
  group labels; solid white header, canvas search field, round tinted avatar
  (role shown as a thin ring).
- **Primitives**: Button, Input, Textarea, InputGroup, Badge (soft pills),
  Avatar (round), DropdownMenu (rounded, tint highlight), Dialog/Sheet
  (frosted over a scrim), icon tiles, count pills, empty states, hub tiles.
  Section titles 15px semibold heading ink; page titles 24px.
- **Pages**: ~160 hand-drawn square card frames across modules became rounded
  white cards; tables (any table in the app shell — including the shared
  DataTable) get a soft header row, row hover tint and tabular figures; bare
  table scrollers and titled page sections render as cards.
- Frost is used only on dialogs, drawers and sticky bars.

## Print documents

Print routes keep the old look: `html:has([data-print-document])` pins radius
0, the old neutrals/washes and the old button metrics. Pixel diff of nine print
routes before vs after (audit, payroll readiness, leave balances, posted
payroll, starters/leavers, asset register, remittance, employee documents,
payroll ready): identical except the "Generated at" minute (an 8×9 px box).
