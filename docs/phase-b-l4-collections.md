# Phase B L4 — DataTable and CollectionTemplate

Presentation-only step of the unified layout (DISCOVERY-REPORT §13.2, §13.4, §14 L4).
No queries, actions, permissions or database changes. Print routes are untouched.

## Shared components (`src/components/app/collection/`)

| Component | What it does |
|---|---|
| `DataTable` | Typed columns; sortable headers are links bound to `sort`/`order` URL params (page resets); sticky header on wide screens; whole-row link to the record carrying `?from=<list URL>` (validated with `safe-redirect.ts`); row actions menu; optional selection (real form fields); comfortable/compact density remembered per user (localStorage); card layout below `md`; empty and loading states from L2; `onRowClick` for client tables that open a modal. Server-renderable — only small islands run on the client. |
| `Pagination` | URL-synced page links with "Showing x–y of N", numbered window with gaps. |
| `FilterBar` / `FilterChips` | Wraps the existing `ListSearchFilters`; chips are derived from field definitions; removing one value of a multi-value filter keeps the others (`removeFilterValue`, `deriveFilterChips` in `list-filter-url.ts`). |
| `SavedViews` | Named filter/sort combinations per list and user, in localStorage for now. |
| `CollectionTemplate` | PageHeader + toolbar + table + pagination; `bare` mode for screens inside a module frame. |
| `DensityToggle`, `RowActionsMenu` | Toolbar density switch; link-based row menu. |

URL logic lives in `src/lib/collection-url.ts` (pure, unit-tested): `sortHref`, `pageHref`, `pageWindow`,
`withFromParam`, `readFromParam`, `neighbourRecords`, `applyListReturnToCrumbs`, in-memory `sortRows` /
`paginateRows` for lists that already load every row.

### Collection → record context

- Row links add `?from=` with the exact list URL (filters, sort, page).
- The header breadcrumb for that list points back to the exact URL (`applyListReturnToCrumbs`).
- Scroll position is saved in sessionStorage when a row is opened and restored on return.
- The app header shows **previous / next record** (`RecordPager`) using the ordered record paths the
  list saved in sessionStorage. It keeps working while the user moves between the record's tabs.

## Migrated screens (21)

| Module | Screen | Notes |
|---|---|---|
| People | Directory `/people` (browse mode) | Server sort + paging kept; saved views added |
| People | Directory live search | Same columns, no sorting (typeahead) |
| People | My team `/me/team` (`/people/team` redirects) | Row menu kept |
| People | Hire / exit queue `/people/lifecycle` | In-memory sort |
| People | Document search `/people/documents` | Same filters form |
| Leave | Requests `/people/leave` — all requests | In-memory sort + paging (50) |
| Leave | Requests — HR / manager / acknowledgement queues, currently on leave | Delete action kept |
| Leave | Balances `/people/leave/balances` — employee matches and balance detail | |
| Leave | Types `/people/leave/types` | In-memory sort |
| Contracts | Register `/contracts` (list layout) | Tabs, attention chips, board layout and expired clean-up unchanged; in-memory sort + paging |
| Assets | Register `/assets` (also My assets and the employee Assets tab) | Server paging kept |
| Assets | Verification campaigns `/assets/verifications` | In-memory sort |
| Payroll | Pay runs `/payroll/runs` | Row menu (Paysheet, Payslips, Payments, ACH) kept |
| Payroll | Salaries `/payroll/salaries` | Totals kept; in-memory sort; saved views |
| Payroll | My payslips `/me/payslips` | |
| Administration | Users `/administration/access` | In-memory sort |
| Administration | Roles `/administration/access?tab=roles` | In-memory sort |
| Administration | Audit trail `/administration/audit` | Row click opens the existing detail modal; shared Pagination; export/print links untouched |
| Reports | Index `/reports` | Now a searchable, category-filtered collection |
| Reports | Report result tables (`ReportTable`, ~19 report screens) | Share the DataTable look and density; column-definition version is L7 |

## Deferred (with reasons)

| Screen(s) | Reason |
|---|---|
| Pay-run payslips view, paysheet, payments, ACH preview, draft adjustments | Workbench grids with expanders and inline editing — "Workbench" shell, not a collection |
| Payroll readiness directory, gratuity workspace, year-end report | Payroll workspaces with inline actions; revisit with L5 workspace merge |
| Payroll settings tables (NIS classes, class Z, components, institutions, ACH banks, export profiles) | Payroll statutory settings are being changed in a parallel session; they are settings editors (L6) |
| Employee record sub-tables (contract history, leave year grid, statutory overrides, tax-year adjustments, earning overrides) | Record tab content (L5 RecordTabPage), not collections |
| Administration: numbering sequences, email log, settings, organisation reporting lines | Settings editors with inline forms (L6); role-catalogue session is active in `src/modules/admin` |
| Report screens' own pages | L7 ReportTemplate (export files must stay byte-compatible) |
| Leave calendar, org chart | Specialised workbench / canvas layouts (§12.4) |
| Me: leave, contracts, documents, appraisals, gratuity; notifications; documents expiring/missing/templates; team documents; job descriptions; structure | Card/hub lists with per-item actions; low row counts — next pass |
| Print routes | Must not change |

## Verification

- `npm test` (vitest): 253 files / 1542 tests pass, including the new `src/lib/collection-url.test.ts`
  (sort / page / `from` URL handling, chips) and `src/components/app/collection/data-table.test.ts`
  (rendered sort links, `?from=` row links, empty state, cards, pagination links).
- Typecheck clean; `eslint .` 0 errors (no new warnings in changed files).
- Before/after screenshots of 12 lists at 1440 px and 390 px were taken from a throwaway local run
  (base `eefd72e` vs this branch, same synthetic database; nothing deployed, staging untouched).
