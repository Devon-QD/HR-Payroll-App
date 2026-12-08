"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  startTransition,
  useLayoutEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname, useSearchParams } from "next/navigation";

import {
  isRestorableHref,
  resolveActiveItem,
  resolveActiveModule,
  resolveAppModules,
  type AppModuleId,
  type ResolvedAppModule,
  type ShellNavItem,
  type ShellServerNav,
} from "@/src/config/app-modules";
import { useApplicationChrome } from "@/src/core/providers/application-chrome-provider";
import {
  EMPTY_PREFS,
  getShellPrefs,
  isUnavailable,
  navModeCookie,
  readPreferredModule,
  rememberVisit,
  subscribeShellPrefs,
  updateShellPrefs,
  writePreferredModule,
  type NavMode,
  type ShellPrefs,
} from "@/src/lib/shell/shell-preferences";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import {
  EMPTY_NAV_COUNTS,
  type NavCounts,
} from "@/src/modules/communication/nav-counts/nav-count-rules";
import { useNavCounts } from "@/src/modules/communication/nav-counts/use-nav-counts";

/** Below this width the panel is never docked: rail + flyout (tablets, small laptops). */
export const PANEL_DOCK_QUERY = "(min-width: 1100px)";
/** Below this width the rail gives way to the navigation drawer (phones). */
export const RAIL_QUERY = "(min-width: 768px)";

/**
 * A browser-only value (media query, localStorage) that starts as the
 * server's value and catches up after mount as a transition. Not
 * useSyncExternalStore: its post-hydration correction is a synchronous
 * update, and a synchronous context change that reaches a page's Suspense
 * boundary before it hydrates makes React discard the server HTML and
 * render the page again on the client (briefly showing it twice).
 */
function useBrowserValue<T>(
  subscribe: (onChange: () => void) => () => void,
  read: () => T,
  serverValue: T,
): T {
  const [value, setValue] = useState<T>(serverValue);
  useEffect(() => {
    const sync = () => startTransition(() => setValue(read()));
    sync();
    return subscribe(sync);
  }, [subscribe, read]);
  return value;
}

function useMediaQuery(query: string, serverValue: boolean): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  const read = useCallback(() => window.matchMedia(query).matches, [query]);
  return useBrowserValue(subscribe, read, serverValue);
}

type ShellContextValue = {
  modules: ResolvedAppModule[];
  active: ResolvedAppModule | null;
  activeItem: ShellNavItem | null;
  counts: NavCounts;
  mode: NavMode;
  setMode: (mode: NavMode) => void;
  /** Rail visible (tablet and up, not in focus mode). */
  railShown: boolean;
  /** Panel docked beside the rail (wide screens in expanded mode). */
  panelDocked: boolean;
  isPhone: boolean;
  canDock: boolean;
  /** Flyout panel (compact mode, tablets): which app it shows, or null. */
  flyout: AppModuleId | null;
  setFlyout: (id: AppModuleId | null) => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  launcherOpen: boolean;
  setLauncherOpen: (open: boolean) => void;
  prefs: ShellPrefs;
  userId: string | null;
  /** Where the rail sends you for `module`: the remembered page, else its default. */
  hrefFor: (app: ResolvedAppModule) => string;
  /**
   * Call when the person chooses a link of `id` (rail, launcher, panel,
   * palette): a page that two apps share then opens in the chosen one.
   */
  enterApp: (id: AppModuleId) => void;
  /** Toggle the header button: expanded ↔ compact, or out of focus. */
  toggleNavigation: () => void;
};

/**
 * The shell's state is published through a small store; the context itself
 * holds only the store and never changes. ShellProvider wraps every page,
 * and any context change that reaches a page still streaming in makes React
 * give up hydrating it and render it again on the client.
 */
type ShellStore = {
  get: () => ShellContextValue;
  getInitial: () => ShellContextValue;
  set: (next: ShellContextValue) => void;
  subscribe: (listener: () => void) => () => void;
};

