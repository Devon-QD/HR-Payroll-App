/**
 * Page-area accents — a bit bolder than the default primary wash so
 * People / Payroll / Assets / etc. read as distinct, without flooding the canvas.
 *
 * Use `resolvePageAccent(pathname)` for title bars, nav pills, and sidebar rows.
 * Custom header bands (leadership / board) still win when passed explicitly.
 */

import type { AppArea } from "@/src/lib/theme/area-colours";

export type PageAccentId =
  | "dashboard"
  | "notifications"
  | "me"
  | "people"
  | "leave"
  | "documents"
  | "lifecycle"
  | "organization"
  | "contracts"
  | "payroll"
  | "assets"
  | "reports"
  | "admin";

export type PageAccent = {
  id: PageAccentId;
  /** Left-bar + wash on the page title block. */
  title: string;
  /** Title icon. */
  icon: string;
  /** Active in-page tab / menu pill. */
  nav: string;
  /** Idle sidebar icon tint (always on). */
  sidebarIcon: string;
  /** Active sidebar row — overrides default primary chip. */
  sidebarActive: string;
  /** oklch token for the content-canvas wash (`--page-accent`). */
  canvas: string;
};

function accent(input: {
  id: PageAccentId;
  bar: string;
  wash: string;
  ink: string;
  icon: string;
  rail: string;
  canvas: string;
}): PageAccent {
  return {
    id: input.id,
    title: `rounded-r-md border-l-[3px] ${input.bar} ${input.wash} py-2 pl-3 pr-3`,
    icon: input.icon,
    nav: `${input.wash} ${input.ink}`,
    sidebarIcon: `[&_svg]:${input.icon}`,
    sidebarActive: `${input.wash} ${input.ink} data-active:shadow-[inset_3px_0_0_0_${input.rail}]`,
    canvas: input.canvas,
  };
}

export const PAGE_ACCENTS: Record<PageAccentId, PageAccent> = {
  dashboard: accent({
    id: "dashboard",
    bar: "border-indigo-600",
    wash: "bg-indigo-500/14",
    ink: "text-indigo-800",
    icon: "text-indigo-600",
    rail: "var(--color-indigo-600)",
    canvas: "oklch(0.52 0.2 275)",
  }),
  notifications: accent({
    id: "notifications",
    bar: "border-amber-600",
    wash: "bg-amber-500/16",
    ink: "text-amber-900",
    icon: "text-amber-600",
    rail: "var(--color-amber-600)",
    canvas: "oklch(0.72 0.16 75)",
  }),
  me: accent({
    id: "me",
    bar: "border-violet-600",
    wash: "bg-violet-500/14",
    ink: "text-violet-800",
    icon: "text-violet-600",
    rail: "var(--color-violet-600)",
    canvas: "oklch(0.54 0.2 295)",
  }),
  people: accent({
    id: "people",
    bar: "border-blue-600",
    wash: "bg-blue-500/14",
    ink: "text-blue-800",
    icon: "text-blue-600",
    rail: "var(--color-blue-600)",
    canvas: "oklch(0.52 0.2 250)",
  }),
  leave: accent({
    id: "leave",
    bar: "border-rose-600",
    wash: "bg-rose-500/14",
    ink: "text-rose-800",
    icon: "text-rose-600",
    rail: "var(--color-rose-600)",
    canvas: "oklch(0.58 0.18 12)",
  }),
  documents: accent({
    id: "documents",
    bar: "border-purple-600",
    wash: "bg-purple-500/14",
    ink: "text-purple-800",
    icon: "text-purple-600",
    rail: "var(--color-purple-600)",
    canvas: "oklch(0.5 0.18 310)",
  }),
  lifecycle: accent({
    id: "lifecycle",
    bar: "border-cyan-600",
    wash: "bg-cyan-500/16",
    ink: "text-cyan-900",
    icon: "text-cyan-600",
    rail: "var(--color-cyan-600)",
    canvas: "oklch(0.6 0.14 200)",
  }),
  organization: accent({
    id: "organization",
    bar: "border-sky-600",
    wash: "bg-sky-500/16",
    ink: "text-sky-900",
    icon: "text-sky-600",
    rail: "var(--color-sky-600)",
    canvas: "oklch(0.6 0.14 230)",
  }),
  contracts: accent({
    id: "contracts",
    bar: "border-orange-600",
    wash: "bg-orange-500/16",
    ink: "text-orange-900",
    icon: "text-orange-600",
    rail: "var(--color-orange-600)",
    canvas: "oklch(0.65 0.17 50)",
  }),
  payroll: accent({
    id: "payroll",
    bar: "border-emerald-600",
    wash: "bg-emerald-500/14",
    ink: "text-emerald-800",
    icon: "text-emerald-600",
    rail: "var(--color-emerald-600)",
    canvas: "oklch(0.55 0.16 155)",
  }),
  assets: accent({
    id: "assets",
    bar: "border-teal-600",
    wash: "bg-teal-500/16",
    ink: "text-teal-900",
    icon: "text-teal-600",
    rail: "var(--color-teal-600)",
    canvas: "oklch(0.55 0.12 185)",
  }),
  reports: accent({
    id: "reports",
    bar: "border-fuchsia-600",
    wash: "bg-fuchsia-500/14",
    ink: "text-fuchsia-800",
    icon: "text-fuchsia-600",
    rail: "var(--color-fuchsia-600)",
    canvas: "oklch(0.55 0.2 330)",
  }),
  admin: accent({
    id: "admin",
    bar: "border-slate-600",
    wash: "bg-slate-500/14",
    ink: "text-slate-800",
    icon: "text-slate-600",
    rail: "var(--color-slate-600)",
    canvas: "oklch(0.45 0.04 250)",
  }),
};

