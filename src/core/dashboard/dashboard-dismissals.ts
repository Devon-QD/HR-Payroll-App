/**
 * Per-user “Needs you” dismissals for the dashboard attention stream.
 * Hides items from the home stream only — does not change leave/contract/asset records.
 *
 * Persistence: cookie (SSR, zero-flash) + localStorage (backup / same-browser sync).
 * Scoped by userId so shared browsers do not leak dismissals across accounts.
 */

export const DASHBOARD_DISMISS_COOKIE = "nx-dashboard-dismissed";
export const DASHBOARD_DISMISS_STORAGE_KEY = "nx-dashboard-dismissed";

const COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 400; // ~13 months
const MAX_IDS = 80;

export type DashboardDismissPayload = {
  u: string;
  ids: string[];
};

export function parseDashboardDismissals(
  raw: string | null | undefined,
  userId: string,
): string[] {
  if (!raw || !userId) return [];
  try {
    const parsed = JSON.parse(raw) as Partial<DashboardDismissPayload>;
    if (parsed.u !== userId || !Array.isArray(parsed.ids)) return [];
    return sanitizeIds(parsed.ids);
  } catch {
    return [];
  }
}

export function serializeDashboardDismissals(
  userId: string,
  ids: Iterable<string>,
): string {
  const payload: DashboardDismissPayload = {
    u: userId,
    ids: sanitizeIds(ids),
  };
  return JSON.stringify(payload);
}

function sanitizeIds(ids: Iterable<string>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (typeof id !== "string" || !id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= MAX_IDS) break;
  }
  return out;
}

/** Client: write cookie + localStorage. */
export function writeDashboardDismissals(userId: string, ids: Iterable<string>): void {
  if (typeof document === "undefined") return;
  const value = serializeDashboardDismissals(userId, ids);
  document.cookie = `${DASHBOARD_DISMISS_COOKIE}=${encodeURIComponent(value)}; path=/; max-age=${COOKIE_MAX_AGE_SEC}; SameSite=Lax`;
  try {
    localStorage.setItem(DASHBOARD_DISMISS_STORAGE_KEY, value);
  } catch {
    // Ignore quota / private-mode failures; cookie still applies.
  }
}

/** Client: merge cookie + localStorage for the given user. */
export function readDashboardDismissalsClient(userId: string): string[] {
  if (typeof document === "undefined") return [];
  let fromCookie: string[] = [];
  let fromStorage: string[] = [];

  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith(`${DASHBOARD_DISMISS_COOKIE}=`));
  if (match) {
    try {
      fromCookie = parseDashboardDismissals(
        decodeURIComponent(match.slice(DASHBOARD_DISMISS_COOKIE.length + 1)),
        userId,
      );
    } catch {
      fromCookie = [];
    }
  }

  try {
    fromStorage = parseDashboardDismissals(
      localStorage.getItem(DASHBOARD_DISMISS_STORAGE_KEY),
      userId,
    );
  } catch {
    fromStorage = [];
  }

  return sanitizeIds([...fromCookie, ...fromStorage]);
}
