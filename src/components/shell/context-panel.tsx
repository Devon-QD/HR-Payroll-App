"use client";

import { useEffect, useRef } from "react";
import { LiveItemCount } from "@/src/components/shell/live-item-count";
import { HoverPrefetchLink } from "@/src/components/shell/hover-prefetch-link";
import { PanelLeftClose, Pin, X } from "lucide-react";

import { badgeText } from "@/src/modules/communication/nav-counts/nav-count-rules";
import type { ResolvedAppModule } from "@/src/config/app-modules";
import { itemCount, useShell } from "@/src/components/shell/shell-context";

const COUNT_LABEL: Record<string, (n: number) => string> = {
  messages: (n) => `${n} unread messages`,
  announcements: (n) => `${n} announcements to acknowledge or policies to sign`,
};

const COUNT_TEST_ID: Record<string, string> = {
  messages: "messages-unread-badge",
  announcements: "announcements-badge",
};

/**
 * The links of one application, grouped. Shared by the docked panel, the
 * flyout and the phone drawer so all three always agree.
 */
export function ContextPanel({
  app,
  variant,
  onNavigate,
}: {
  app: ResolvedAppModule;
  variant: "dock" | "flyout" | "drawer";
  onNavigate?: () => void;
}) {
  const { active, activeItem, counts, setMode, setFlyout, canDock, enterApp } = useShell();
  const showingActive = active?.id === app.id;
  const headingId = `ec-panel-title-${variant}`;

  return (
    <div className="ec-panel" data-app={app.id} data-slot="context-panel" data-variant={variant}>
      <div className="ec-panel-head">
        <h2 id={headingId} className="ec-panel-title">
          {app.name}
        </h2>
        {variant === "dock" ? (
          <button
            type="button"
            className="ec-icon-btn"
            onClick={() => setMode("compact")}
            aria-label="Hide panel (rail only)"
            title="Hide panel · Ctrl+\"
            data-testid="panel-collapse"
          >
            <PanelLeftClose aria-hidden />
          </button>
        ) : null}
        {variant === "flyout" ? (
          <>
            {canDock ? (
              <button
                type="button"
                className="ec-icon-btn"
                onClick={() => setMode("expanded")}
                aria-label="Keep panel open"
                title="Keep panel open"
                data-testid="panel-pin"
              >
                <Pin aria-hidden />
              </button>
            ) : null}
            <button
              type="button"
              className="ec-icon-btn"
              onClick={() => setFlyout(null)}
              aria-label="Close panel"
              title="Close panel"
              data-testid="panel-close"
            >
              <X aria-hidden />
            </button>
          </>
        ) : null}
      </div>
      <nav className="ec-panel-scroll" aria-labelledby={headingId} data-slot="context-nav">
        {/* Keyed by app so switching apps replays the soft entrance. */}
        <div key={app.id} className="ec-panel-body">
          {app.groups.map((group) => (
            <div key={group.id} className="ec-panel-group" role="group" aria-label={group.label ?? app.name}>
              {group.label ? (
                <div className="ec-panel-group-label" aria-hidden>
                  {group.label}
                </div>
              ) : null}
              <ul className="ec-panel-list">
                {group.items.map((item) => {
                  const ItemIcon = item.icon;
                  const current = showingActive && activeItem?.id === item.id;
                  const count = itemCount(item, counts);
                  return (
                    <li key={item.id}>
                      <HoverPrefetchLink
                        href={item.href}
                        className="ec-panel-link"
                        aria-current={current ? "page" : undefined}
                        onClick={() => {
                          enterApp(app.id);
                          onNavigate?.();
                        }}
                        data-testid={`nav-${item.id}`}
                      >
                        <ItemIcon aria-hidden />
                        <span className="ec-panel-link-label">{item.label}</span>
                        {count > 0 && item.badge ? (
                          <span
                            className="ec-count"
                            aria-label={COUNT_LABEL[item.badge]?.(count) ?? `${count} new`}
                            data-testid={COUNT_TEST_ID[item.badge]}
                          >
                            {badgeText(count)}
                          </span>
                        ) : item.countUrl ? (
                          <LiveItemCount url={item.countUrl} label="waiting for you" />
                        ) : item.total ? (
                          <span className="ml-auto pl-2 text-xs tabular-nums opacity-70">{item.total.toLocaleString("en-TT")}</span>
                        ) : null}
                      </HoverPrefetchLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </nav>
    </div>
  );
}

/** The panel floating beside the rail (rail-only mode, tablets). */
export function ContextFlyout() {
  const { flyout, setFlyout, modules } = useShell();
  const ref = useRef<HTMLDivElement>(null);
  const app = flyout ? modules.find((m) => m.id === flyout) : null;

  useEffect(() => {
    if (!app) return;
    const returnFocus = document.activeElement as HTMLElement | null;
    // Move focus in so keyboard users land on the links.
    ref.current?.querySelector<HTMLElement>("a[aria-current='page'], a")?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFlyout(null);
        returnFocus?.focus?.();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target || ref.current?.contains(target)) return;
      // The rail and header toggle manage the flyout themselves.
      if (target.closest("[data-flyout-trigger]")) return;
      setFlyout(null);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [app, setFlyout]);

  if (!app) return null;
  return (
    <div ref={ref} id="ec-context-flyout" className="ec-flyout" data-testid="context-flyout">
      <ContextPanel app={app} variant="flyout" onNavigate={() => setFlyout(null)} />
    </div>
  );
}
