/**
 * Cmd+K Recents — last-N destinations, scoped per user in localStorage.
 * Permission filtering happens at display time via `anyOf`.
 */

export const COMMAND_PALETTE_RECENTS_KEY = "nx-cmdk-recents";
export const COMMAND_PALETTE_RECENTS_MAX = 8;

export type PaletteRecentItem = {
  id: string;
  label: string;
  href: string;
  /** Permission codes that must pass `canAny` (empty/absent = always allowed). */
  anyOf?: string[];
  keywords?: string;
};

type RecentsPayload = {
  u: string;
  items: PaletteRecentItem[];
};

function sanitizeItem(raw: unknown): PaletteRecentItem | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<PaletteRecentItem>;
  if (
    typeof item.id !== "string" ||
    !item.id ||
    typeof item.label !== "string" ||
    !item.label ||
    typeof item.href !== "string" ||
    !item.href.startsWith("/")
  ) {
    return null;
  }
  const anyOf = Array.isArray(item.anyOf)
    ? item.anyOf.filter((code): code is string => typeof code === "string")
    : undefined;
  return {
    id: item.id,
    label: item.label,
    href: item.href,
    ...(anyOf && anyOf.length > 0 ? { anyOf } : {}),
    ...(typeof item.keywords === "string" && item.keywords
      ? { keywords: item.keywords }
      : {}),
  };
}

export function parsePaletteRecents(
  raw: string | null | undefined,
  userId: string,
): PaletteRecentItem[] {
  if (!raw || !userId) return [];
  try {
    const parsed = JSON.parse(raw) as Partial<RecentsPayload>;
    if (parsed.u !== userId || !Array.isArray(parsed.items)) return [];
    const out: PaletteRecentItem[] = [];
    const seen = new Set<string>();
    for (const entry of parsed.items) {
      const item = sanitizeItem(entry);
      if (!item || seen.has(item.href)) continue;
      seen.add(item.href);
      out.push(item);
      if (out.length >= COMMAND_PALETTE_RECENTS_MAX) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function serializePaletteRecents(
  userId: string,
  items: readonly PaletteRecentItem[],
): string {
  const payload: RecentsPayload = {
    u: userId,
    items: items.slice(0, COMMAND_PALETTE_RECENTS_MAX),
  };
  return JSON.stringify(payload);
}

/** Push a destination to the front of Recents (dedupe by href). */
export function pushPaletteRecent(
  existing: readonly PaletteRecentItem[],
  next: PaletteRecentItem,
): PaletteRecentItem[] {
  const cleaned = existing.filter((item) => item.href !== next.href);
  return [next, ...cleaned].slice(0, COMMAND_PALETTE_RECENTS_MAX);
}

export function readPaletteRecents(userId: string): PaletteRecentItem[] {
  if (typeof window === "undefined" || !userId) return [];
  try {
    return parsePaletteRecents(
      localStorage.getItem(COMMAND_PALETTE_RECENTS_KEY),
      userId,
    );
  } catch {
    return [];
  }
}

export function writePaletteRecents(
  userId: string,
  items: readonly PaletteRecentItem[],
): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    localStorage.setItem(
      COMMAND_PALETTE_RECENTS_KEY,
      serializePaletteRecents(userId, items),
    );
  } catch {
    // Ignore quota / private-mode failures.
  }
}

export function recordPaletteRecent(
  userId: string,
  item: PaletteRecentItem,
): PaletteRecentItem[] {
  const next = pushPaletteRecent(readPaletteRecents(userId), item);
  writePaletteRecents(userId, next);
  return next;
}
