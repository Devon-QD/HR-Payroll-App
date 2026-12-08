"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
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
import type { NavCounts } from "@/src/modules/communication/nav-counts/nav-count-rules";
import { useNavCounts } from "@/src/modules/communication/nav-counts/use-nav-counts";

/** Below this width the panel is never docked: rail + flyout (tablets, small laptops). */
export const PANEL_DOCK_QUERY = "(min-width: 1100px)";
/** Below this width the rail gives way to the navigation drawer (phones). */
export const RAIL_QUERY = "(min-width: 768px)";

function useMediaQuery(query: string, serverValue: boolean): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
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
  /** Toggle the header button: expanded ↔ compact, or out of focus. */
  toggleNavigation: () => void;
};

const ShellContext = createContext<ShellContextValue | null>(null);

export function useShell(): ShellContextValue {
  const value = useContext(ShellContext);
  if (!value) throw new Error("useShell must be used inside <ShellProvider>");
  return value;
}

/** For components that may render outside the shell (the command palette in tests). */
export function useOptionalShell(): ShellContextValue | null {
  return useContext(ShellContext);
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
  const search = useMemo(() => new URLSearchParams(searchParams?.toString() ?? ""), [searchParams]);
  const { user, capabilities, canAny } = useAuth();
  const chrome = useApplicationChrome();
  const counts = useNavCounts();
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
    [canAny, capabilities?.isSystemAdmin, user?.employee?.workforceCategory, chrome.registry, counts.messages, serverNav],
  );

  // The app the person was last in (this tab): read after mount so the
  // server and first client render agree.
  const [preferred, setPreferred] = useState<AppModuleId | null>(null);
  useEffect(() => {
    setPreferred(readPreferredModule());
  }, []);

  const active = useMemo(
    () => resolveActiveModule(modules, pathname, search, preferred),
    [modules, pathname, search, preferred],
  );
  const activeItem = useMemo(
    () => (active ? resolveActiveItem(active, pathname, search) : null),
    [active, pathname, search],
  );

  useEffect(() => {
    if (!active) return;
    writePreferredModule(active.id);
    setPreferred(active.id);
  }, [active]);

  const prefs = useSyncExternalStore(
    subscribeShellPrefs,
    () => getShellPrefs(userId),
    () => EMPTY_PREFS,
  );

  // Navigation memory: the last page in each app (path + query).
  useEffect(() => {
    if (!active || !userId) return;
    const query = search.toString();
    const href = query ? `${pathname}?${query}` : pathname;
    if (!isRestorableHref(active, href)) return;
    // Wait a tick: a not-found screen reports itself first.
    const timer = window.setTimeout(() => {
      if (isUnavailable(pathname)) return;
      updateShellPrefs(userId, (current) => rememberVisit(current, active.id, href));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [active, pathname, search, userId]);

  const hrefFor = useCallback(
    (app: ResolvedAppModule) => {
      if (active?.id === app.id) return app.defaultHref;
      const remembered = prefs.memory[app.id]?.href;
      return remembered && isRestorableHref(app, remembered) && !isUnavailable(remembered)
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
      const backslash = event.code === "Backslash" || event.key === "\\" || event.key === "|";
      if (!backslash || !(event.ctrlKey || event.metaKey) || event.altKey) return;
      event.preventDefault();
      if (event.shiftKey) {
        setMode(mode === "focus" ? (canDock ? "expanded" : "compact") : "focus");
      } else {
        toggleNavigation();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleNavigation, setMode, mode, canDock]);

  const value: ShellContextValue = {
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
    toggleNavigation,
  };

  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

/** Live count for a link (null when none or not for this person). */
export function itemCount(item: ShellNavItem, counts: NavCounts): number {
  return item.badge ? (counts[item.badge] ?? 0) : 0;
}

export function moduleCount(app: ResolvedAppModule, counts: NavCounts): number {
  return (app.badges ?? []).reduce((sum, key) => sum + (counts[key] ?? 0), 0);
}