function createShellStore(initial: ShellContextValue): ShellStore {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    getInitial: () => initial,
    set: (next) => {
      if (next === current) return;
      current = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const NO_SUBSCRIBE = () => () => {};
const NO_VALUE = () => null;

const ShellContext = createContext<ShellStore | null>(null);

export function useShell(): ShellContextValue {
  const value = useOptionalShell();
  if (!value) throw new Error("useShell must be used inside <ShellProvider>");
  return value;
}

/** For components that may render outside the shell (the command palette in tests). */
export function useOptionalShell(): ShellContextValue | null {
  const store = useContext(ShellContext);
  return useSyncExternalStore(
    store ? store.subscribe : NO_SUBSCRIBE,
    store ? store.get : NO_VALUE,
    store ? store.getInitial : NO_VALUE,
  );
}

export function ShellProvider({
  children,
  initialMode,
  serverNav,
}: {
  children: ReactNode;
  initialMode: NavMode;
  serverNav: ShellServerNav;
}) {
  const pathname = usePathname() ?? "/";
  const searchParams = useSearchParams();
  const search = useMemo(
    () => new URLSearchParams(searchParams?.toString() ?? ""),
    [searchParams],
  );
  const { user, capabilities, canAny } = useAuth();
  const chrome = useApplicationChrome();
  // Counts arrive from a shared store; NavCountsBridge (a sibling of the
  // page, not an ancestor) reads it and hands it up as a transition so a
  // poll never forces a hydrating page to re-render on the client.
  const [counts, setCounts] = useState<NavCounts>(EMPTY_NAV_COUNTS);
  const userId = user?.id ?? null;

  const modules = useMemo(
    () =>
      resolveAppModules({
        canAny,
        isSystemAdmin: capabilities?.isSystemAdmin ?? false,
        workforceCategory: user?.employee?.workforceCategory,
        registry: chrome.registry,
        messagesEnabled: counts.messages !== null,
        server: serverNav,
      }),
    [
      canAny,
      capabilities?.isSystemAdmin,
      user?.employee?.workforceCategory,
      chrome.registry,
      counts.messages,
      serverNav,
    ],
  );

  // The app the person was last in (this tab): read after mount so the
  // server and first client render agree. `undefined` until it has been
  // read, so the first render's guess never overwrites it.
  const [preferred, setPreferred] = useState<AppModuleId | null | undefined>(undefined);
  const preferredRead = preferred !== undefined;
  useEffect(() => {
    startTransition(() => setPreferred(readPreferredModule()));
  }, []);

  const active = useMemo(
    () => resolveActiveModule(modules, pathname, search, preferred ?? null),
    [modules, pathname, search, preferred],
  );
  const activeItem = useMemo(
    () => (active ? resolveActiveItem(active, pathname, search) : null),
    [active, pathname, search],
  );

  useEffect(() => {
    if (!active || !preferredRead) return;
    writePreferredModule(active.id);
    startTransition(() => setPreferred(active.id));
  }, [active, preferredRead]);

  const enterApp = useCallback((id: AppModuleId) => {
    writePreferredModule(id);
    startTransition(() => setPreferred(id));
  }, []);

  const readPrefs = useCallback(() => getShellPrefs(userId), [userId]);
  const prefs = useBrowserValue(subscribeShellPrefs, readPrefs, EMPTY_PREFS);

  // Navigation memory: the last page in each app (path + query).
  useEffect(() => {
    if (!active || !userId || !preferredRead) return;
    const query = search.toString();
    const href = query ? `${pathname}?${query}` : pathname;
    if (!isRestorableHref(active, href)) return;
    // Wait a tick: a not-found screen reports itself first.
    const timer = window.setTimeout(() => {
      if (isUnavailable(pathname)) return;
      updateShellPrefs(userId, (current) =>
        rememberVisit(current, active.id, href),
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [active, pathname, search, userId, preferredRead]);

  const hrefFor = useCallback(
    (app: ResolvedAppModule) => {
      if (active?.id === app.id) return app.defaultHref;
      const remembered = prefs.memory[app.id]?.href;
      return remembered &&
        isRestorableHref(app, remembered) &&
        !isUnavailable(remembered)
        ? remembered
        : app.defaultHref;
    },
    [active?.id, prefs.memory],
  );

  const [mode, setModeState] = useState<NavMode>(initialMode);
  const setMode = useCallback((next: NavMode) => {
    setModeState(next);
    document.cookie = navModeCookie(next);
  }, []);

  const canDock = useMediaQuery(PANEL_DOCK_QUERY, true);
  const isPhone = !useMediaQuery(RAIL_QUERY, true);
  const railShown = !isPhone && mode !== "focus";
  const panelDocked = railShown && canDock && mode === "expanded";

  const [flyout, setFlyout] = useState<AppModuleId | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [launcherOpen, setLauncherOpen] = useState(false);

  // Leaving a page closes the transient surfaces.
  useEffect(() => {
    setFlyout(null);
    setDrawerOpen(false);
    setLauncherOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (panelDocked) setFlyout(null);
  }, [panelDocked]);

  const toggleNavigation = useCallback(() => {
    if (isPhone) {
      setDrawerOpen((open) => !open);
      return;
    }
    if (mode === "focus") {
      setMode(canDock ? "expanded" : "compact");
      return;
    }
    if (!canDock) {
      setFlyout((current) => (current ? null : (active?.id ?? null)));
      return;
    }
    setMode(mode === "expanded" ? "compact" : "expanded");
  }, [isPhone, mode, canDock, active?.id, setMode]);

  // Ctrl+\ (⌘\ on a Mac) shows or hides the panel, like a desktop app.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // The physical key, so Shift (which turns "\\" into "|") still matches.
      const backslash =
        event.code === "Backslash" || event.key === "\\" || event.key === "|";
      if (!backslash || !(event.ctrlKey || event.metaKey) || event.altKey)
        return;
      event.preventDefault();
      if (event.shiftKey) {
        setMode(
          mode === "focus" ? (canDock ? "expanded" : "compact") : "focus",
        );
      } else {
        toggleNavigation();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleNavigation, setMode, mode, canDock]);

  // Memoised: a new object on every render would push a context change into
  // pages still hydrating (see useBrowserValue).
  const value = useMemo<ShellContextValue>(
    () => ({
      modules,
      active,
      activeItem,
      counts,
      mode,
      setMode,
      railShown,
      panelDocked,
      isPhone,
      canDock,
      flyout,
      setFlyout,
      drawerOpen,
      setDrawerOpen,
      launcherOpen,
      setLauncherOpen,
      prefs,
      userId,
      hrefFor,
      enterApp,
      toggleNavigation,
    }),
    [
      modules,
      active,
      activeItem,
      counts,
      mode,
      setMode,
      railShown,
      panelDocked,
      isPhone,
      canDock,
      flyout,
      drawerOpen,
      launcherOpen,
      prefs,
      userId,
      hrefFor,
      enterApp,
      toggleNavigation,
    ],
  );

  const [store] = useState(() => createShellStore(value));
  useLayoutEffect(() => {
    store.set(value);
  }, [store, value]);

  return (
    <ShellContext.Provider value={store}>
      <NavCountsBridge onChange={setCounts} />
      {children}
    </ShellContext.Provider>
  );
}

function NavCountsBridge({
  onChange,
}: {
  onChange: (counts: NavCounts) => void;
}) {
  const counts = useNavCounts();
  useEffect(() => {
    startTransition(() => onChange(counts));
  }, [counts, onChange]);
  return null;
}

/** Live count for a link (null when none or not for this person). */
export function itemCount(item: ShellNavItem, counts: NavCounts): number {
  return item.badge ? (counts[item.badge] ?? 0) : 0;
}

export function moduleCount(app: ResolvedAppModule, counts: NavCounts): number {
  return (app.badges ?? []).reduce((sum, key) => sum + (counts[key] ?? 0), 0);
}
