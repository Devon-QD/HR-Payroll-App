"use client";

import Link from "next/link";
import { LayoutGrid, List } from "lucide-react";

import { cn } from "@/lib/utils";
import { PEOPLE_LAYOUT_COOKIE, type PeopleLayout } from "@/src/modules/hr/lib/people-layout";

/** Table / Cards. The choice is kept in a cookie so People opens the same way. */
export function PeopleLayoutToggle({
  layout,
  hrefs,
}: {
  layout: PeopleLayout;
  hrefs: Record<PeopleLayout, string>;
}) {
  const options: Array<{ value: PeopleLayout; label: string; icon: typeof List }> = [
    { value: "table", label: "Table", icon: List },
    { value: "cards", label: "Cards", icon: LayoutGrid },
  ];
  return (
    <div role="group" aria-label="Layout" className="inline-flex rounded-md border border-border p-0.5">
      {options.map((option) => {
        const Icon = option.icon;
        const active = option.value === layout;
        return (
          <Link
            key={option.value}
            href={hrefs[option.value]}
            scroll={false}
            aria-current={active ? "true" : undefined}
            title={option.label}
            data-testid={`people-layout-${option.value}`}
            onClick={() => {
              document.cookie = `${PEOPLE_LAYOUT_COOKIE}=${option.value}; path=/people; max-age=31536000; samesite=lax`;
            }}
            className={cn(
              "inline-flex min-h-8 items-center gap-1.5 rounded px-2 text-xs transition-colors",
              active ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden />
            <span className="sr-only sm:not-sr-only">{option.label}</span>
          </Link>
        );
      })}
    </div>
  );
}
