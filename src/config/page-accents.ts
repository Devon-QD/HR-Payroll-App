/**
 * Route → work area for the area colour schemes. The old per-page Tailwind
 * accents (PAGE_ACCENTS, resolvePageAccent) were never used and were
 * removed in v0.213.0; colour comes from the theme and area tokens only.
 */

import type { AppArea } from "@/src/lib/theme/area-colours";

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
