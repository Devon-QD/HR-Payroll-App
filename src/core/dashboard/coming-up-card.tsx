import Link from "next/link";
import { CalendarClock } from "lucide-react";

import { PersonAvatar } from "@/src/core/dashboard/person-avatar";
import type { ComingUpItem } from "@/src/core/dashboard/spotlight-model";

/**
 * Dashboard card: the next 30 days as a still list (holidays, who is away,
 * starters and leavers, birthdays and work anniversaries, hire / exit tasks,
 * the open pay period). Probation endings stay in Needs you. A long list
 * scrolls inside the card.
 */
export function ComingUpCard({ items }: { items: ComingUpItem[] }) {
  if (items.length === 0) return null;

  return (
    <section
      className="rounded-xl border bg-card pt-4 pb-2 shadow-card sm:pt-6"
      aria-labelledby="dashboard-coming-up"
      data-testid="dashboard-coming-up"
    >
      <div className="flex items-center justify-between gap-2 px-4 sm:px-6">
        <h2 id="dashboard-coming-up" className="inline-flex items-center gap-2 text-base font-semibold text-heading">
          <CalendarClock className="size-4 text-primary" aria-hidden />
          Coming up
        </h2>
        <span className="text-xs text-muted-foreground">Next 30 days</span>
      </div>
      <div className="mt-2 max-h-80 overflow-y-auto">
        <ComingUpList items={items} />
      </div>
    </section>
  );
}

function ComingUpList({ items }: { items: ComingUpItem[] }) {
  return (
    <ul>
      {items.map((item) => {
        const date = new Date(`${item.date}T12:00:00Z`);
        const month = new Intl.DateTimeFormat("en-TT", { month: "short", timeZone: "UTC" }).format(date);
        const day = date.getUTCDate();
        const body = (
          <>
            <span className="flex w-11 shrink-0 flex-col items-center rounded-lg bg-tint py-1 text-primary">
              <span className="text-[0.625rem] font-semibold tracking-wide uppercase">{month}</span>
              <span className="text-base leading-tight font-semibold tabular-nums">{day}</span>
            </span>
            {item.personName ? (
              <PersonAvatar name={item.personName} photoUrl={item.photoUrl} />
            ) : null}
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-heading">{item.title}</span>
              <span className="block truncate text-xs text-muted-foreground">{item.detail}</span>
            </span>
          </>
        );
        return (
          <li key={item.id}>
            {item.href ? (
              <Link
                href={item.href}
                className="flex items-center gap-3 px-4 py-2.5 transition-colors duration-hover hover:bg-tint/60 sm:px-6"
              >
                {body}
              </Link>
            ) : (
              <div className="flex items-center gap-3 px-4 py-2.5 sm:px-6">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
