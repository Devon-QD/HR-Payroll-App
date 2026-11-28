# Design tokens (Workforce Hub)

Visual language adapted from the PM-TU frost/glass system. Domain copy, features, and models are **not** shared — only surface tokens and chrome patterns.

## Assumptions (user defaults)

| Topic | Decision |
| --- | --- |
| First screen | Dashboard (authenticated) |
| Sidebar brand | Live org/company name from app settings when available; else product name (`appConfig.displayName`) |
| Version | Small muted square version under the brand (`package.json` → `0.7.5`) |
| Sidebar footer | Copyright only |
| Sidebar collapse | Subtle muted square control **inside** the sidebar (not the top bar). Mobile sheet open stays a muted header trigger. |
| Rollout | Tokens + AppShell + form/control primitives first; fully restyle dashboard; other pages sit in the shell with minimal breakage |
| Global search | **Removed** — top bar is breadcrumbs (when shown) + notification bell + profile |
| Theme | Keep hybrid cookie + localStorage (`@wrksz/themes`). Light = professional green accent; Dark = neutral grey (**never** blue-ish) |
| Brand accent | Org-level hex via DomainSetting `ui.brand_accent`; edited in Company profile (`/administration/organization/edit`); applied through CSS vars |
| Radii | Square everything — `--radius: 0` |
| Cards | Soft grey hover shadow only; **no** left color accent bars on cards or selected nav |

## Colors

### Light

| Token | Value | Role |
| --- | --- | --- |
| `--background` / `--canvas` | `#f3f4f6` | Page canvas |
| `--foreground` | `#1b2635` | Body text |
| `--card` | `#ffffff` | Panels |
| `--primary` | `#0f766e` (org-overridable) | Professional teal-green accent |
| `--brand` | derived from accent | Softer brand highlight |
| `--muted` | `#e5e7eb` | Washes / tracks |
| `--muted-foreground` | `#475569` | Secondary text |
| `--accent` | `#ffc21a` | Caution yellow (sparing) |
| `--destructive` | `#b91c1c` | Errors / danger |
| `--border` / `--input` | `#d1d5db` | Control borders |
| `--ring` | follows `--primary` | Focus ring |
| `--sidebar` | deep mix of accent | Solid fallback under frost |
| `--sidebar-foreground` | `#ffffff` | Nav text on light sidebar |
| `--sidebar-border` | `rgba(255,255,255,0.16)` | Glass edge |
| `--sidebar-accent` | `rgba(4,47,46,0.36)` | Idle wash |
| `--sidebar-ring` | light mix of accent | Focus on sidebar |

### Dark

| Token | Value | Role |
| --- | --- | --- |
| `--background` / `--canvas` | `#09090b` | Neutral zinc canvas |
| `--foreground` | `#fafafa` | Body text |
| `--card` | `#18181b` | Panels |
| `--primary` / `--brand` / `--ring` | org accent (sparing) | Buttons / links / focus |
| `--muted` | `#27272a` | Surfaces |
| `--muted-foreground` | `#a1a1aa` | Secondary |
| `--border` / `--input` | `#3f3f46` | Borders |
| `--sidebar` | `#18181b` | Neutral grey glass (no green cast) |
| `--sidebar-foreground` | `#fafafa` | Nav text |
| `--sidebar-border` | `#3f3f46` | Edge |

## Frost / glass

- Sidebar (light): translucent green gradient + `backdrop-filter: blur(20px) saturate(1.15)` + deep float shadow (see `--elevation-btn-float` / sidebar CSS). Gradient/glow follow org accent vars.
- Sidebar (dark): translucent zinc gradient + same blur; deeper black float; accent only on primary controls.
- Buttons (non-ghost/link): same frost + `--elevation-btn-float`.
- Primary button fill: `color-mix(…, var(--primary) 78%, transparent)` (light) / `76%` (dark).

CSS classes: `.nx-sidebar`, `.nx-btn`, `.nx-profile-badge`, `.nx-icon-badge`, `.nx-count-badge`.

### Profile badge (role tint)

Top-bar avatar uses the same frost + `--elevation-btn-float` as shell buttons. Fill is a **bold** translucent role hue (`color-mix` ~84% light / ~62% dark, saturate 1.22). Mapping and priority: `src/config/profile-badge.ts`; styles: `components/ui/nx-profile-badge.css`.

