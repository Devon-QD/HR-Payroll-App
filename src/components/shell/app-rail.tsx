"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { HoverPrefetchLink } from "@/src/components/shell/hover-prefetch-link";
import { LayoutGrid } from "lucide-react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ResolvedAppModule } from "@/src/config/app-modules";
import { badgeText } from "@/src/modules/communication/nav-counts/nav-count-rules";
import { moduleCount, useShell } from "@/src/components/shell/shell-context";
import { railModules } from "@/src/lib/shell/shell-preferences";

/** Arrow keys move between rail entries (Home / End jump to the ends). */
function onRailKeyDown(event: KeyboardEvent<HTMLElement>) {
  const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
  if (!keys.includes(event.key)) return;
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-rail-item]"));
  const index = items.indexOf(document.activeElement as HTMLElement);
  if (index < 0) return;
  event.preventDefault();
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? items.length - 1
        : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
  items[next]?.focus();
}

function RailItem({
  app,
  variant,
  transient = false,
  selected = false,
  onSelect,
}: {
  app: ResolvedAppModule;
  variant: "rail" | "drawer";
  transient?: boolean;
  /** Drawer: the app whose links are showing. */
  selected?: boolean;
  onSelect?: (app: ResolvedAppModule, event: MouseEvent) => void;
}) {
  const { active, counts, hrefFor, enterApp, mode, panelDocked, flyout, setFlyout } = useShell();
  const isActive = active?.id === app.id;
  const count = moduleCount(app, counts);
  const Icon = app.icon;

  const handleClick = (event: MouseEvent) => {
    if (onSelect) {
      onSelect(app, event);
      return;
    }
    // Rail only: choosing the open app again shows its links in a flyout.
    if (isActive && !panelDocked && mode !== "focus") {
      event.preventDefault();
      setFlyout(flyout === app.id ? null : app.id);
      return;
    }
    enterApp(app.id);
  };

  const link = (
    <HoverPrefetchLink
      href={hrefFor(app)}
      className="ec-rail-item"
      data-app={app.id}
      data-rail-item=""
      data-flyout-trigger=""
      data-transient={transient ? "" : undefined}
      aria-current={variant === "rail" ? (isActive ? "page" : undefined) : selected ? "true" : undefined}
      data-active={variant === "drawer" && selected ? "" : undefined}
      aria-label={count > 0 ? `${app.name}, ${count} new` : app.name}
      aria-expanded={variant === "rail" && isActive && !panelDocked ? flyout === app.id : undefined}
      onClick={handleClick}
      data-testid={`rail-${app.id}`}
    >
      <span className="ec-rail-icon" aria-hidden>
        <Icon />
      </span>
      <span className="ec-rail-label" data-long={app.label.length > 8 ? "" : undefined} aria-hidden>
        {app.label}
      </span>
      {count > 0 ? (
        <span className="ec-count" aria-hidden data-testid={`rail-${app.id}-count`}>
          {badgeText(count)}
        </span>
      ) : null}
    </HoverPrefetchLink>
  );

  if (variant === "drawer") return link;

  return (
    <Tooltip>
      <TooltipTrigger render={link} />
      <TooltipContent side="right" sideOffset={8} className="max-w-60">
        <span className="font-semibold">{app.name}</span>
        <span className="mt-0.5 block opacity-80">{app.description}</span>
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * The application rail: Home, then the person's pinned apps in their order
 * (plus the open app if it is not pinned), All apps, and Settings anchored
 * at the foot. One accent mark glides to the open app.
 */
export function AppRail({
  variant = "rail",
  selectedId,
  onSelect,
}: {
  variant?: "rail" | "drawer";
  selectedId?: string | null;
  onSelect?: (app: ResolvedAppModule, event: MouseEvent) => void;
}) {
  const { modules, active, prefs, launcherOpen, setLauncherOpen } = useShell();
  const rail = railModules(modules, prefs.pins, active?.id ?? null);
  // The drawer lists every app (pins shape only the desktop rail).
  const { main, transient, foot } =
    variant === "drawer"
      ? { main: modules.filter((m) => m.placement === "main"), transient: null, foot: rail.foot }
      : rail;
  const listRef = useRef<HTMLUListElement>(null);
  // Re-measure whenever the rail's contents or order change.
  const railKey = [...main.map((m) => m.id), transient?.id ?? ""].join(",");
  const [indicator, setIndicator] = useState<{ y: number; h: number } | null>(null);

  useLayoutEffect(() => {
    if (variant !== "rail") return;
    const list = listRef.current;
    const current = list?.querySelector<HTMLElement>(`[data-app="${active?.id}"][data-rail-item]`);
    if (!list || !current) {
      setIndicator(null);
      return;
    }
    const height = 20;
    setIndicator({ y: current.offsetTop + (current.offsetHeight - height) / 2, h: height });
  }, [active?.id, variant, railKey]);

  const showLauncher = variant === "rail" && modules.some((m) => m.placement === "main" && m.pinnable);

  return (
    <nav
      aria-label="Applications"
      className={variant === "rail" ? "ec-rail" : "flex h-full min-h-0 flex-col py-1.5"}
      data-slot="app-rail"
      onKeyDown={onRailKeyDown}
    >
      <div className="ec-rail-scroll">
        <ul ref={listRef} className="ec-rail-list">
          {variant === "rail" && indicator ? (
            <li
              aria-hidden
              className="ec-rail-indicator"
              data-app={active?.id}
              data-visible=""
              style={{ transform: `translateY(${indicator.y}px)`, height: indicator.h }}
            />
          ) : null}
          {main.map((app) => (
            <li key={app.id} className="w-full">
              <RailItem app={app} variant={variant} selected={selectedId === app.id} onSelect={onSelect} />
            </li>
          ))}
          {transient ? (
            <li className="w-full">
              <RailItem app={transient} variant={variant} transient onSelect={onSelect} />
            </li>
          ) : null}
        </ul>
      </div>
      <div className="ec-rail-foot">
        <ul className="ec-rail-list">
          {showLauncher ? (
            <li className="w-full">
              <button
                type="button"
                className="ec-rail-item"
                data-rail-item=""
                aria-haspopup="dialog"
                aria-expanded={launcherOpen}
                aria-controls="ec-launcher"
                aria-label="All apps"
                data-launcher-trigger=""
                onClick={() => setLauncherOpen(!launcherOpen)}
                data-testid="rail-all-apps"
              >
                <span className="ec-rail-icon" aria-hidden>
                  <LayoutGrid />
                </span>
                <span className="ec-rail-label" aria-hidden>
                  All apps
                </span>
              </button>
            </li>
          ) : null}
          {foot.length > 0 ? <li aria-hidden className="ec-rail-divider" /> : null}
          {foot.map((app) => (
            <li key={app.id} className="w-full">
              <RailItem app={app} variant={variant} selected={selectedId === app.id} onSelect={onSelect} />
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
