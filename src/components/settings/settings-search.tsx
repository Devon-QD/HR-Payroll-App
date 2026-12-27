"use client";

import { type ReactNode, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { filterSettingsGroups } from "@/src/config/settings-nav.config";
import { searchSettings } from "@/src/config/settings-search";
import { useAuth } from "@/src/modules/auth/context/auth-provider";

/** The search box on Settings. While something is typed, the answers take the place of the list. */
export function SettingsSearch({ assetsEnabled, children }: { assetsEnabled: boolean; children: ReactNode }) {
  const { canAny, capabilities } = useAuth();
  const [query, setQuery] = useState("");
  const groups = useMemo(
    () => filterSettingsGroups({ canAny, isSystemAdmin: capabilities?.isSystemAdmin ?? false, assetsEnabled }),
    [assetsEnabled, canAny, capabilities?.isSystemAdmin],
  );
  const hits = useMemo(() => searchSettings(groups, query), [groups, query]);
  const searching = query.trim() !== "";
  return (
    <div className="space-y-6" data-testid="settings-search">
      <div className="relative max-w-xl">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Find a setting, for example carry over or severance"
          aria-label="Find a setting"
          autoComplete="off"
          className="h-11 pl-9"
        />
      </div>
      <p role="status" className="sr-only">{searching ? `${hits.length} ${hits.length === 1 ? "setting" : "settings"} found` : ""}</p>
      {!searching ? children : hits.length === 0 ? (
        <p className="text-sm text-muted-foreground">No setting matches “{query.trim()}”. Try another word for it, or clear the box to see them all.</p>
      ) : (
        <ul aria-label="Settings found" className="max-w-3xl divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-card">
          {hits.map((hit) => (
            <li key={hit.href}>
              <Link href={hit.href} className="flex items-center gap-3 px-4 py-3 outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset">
                <hit.icon className="size-4 shrink-0 text-primary" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-heading">{hit.label}</span>
                  <span className="block text-xs text-muted-foreground">{hit.where}{hit.because ? ` · has “${hit.because}”` : ""}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
