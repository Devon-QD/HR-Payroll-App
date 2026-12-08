import type { AppModuleId, ResolvedAppModule } from "@/src/config/app-modules";

/**
 * Shell preferences, kept on this browser only (no database change):
 *
 * - Navigation mode — expanded (rail + panel), compact (rail only, panel as
 *   a flyout) or focus (both hidden). A cookie, so the root layout renders
 *   the right layout on the first paint, like density and colour scheme.
 * - Per person (localStorage, keyed by user id): which applications are
 *   pinned to the rail and in what order, recently opened applications, and
 *   the last page visited in each application (navigation memory).
 *
 * Nothing here grants anything: what is shown is always filtered by the
 * viewer's current permissions first.
 */

export const NAV_MODES = ["expanded", "compact", "focus"] as const;
export type NavMode = (typeof NAV_MODES)[number];
export const NAV_MODE_COOKIE = "nx-nav-mode";
export const DEFAULT_NAV_MODE: NavMode = "expanded";

export const NAV_MODE_LABELS: Record<NavMode, string> = {
  expanded: "Rail and panel",
  compact: "Rail only",
  focus: "Focus",
};

export function parseNavMode(value: unknown): NavMode {
  return NAV_MODES.includes(value as NavMode) ? (value as NavMode) : DEFAULT_NAV_MODE;
}

export function navModeCookie(mode: NavMode): string {
  return `${NAV_MODE_COOKIE}=${mode}; Path=/; Max-Age=${60 * 60 * 24 * 365}; SameSite=Lax`;
}

export type NavMemoryEntry = { href: string; at: number };

export type ShellPrefs = {
  /** Pinned applications in rail order; null = the default (every app, registry order). */
  pins: AppModuleId[] | null;
  /** Most recently opened applications, newest first. */
  recent: AppModuleId[];
  /** Last page visited in each application. */
  memory: Partial<Record<AppModuleId, NavMemoryEntry>>;
};

export const EMPTY_PREFS: ShellPrefs = { pins: null, recent: [], memory: {} };

const STORAGE_PREFIX = "ec-shell:v1:";
const RECENT_MAX = 6;
const MODULE_ID = /^[a-z][a-z0-9-]{0,31}$/;

export function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

/** Same-origin path only (never a full URL or protocol-relative). */
function safeHref(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 600) return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  return value;
}

export function sanitizePrefs(raw: unknown): ShellPrefs {
  if (!raw || typeof raw !== "object") return EMPTY_PREFS;
  const value = raw as Record<string, unknown>;
  const ids = (list: unknown): AppModuleId[] =>
    Array.isArray(list)
      ? [...new Set(list.filter((id): id is AppModuleId => typeof id === "string" && MODULE_ID.test(id)))]
      : [];
  const memory: ShellPrefs["memory"] = {};
  if (value.memory && typeof value.memory === "object") {
    for (const [id, entry] of Object.entries(value.memory as Record<string, unknown>)) {
      if (!MODULE_ID.test(id) || !entry || typeof entry !== "object") continue;
      const href = safeHref((entry as NavMemoryEntry).href);
      const at = Number((entry as NavMemoryEntry).at);
      if (href && Number.isFinite(at)) memory[id as AppModuleId] = { href, at };
    }
  }
  return {
    pins: Array.isArray(value.pins) ? ids(value.pins) : null,
    recent: ids(value.recent).slice(0, RECENT_MAX),
    memory,
  };
}

/**
 * The rail: pinned applications in the person's order (Home first and
 * Settings at the foot are fixed), then — temporarily — the application
 * that is open if it is not pinned, so the person always sees where they are.
 */
export function railModules(
  modules: readonly ResolvedAppModule[],
  pins: AppModuleId[] | null,
  activeId: AppModuleId | null,
): { main: ResolvedAppModule[]; transient: ResolvedAppModule | null; foot: ResolvedAppModule[] } {
  const main = modules.filter((m) => m.placement === "main");
  const foot = modules.filter((m) => m.placement === "foot");
  const fixed = main.filter((m) => !m.pinnable);
  const pinnable = main.filter((m) => m.pinnable);
  const ordered =
    pins === null
      ? pinnable
      : pins
          .map((id) => pinnable.find((m) => m.id === id))
          .filter((m): m is ResolvedAppModule => Boolean(m));
  const railMain = [...fixed, ...ordered];
  const active = activeId ? main.find((m) => m.id === activeId) : undefined;
  const transient = active && !railMain.includes(active) ? active : null;
  return { main: railMain, transient, foot };
}