| Role | Hue |
| --- | --- |
| `SYSTEM_ADMINISTRATOR` | teal `#0d9488` (primary brand mid-tone) |
| `HR_PAYROLL_ADMINISTRATOR` | indigo `#6366f1` |
| `HR_ADMINISTRATOR` | blue `#3b82f6` |
| `PAYROLL_OFFICER` | emerald `#10b981` |
| `BANK_EXPORT_OFFICER` | amber `#f59e0b` |
| `PAYROLL_CLERK` | green `#22c55e` |
| `HR_LEAVE_OFFICER` | rose `#f43f5e` |
| `HR_CLERK` | sky `#0ea5e9` |
| `LEAVE_APPROVER` | pink `#ec4899` |
| `BOARD` | violet `#8b5cf6` |
| `EMPLOYEE` | purple `#a855f7` |
| default / unknown | teal `#0d9488` (same primary; not grey) |

### Icon / count badges (square frost)

Shared chrome chips (hub metric icons, shortcut icons, People menu icons, Cmd+K row icons) use `.nx-icon-badge` with `data-tone` (`default` | `success` | `warning` | `danger` | `info` | `neutral`). Unread pips (bell, People section counts) use `.nx-count-badge` — square destructive frost, not pills. Styles: `components/ui/nx-icon-badge.css`.

## Shadows

| Token | Use |
| --- | --- |
| `--elevation-float` | Resting float panels |
| `--elevation-float-hover` | Card / ProgressFill hover (soft grey only) |
| `--elevation-btn-float` | Buttons + sidebar deeper float |

## Type

- Body: `--font-sans` (**Manrope** variable via `next/font/google` — omit weight arrays)
- Headings: `--font-heading` (**Plus Jakarta Sans** variable)
- Mono: `--font-geist-mono` (Geist Mono)
- Base: **16px**, body weight **500**, line-height **1.55**
- Labels / nav / buttons: **semibold** (`600`); headings **600–700** (not Black)
- Page identity row: `~17px` / `sm:text-lg` semibold — **one** compact `[code] [name] / [section]` line
- Never stack a second bold page title under that row
- Shared tokens: `src/config/ui-typography.ts` + `ui-*` utilities in `globals.css`

## Radii & spacing

- `--radius: 0` → all `rounded-*` theme radii resolve to square
- Spacing scale: Tailwind defaults; page shell pad `p-4` / `md:p-6` / `lg:p-8`
- Motion: `--motion-duration: 180ms`, `--motion-ease: ease-out`

## Status / health words

| Token | Light use |
| --- | --- |
| `--status-complete` / `--health-on-track` | `#16a34a` / `#166534` |
| `--status-at-risk` / `--health-at-risk` | `#f26b1d` / `#9a3412` |
| `--status-delayed` / `--health-delayed` | `#dc2626` / `#b91c1c` |
| `--status-in-progress` / `--info` | `#2563eb` |
| `--status-on-hold` / `--warning` | `#f59e0b` / caution |
| `--status-not-started` / `--status-cancelled` | slate greys |

HR/payroll semantic aliases `--success`, `--warning`, `--info` map onto the same family.

## Controls

| Property | Value |
| --- | --- |
| Height (default) | `h-9` inputs; buttons `h-8` default |
| Border | `1px solid var(--input)` / `var(--border)` |
| Radius | `0` |
| Focus | `border-ring` + `ring-3 ring-ring/50` |
| Shared fields | Input, textarea, native select, checkbox chrome use the same border/focus language |

## Chrome patterns (shared components)

IA rules (identity vs hub, single crumb source, create modal vs page, Settings as catalog SoT): [`ia-chrome.md`](./ia-chrome.md).

| Pattern | Component |
| --- | --- |
| App shell | `AppShell` + frosted `AppSidebar` + `AppHeader` |
| Progress | `ProgressFill` |
| Blocking load | `LoadProgressDialog` |
| ⋮ menu | `OverflowMenu` (href or onSelect; destructive only when irreversible) |
| Create / form modal | `CreateModal` |
| Sub-page nav | `PageBreadcrumbs` (frosted back + crumbs) — mutually exclusive with AppHeader crumbs when identity restates the trail |
| Brand accent | `BrandAccentField` + `OrgBranding` |

## Verify light + dark

1. `npm run dev` → http://localhost:3100
2. Sign in → dashboard
3. Profile badge → Theme → Light / Dark / System
4. Confirm: light sidebar is frosted green (or org accent); dark sidebar is neutral grey (not blue); controls stay square; cards lift with grey shadow only
5. Settings → Company profile → Brand appearance — pick accent, save, confirm primary/sidebar update
6. Open `/design/shell-mock` for the chrome catalog
