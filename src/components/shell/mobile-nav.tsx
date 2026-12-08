"use client";

import { useEffect, useState, type MouseEvent } from "react";
import Link from "next/link";
import { X } from "lucide-react";

import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { EdgeConnectLockup } from "@/src/components/brand/edgeconnect-lockup";
import { EnvironmentBadge } from "@/src/components/brand/environment-badge";
import { AppRail } from "@/src/components/shell/app-rail";
import { ContextPanel } from "@/src/components/shell/context-panel";
import { useShell } from "@/src/components/shell/shell-context";
import type { AppModuleId, ResolvedAppModule } from "@/src/config/app-modules";
import { useApplicationChrome } from "@/src/core/providers/application-chrome-provider";

/**
 * Phones: the rail and the panel side by side in one drawer. Tapping an app
 * shows its links (it does not leave the page); tapping a link goes there.
 * Every authorised destination stays reachable, with 44px+ touch targets.
 */
export function MobileNav() {
  const { drawerOpen, setDrawerOpen, active, modules, isPhone } = useShell();
  const chrome = useApplicationChrome();
  const [shown, setShown] = useState<AppModuleId | null>(active?.id ?? null);

  useEffect(() => {
    if (drawerOpen) setShown(active?.id ?? modules[0]?.id ?? null);
  }, [drawerOpen, active?.id, modules]);

  if (!isPhone) return null;
  const app = modules.find((m) => m.id === shown) ?? active ?? modules[0];

  const onSelect = (selected: ResolvedAppModule, event: MouseEvent) => {
    event.preventDefault();
    setShown(selected.id);
  };

  return (
    <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
      <SheetContent
        id="ec-nav-drawer"
        side="left"
        showCloseButton={false}
        className="w-[min(22rem,calc(100vw-3rem))]! max-w-none! gap-0 p-0"
        data-testid="nav-drawer"
      >
        <SheetTitle className="sr-only">Navigation</SheetTitle>
        <SheetDescription className="sr-only">Choose an application, then a page.</SheetDescription>
        <div className="flex h-14 flex-none items-center gap-2 border-b border-[var(--ec-frame-hairline)] bg-[var(--ec-frame)] pr-2 pl-4">
          <Link href="/" onClick={() => setDrawerOpen(false)} className="rounded-md" aria-label="EdgeConnect home">
            <EdgeConnectLockup size="sm" />
          </Link>
          <EnvironmentBadge label={chrome.environmentLabel} />
          <button
            type="button"
            className="ec-icon-btn ml-auto size-11!"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation"
          >
            <X aria-hidden />
          </button>
        </div>
        <div className="ec-drawer min-h-0 flex-1">
          <AppRail variant="drawer" selectedId={app?.id ?? null} onSelect={onSelect} />
          {app ? (
            <ContextPanel app={app} variant="drawer" onNavigate={() => setDrawerOpen(false)} />
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