const PAGE_ACCENT_ROUTES: Array<{
  prefix: string;
  id: PageAccentId;
  exact?: boolean;
}> = ([
  { prefix: "/administration", id: "admin" },
  { prefix: "/settings", id: "admin" },
  { prefix: "/payroll", id: "payroll" },
  { prefix: "/expenses", id: "payroll" },
  { prefix: "/assets", id: "assets" },
  { prefix: "/reports", id: "reports" },
  { prefix: "/contracts", id: "contracts" },
  { prefix: "/sign-off", id: "contracts" },
  { prefix: "/cases", id: "contracts" },
  { prefix: "/notifications", id: "notifications" },
  { prefix: "/me", id: "me" },
  { prefix: "/people/leave", id: "leave" },
  { prefix: "/people/documents", id: "documents" },
  { prefix: "/people/team-documents", id: "documents" },
  { prefix: "/people/lifecycle", id: "lifecycle" },
  { prefix: "/people/structure", id: "organization" },
  { prefix: "/people", id: "people" },
  { prefix: "/", id: "dashboard", exact: true },
] satisfies Array<{ prefix: string; id: PageAccentId; exact?: boolean }>).sort(
  (left, right) => right.prefix.length - left.prefix.length,
);

export function resolvePageAccent(pathname: string): PageAccent {
  const path = pathname.trim() || "/";

  for (const route of PAGE_ACCENT_ROUTES) {
    if (route.exact) {
      if (path === route.prefix) {
        return PAGE_ACCENTS[route.id];
      }
      continue;
    }

    if (path === route.prefix || path.startsWith(`${route.prefix}/`)) {
      return PAGE_ACCENTS[route.id];
    }
  }

  return PAGE_ACCENTS.dashboard;
}

export function pageAccentNavClass(
  pathname: string,
  active: boolean,
): string {
  return active ? resolvePageAccent(pathname).nav : "";
}

// ── Area colours (round 5) ───────────────────────────────────────────────

/**
 * Route → work area for the area colour schemes (`src/lib/theme/area-colours.ts`).
 * Longest prefix wins. Routes not listed (dashboard, inbox, messages,
 * notifications, announcements, account) keep the organisation theme.
 */
const PAGE_AREA_ROUTES: Array<{ prefix: string; area: AppArea }> = (
  [
    // HR / People
    { prefix: "/people", area: "hr" },
    { prefix: "/contracts", area: "hr" },
    { prefix: "/sign-off", area: "hr" },
    { prefix: "/cases", area: "hr" },
    { prefix: "/documents", area: "hr" },
    { prefix: "/reports/people", area: "hr" },
    // My Profile keeps the HR colour on every tab (payslips, gratuity, assets too).
    { prefix: "/me", area: "hr" },
    // Payroll & Finance (Board members live under /payroll/board)
    { prefix: "/payroll", area: "payroll" },
    { prefix: "/expenses", area: "payroll" },
    { prefix: "/reports/payroll", area: "payroll" },
    // Assets & Settings
    { prefix: "/assets", area: "assets" },
    { prefix: "/reports/assets", area: "assets" },
    { prefix: "/settings", area: "assets" },
    { prefix: "/administration", area: "assets" },
  ] satisfies Array<{ prefix: string; area: AppArea }>
).sort((left, right) => right.prefix.length - left.prefix.length);

function matchesPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** Work area for a pathname, or null when the page keeps the organisation theme. */
export function resolvePageArea(pathname: string): AppArea | null {
  const path = (pathname.split(/[?#]/)[0] ?? "").trim() || "/";
  for (const route of PAGE_AREA_ROUTES) {
    if (matchesPrefix(path, route.prefix)) {
      return route.area;
    }
  }
  return null;
}
