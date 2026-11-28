# IA / chrome contract (Workforce Hub)

Shell and information-architecture rules for headers, nav, and create flows. Domain features are **not** shared with PM-TU — only frost shell patterns (identity row, modal creates, ⋮ overflow, ProgressFill).

Companion: [`design-tokens.md`](./design-tokens.md). Living checklist: `/design/shell-mock`.

## Global rules

1. **Hub roots** (`/`, `/people`, `/payroll`, `/contracts`, `/assets`, `/reports`, `/settings`, `/me`): one hub title (icon optional) **or** org identity on the dashboard only. App-header breadcrumbs stay off for shallow trails (`shouldShowAppBreadcrumbs`).
2. **Entity / period detail**: identity row only — `[code] [name] / [section]`. Status badges on the right; actions beside status. **No** second bold title. Description = muted one-liner (meta), not a repeat of the name.
3. **Section under an entity / hub** (employee Contracts / File / Assets; Me tabs; Payroll hubs): same identity, change **`section`** (`/ Contracts`, `/ Runs`). Sub-nav (`EmployeeEntityNav`, `MeProfileTabs`, `PayrollNav`) is the sub-header — not another `h1`.
4. **Single crumb source (mutual exclusion)**  
   - Prefer **AppHeader** trail for deep nesting (`simplifyAppBreadcrumbs` ≤3).  
   - Prefer **page** frosted **Back** (`backHref` via `PageBreadcrumbs`) when returning to a single parent (detail → list) **and** AppHeader crumbs are off.  
   - **Do not** stack AppHeader crumbs + frosted `backHref` + identity that restates the same labels.  
   - On identity-row entity pages where AppHeader already shows, **omit** `backHref`.
5. **Never** stack: AppHeader current crumb title == page `h1` == identity name.
6. **People hamburger** (`PeoplePageHeader`) stays fixed chrome for true People-module pages only — not Contracts/Assets hubs.

## Create placement

| Pattern | Use when |
| --- | --- |
| **`CreateModal`** | Short catalog creates (holiday, allowance category, simple structure). Leave type stays full page — too many policy fields for a modal. |
| **Full page** | Person hire, contract authoring, pay-run create, multi-step payroll profile. |
| **Dialog on detail** | Assign / return asset, custody transfer (already). |

## Settings as catalog source of truth

- **Settings hub** (`/settings`) is the catalog SoT for configuration. Deep routes under `/administration/*`, `/payroll/settings*`, leave config, and contract workflow stay as destinations.
- **Unified chrome for every Settings hub destination:** AppHeader crumbs **on**, always rooted at `Settings` → `/settings` (e.g. `Settings › Leave types`, `Settings › Payroll settings › NIS`, `Settings › Contract workflow`). Use `SettingsSectionChrome` (`xl` + reserved actions slot). **No** frosted page-level `backHref` / `backToSettings` (crumbs XOR back — crumbs own escape). **No** `AdministrationNav` or `PayrollNav` strips.
- Payroll Settings is reached via the Settings hub (`/settings#payroll`); deep payroll settings URLs remain usable. Reports live under Insights → Reports — neither appears in `PayrollNav`.
- Leave **ops** stay at `/people/leave` (queues). Leave **config** (types, holidays, workflow, profiles) is reached from Settings; People hamburger links “Configure leave” → Settings, not a duplicate config tree.
- **People-shared routes** also linked from the Settings hub (`/people/structure`, `/people/structure/job-descriptions`, `/people/documents/templates`) keep People-module crumbs / People hamburger — they are true People destinations reused outside Settings.

## Per-hub matrix (summary)