/** The pin list made explicit (for editing): null → every pinnable app in order. */
export function explicitPins(modules: readonly ResolvedAppModule[], pins: AppModuleId[] | null): AppModuleId[] {
  const pinnable = modules.filter((m) => m.placement === "main" && m.pinnable).map((m) => m.id);
  if (pins === null) return pinnable;
  // Keep the person's order for apps they can still open; drop the rest.
  return pins.filter((id) => pinnable.includes(id));
}

export function togglePin(
  modules: readonly ResolvedAppModule[],
  pins: AppModuleId[] | null,
  id: AppModuleId,
): AppModuleId[] {
  const current = explicitPins(modules, pins);
  return current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
}

export function movePin(
  modules: readonly ResolvedAppModule[],
  pins: AppModuleId[] | null,
  id: AppModuleId,
  toIndex: number,
): AppModuleId[] {
  const current = explicitPins(modules, pins);
  const from = current.indexOf(id);
  if (from < 0) return current;
  const next = current.filter((x) => x !== id);
  const clamped = Math.max(0, Math.min(toIndex, next.length));
  next.splice(clamped, 0, id);
  return next;
}

export function rememberVisit(prefs: ShellPrefs, id: AppModuleId, href: string, now = Date.now()): ShellPrefs {
  const safe = safeHref(href);
  if (!safe) return prefs;
  const previous = prefs.memory[id];
  const recent = [id, ...prefs.recent.filter((x) => x !== id)].slice(0, RECENT_MAX);
  if (previous?.href === safe && prefs.recent[0] === id) return prefs;
  return { ...prefs, recent, memory: { ...prefs.memory, [id]: { href: safe, at: now } } };
}

export function forgetVisit(prefs: ShellPrefs, href: string): ShellPrefs {
  let changed = false;
  const memory: ShellPrefs["memory"] = {};
  for (const [id, entry] of Object.entries(prefs.memory) as [AppModuleId, NavMemoryEntry][]) {
    if (entry.href.split(/[?#]/)[0] === href.split(/[?#]/)[0]) {
      changed = true;
      continue;
    }
    memory[id] = entry;
  }
  return changed ? { ...prefs, memory } : prefs;
}

// ---------------------------------------------------------------------------
// Browser store: one subscription shared by every shell component.

let cachedKey: string | null = null;
let cached: ShellPrefs = EMPTY_PREFS;
const listeners = new Set<() => void>();

function read(userId: string): ShellPrefs {
  const key = storageKey(userId);
  if (cachedKey === key) return cached;
  cachedKey = key;
  try {
    const raw = window.localStorage.getItem(key);
    cached = raw ? sanitizePrefs(JSON.parse(raw)) : EMPTY_PREFS;
  } catch {
    cached = EMPTY_PREFS;
  }
  return cached;
}

export function getShellPrefs(userId: string | null): ShellPrefs {
  if (!userId || typeof window === "undefined") return EMPTY_PREFS;
  return read(userId);
}

export function updateShellPrefs(userId: string | null, update: (prefs: ShellPrefs) => ShellPrefs): void {
  if (!userId || typeof window === "undefined") return;
  const current = read(userId);
  const next = update(current);
  if (next === current) return;
  cached = next;
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(next));
  } catch {
    // Private mode or storage full: the preference lasts for this tab only.
  }
  for (const listener of listeners) listener();
}

export function subscribeShellPrefs(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key && event.key.startsWith(STORAGE_PREFIX)) {
      cachedKey = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The application the person was last in (this tab), so shared pages stay put. */
const ACTIVE_KEY = "ec-shell-active";

export function readPreferredModule(): AppModuleId | null {
  try {
    const value = window.sessionStorage.getItem(ACTIVE_KEY);
    return value && MODULE_ID.test(value) ? (value as AppModuleId) : null;
  } catch {
    return null;
  }
}

export function writePreferredModule(id: AppModuleId): void {
  try {
    window.sessionStorage.setItem(ACTIVE_KEY, id);
  } catch {
    // ignore
  }
}

/**
 * Pages that turned out to be missing (deleted record, no access) in this
 * tab: never remembered, and forgotten if they were. The not-found screen
 * reports them.
 */
const unavailable = new Set<string>();

export function markUnavailable(userId: string | null, path: string): void {
  const clean = path.split(/[?#]/)[0] ?? path;
  unavailable.add(clean);
  updateShellPrefs(userId, (prefs) => forgetVisit(prefs, clean));
}

export function isUnavailable(path: string): boolean {
  return unavailable.has(path.split(/[?#]/)[0] ?? path);
}
