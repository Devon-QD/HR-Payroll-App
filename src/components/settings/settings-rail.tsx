"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { cn } from "@/lib/utils";
import {
  filterSettingsGroups,
  matchSettingsItem,
} from "@/src/config/settings-nav.config";
import { useAuth } from "@/src/modules/auth/context/auth-provider";

/**
 * The settings list that stays beside every settings page. Pages keep their
 * existing addresses; this only makes the catalog visible while you are on one.
 */
export function SettingsRail() {
  const pathname = usePathname() ?? "/";
  const search = useSearchParams().toString();
  const { canAny, capabilities } = useAuth();
  const groups = filterSettingsGroups({
    canAny,
    isSystemAdmin: capabilities?.isSystemAdmin ?? false,
  });
  const active = matchSettingsItem(
    groups.flatMap((group) => group.items),
    pathname,
    search,
  );

  if (groups.length === 0) return null;

  return (
    <nav
      aria-label="Settings"
      className="shrink-0 border-b border-border bg-card lg:sticky lg:top-0 lg:max-h-[calc(100dvh-4.5rem)] lg:w-60 lg:overflow-y-auto lg:border-r lg:border-b-0"
    >
      <div className="flex gap-4 overflow-x-auto px-3 py-3 lg:block lg:px-3 lg:py-4">
        {groups.map((group) => (
          <div key={group.id} className="min-w-40 lg:mb-4 lg:min-w-0">
            <p className="px-2 pb-1 text-[0.7rem] font-semibold tracking-wide text-muted-foreground uppercase">
              {group.label}
            </p>
            <ul className="flex gap-1 lg:block lg:space-y-0.5">
              {group.items.map((item) => {
                const current = active?.href === item.href;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={current ? "page" : undefined}
                      className={cn(
                        "block rounded-md px-2 py-1.5 text-sm whitespace-nowrap lg:whitespace-normal",
                        current
                          ? "bg-accent font-medium text-accent-foreground"
                          : "text-foreground hover:bg-muted",
                      )}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