| Hub | AppHeader crumbs | Page header | Sub-header |
| --- | --- | --- | --- |
| Dashboard `/` | Off | One immersive composition: org hero + attention pulse (Needs you category counts + unread Alerts link) + Needs you stream (dismiss / clear-all / show-cleared; click-through marks seen; cookie+localStorage per user — hides from stream only; **Open inbox** → `/notifications`) | Optional Glance strip for non-action facts only (hide empty; no parallel KPI/queue restates) |
| Action inbox `/notifications` | Off | Hub “Action inbox”: shared Attention model — Needs you (same operational DTO/dismissals as home) + Alerts (mark-read / dismiss / deep links). Filters: All · Needs you · Unread · modules. Square frost panel for Needs you. | Bell stays a quick peek; inbox is the durable attention surface |
| People `/people` | Off | Hub “People” (`PeoplePageHeader`) | Filters |
| Leave ops `/people/leave` | Off at hub | `PeoplePageHeader` workspace | Queues / views |
| Leave config (types, holidays, workflow, profiles + nested) | On (`Settings › …`) | `SettingsSectionChrome`; **no** `backHref` | Forms / catalogs |
| Employee profile / tabs | On when nested | Identity `[#] [Name] / {Section}` | `EmployeeEntityNav` |
| Contracts `/contracts` | Off | Hub `PageHeader` (**not** People hamburger) | Active/expired filters |
| Assets `/assets` | Off | Hub `PageHeader` (**not** People hamburger) | Filters; `OverflowMenu` |
| Payroll readiness / runs / salaries / gratuity | Off at list (`PAYROLL_LIST_HUBS`); trail via page `Payroll / {child}` | Persistent shell (`app/payroll/layout.tsx` → `PayrollSectionChrome`): identity `Payroll / {Readiness\|Runs\|Salaries\|Gratuity}` + `PayrollNav` | Body-only swap; filters / lists |
| Pay run detail | On (`Payroll › Runs › [run#]` via loader overrides) | Same `xl` PageShell + reserved actions slot as hubs; identity `[run#] [period] / section` + primary actions/⋮ on identity row; **no** `PayrollNav` | Metric strip; tab-local exports |
| `/payroll/settings` hub + `/*` detail | On (`Settings › Payroll settings › …`); no page back | `SettingsSectionChrome`; **no** `PayrollNav` | Section nav / forms |
| Me `/*` | Off at `/me` | Identity `[#] [Name] / Profile` (tabs own the active section) | `MeProfileTabs` |
| Me team `/me/team` | Off | Same Me identity; section **Team** (tab hidden when no reports) | Roster + leave + probation; OverflowMenu secondary; `/people/team` redirects here |
| Reports `/reports` | Off at hub; On on report detail | Hub / short report `PageHeader` (**no** page Back when AppHeader trail shows) | Filters; print/export |
| Settings hub | Off | Hub “Settings” | In-page `#` section nav |
| Admin / contract workflow / notifs | On (Settings › …) | `SettingsSectionChrome`; **no** `AdministrationNav`; **no** frosted `backHref` | Form sections |

## Findability (Cmd+K)

- **Command palette** (`⌘/Ctrl+K`) is the global findability path — do **not** restore a header search bar.
- Groups: Recents (last-N in `localStorage`, permission-filtered) → entity hits (People / Assets / Pay runs) → Actions → Navigate → Settings catalog.
- People reuse `/api/people/search`; assets `/api/assets/search`; pay runs `/api/payroll/runs/search`. Settings items come from `settings-nav.config` (catalog SoT) with the same `anyOf` gates as the hub.

## Attention / Action inbox (P4-01)

- **Model:** `src/core/attention` — shared `AttentionItem` DTO + `getAttentionInbox()` aggregator composing dashboard Needs you (`getNeedsYouActions`) and in-app notifications (`getUserNotifications`).
- **Split of duties:** Home keeps the immersive Needs you preview; `/notifications` is the Action inbox both surfaces point at. Deep-link overlap dedupes competing rows (live queue wins; notification row remains for mark-read).
- **Persistence unchanged:** operational dismissals = cookie/localStorage; alerts = `NotificationRecipient` read/dismiss. Permissions still gate each source.
- **Out of scope:** Cmd+K entity search (separate findability track).

## Shared components

| Component | Role |
| --- | --- |
| `PageHeader` | Hub title **or** identity row (`code` + `section`) |
| `PeoplePageHeader` | People-module pages only (+ fixed hamburger) |
| `MePageHeader` | Self-service header; prefer identity row |
| `EmployeeSectionChrome` | Employee tab pages — identity + `EmployeeEntityNav` |
| `PayrollSectionChrome` | Payroll hubs — `Payroll / {child}` + `PayrollNav`; fixed `xl` shell + reserved actions slot (`payroll-shell.ts`); deep routes skip chrome but pay-run workspace reuses the same shell size |
| `SettingsSectionChrome` | Settings hub + catalog destinations — fixed `xl` shell + reserved actions slot (`settings-shell.ts`); AppHeader crumbs (`Settings › …`); omit frosted `backHref` (crumbs XOR back) |
| `PayRunWorkspaceShell` | Pay-run tabs — identity + entity tabs; same `xl` shell / actions reservation as hubs so Runs → detail does not shift the content column; AppHeader crumbs for depth |
| `OverflowMenu` | Secondary / batch actions (⋮) |
| `CreateModal` | Short creates |
| `HubEmptyState` / `HubAttentionStrip` | Hub empty + attention chrome |
| `HubMetricTile` | KPI tiles; optional `density="compact"` for denser figures (dashboard) |
| `AdministrationNav` | **Deprecated** as a page strip — do not add to new pages |

## Verify

1. `npm run dev` → http://localhost:3100  
2. Spot-check: `/`, `/people`, employee profile + contracts list + contract detail, `/contracts`, `/payroll`, a pay run, `/settings`, an `/administration/*` page, `/me`  
3. Open `/design/shell-mock` when introducing a new header variant
