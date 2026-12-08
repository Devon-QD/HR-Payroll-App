"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, GripVertical, Pin, Search, X } from "lucide-react";

import type { AppModuleId, ResolvedAppModule } from "@/src/config/app-modules";
import { useShell } from "@/src/components/shell/shell-context";
import { explicitPins, movePin, togglePin, updateShellPrefs } from "@/src/lib/shell/shell-preferences";

/** Search appears once there are enough apps to need it. */
const SEARCH_FROM = 10;

/**
 * All apps: every application this person may open, with pin / unpin and
 * rail order (buttons for keyboard and screen-reader users, drag and drop
 * for a mouse). Nothing is listed that the person cannot open.
 */
export function AppLauncher() {
  const { modules, active, prefs, userId, launcherOpen, setLauncherOpen, hrefFor, enterApp } = useShell();
  const ref = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [dragging, setDragging] = useState<AppModuleId | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const apps = useMemo(() => modules.filter((m) => m.placement === "main"), [modules]);
  const pins = explicitPins(modules, prefs.pins);
  const pinned = pins.map((id) => modules.find((m) => m.id === id)).filter((m): m is ResolvedAppModule => Boolean(m));
  const recent = prefs.recent
    .filter((id) => id !== active?.id)
    .map((id) => modules.find((m) => m.id === id))
    .filter((m): m is ResolvedAppModule => Boolean(m))
    .slice(0, 4);
  const filtered = query.trim()
    ? apps.filter((m) => `${m.name} ${m.label} ${m.description}`.toLowerCase().includes(query.trim().toLowerCase()))
    : apps;

  useEffect(() => {
    if (!launcherOpen) return;
    setQuery("");
    const returnFocus = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input, a, button")?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setLauncherOpen(false);
        returnFocus?.focus?.();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target || ref.current?.contains(target) || target.closest("[data-launcher-trigger]")) return;
      setLauncherOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [launcherOpen, setLauncherOpen]);

  if (!launcherOpen) return null;

  const setPins = (next: AppModuleId[], message: string) => {
    updateShellPrefs(userId, (current) => ({ ...current, pins: next }));
    setAnnouncement(message);
  };

  const move = (app: ResolvedAppModule, toIndex: number) => {
    setPins(movePin(modules, prefs.pins, app.id, toIndex), `${app.name} moved to position ${toIndex + 1} of ${pins.length}.`);
  };

  return (
    <div
      ref={ref}
      id="ec-launcher"
      role="dialog"
      aria-modal="false"
      aria-labelledby="ec-launcher-title"
      className="ec-launcher"
      data-testid="app-launcher"
    >
      <div className="ec-launcher-head">
        <h2 id="ec-launcher-title" className="flex-1 text-base font-semibold text-heading">
          All apps
        </h2>
        {apps.length >= SEARCH_FROM ? (
          <label className="relative flex items-center">
            <span className="sr-only">Find an app</span>
            <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find an app"
              className="h-8 w-48 rounded-lg border border-border bg-card pr-2 pl-8 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            />
          </label>
        ) : null}
        <button type="button" className="ec-icon-btn" aria-label="Close" onClick={() => setLauncherOpen(false)}>
          <X aria-hidden />
        </button>
      </div>

      <div className="ec-launcher-body">
        {recent.length > 0 && !query ? (
          <section className="ec-launcher-section" aria-labelledby="ec-launcher-recent">
            <h3 id="ec-launcher-recent" className="ec-launcher-heading">
              Recent
            </h3>
            <ul className="flex flex-wrap gap-1.5">
              {recent.map((app) => {
                const Icon = app.icon;
                return (
                  <li key={app.id}>
                    <Link
                      href={hrefFor(app)}
                      data-app={app.id}
                      className="ec-launcher-tile items-center! gap-2! py-1.5! pr-3! pl-1.5!"
                      onClick={() => {
                        enterApp(app.id);
                        setLauncherOpen(false);
                      }}
                    >
                      <span className="ec-app-glyph size-7! rounded-lg!" aria-hidden>
                        <Icon />
                      </span>
                      <span className="text-sm font-medium">{app.name}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        <section className="ec-launcher-section" aria-labelledby="ec-launcher-apps">
          <h3 id="ec-launcher-apps" className="ec-launcher-heading">
            Your applications
          </h3>
          {filtered.length === 0 ? (
            <p className="px-1 py-4 text-sm text-muted-foreground">No app matches “{query}”.</p>
          ) : (
            <ul className="ec-launcher-grid">
              {filtered.map((app) => {
                const Icon = app.icon;
                const isPinned = !app.pinnable || pins.includes(app.id);
                return (
                  <li key={app.id} className="ec-launcher-card" data-app={app.id}>
                    <Link
                      href={hrefFor(app)}
                      className="ec-launcher-tile"
                      aria-current={active?.id === app.id ? "page" : undefined}
                      onClick={() => {
                        enterApp(app.id);
                        setLauncherOpen(false);
                      }}
                      data-testid={`launcher-${app.id}`}
                    >
                      <span className="ec-app-glyph" aria-hidden>
                        <Icon />
                      </span>
                      <span className="min-w-0">
                        <span className="ec-launcher-name">{app.name}</span>
                        <span className="ec-launcher-desc">{app.description}</span>
                      </span>
                    </Link>
                    {app.pinnable ? (
                      <button
                        type="button"
                        className="ec-launcher-pin"
                        aria-pressed={isPinned}
                        aria-label={isPinned ? `Unpin ${app.name} from the rail` : `Pin ${app.name} to the rail`}
                        title={isPinned ? "Unpin from rail" : "Pin to rail"}
                        onClick={() =>
                          setPins(
                            togglePin(modules, prefs.pins, app.id),
                            isPinned ? `${app.name} unpinned from the rail.` : `${app.name} pinned to the rail.`,
                          )
                        }
                        data-testid={`pin-${app.id}`}
                      >
                        <Pin aria-hidden className={isPinned ? "fill-current" : undefined} />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {pinned.length > 1 && !query ? (
          <section className="ec-launcher-section" aria-labelledby="ec-launcher-order">
            <div className="mb-2 flex items-baseline gap-3">
              <h3 id="ec-launcher-order" className="ec-launcher-heading mb-0!">
                Rail order
              </h3>
              <span className="text-xs text-muted-foreground">Drag, or use the arrows. Home and Settings stay put.</span>
              {prefs.pins !== null ? (
                <button
                  type="button"
                  className="ml-auto text-xs font-medium text-primary hover:underline"
                  onClick={() => {
                    updateShellPrefs(userId, (current) => ({ ...current, pins: null }));
                    setAnnouncement("Rail reset to the default apps and order.");
                  }}
                  data-testid="rail-reset"
                >
                  Reset
                </button>
              ) : null}
            </div>
            <ol className="ec-order-list" data-testid="rail-order">
              {pinned.map((app, index) => {
                const Icon = app.icon;
                return (
                  <li
                    key={app.id}
                    className="ec-order-row"
                    data-app={app.id}
                    draggable
                    data-dragging={dragging === app.id ? "" : undefined}
                    data-drop-target={dropIndex === index && dragging !== app.id ? "" : undefined}
                    onDragStart={(event) => {
                      setDragging(app.id);
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", app.id);
                    }}
                    onDragOver={(event) => {
                      if (!dragging) return;
                      event.preventDefault();
                      setDropIndex(index);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const moving = pinned.find((m) => m.id === dragging);
                      if (moving) move(moving, index);
                      setDragging(null);
                      setDropIndex(null);
                    }}
                    onDragEnd={() => {
                      setDragging(null);
                      setDropIndex(null);
                    }}
                  >
                    <GripVertical className="ec-order-grip size-4" aria-hidden />
                    <span className="ec-app-glyph" aria-hidden>
                      <Icon />
                    </span>
                    <span className="flex-1 font-medium">{app.name}</span>
                    <button
                      type="button"
                      className="ec-order-btn"
                      aria-label={`Move ${app.name} up`}
                      disabled={index === 0}
                      onClick={() => move(app, index - 1)}
                      data-testid={`move-up-${app.id}`}
                    >
                      <ArrowUp aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="ec-order-btn"
                      aria-label={`Move ${app.name} down`}
                      disabled={index === pinned.length - 1}
                      onClick={() => move(app, index + 1)}
                      data-testid={`move-down-${app.id}`}
                    >
                      <ArrowDown aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        ) : null}
        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>
      </div>
    </div>
  );
}
