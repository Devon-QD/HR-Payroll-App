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
export function ComingUpCard({
  items,
  calendarHref,
}: {
  items: ComingUpItem[];
  /** Set when the viewer may open the calendar. */
  calendarHref?: string;
}) {
  if (items.length === 0) return null;

  return (
    <section
      className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-card"
      aria-labelledby="dashboard-coming-up"
      data-testid="dashboard-coming-up"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3.5 sm:px-5">
        <h2 id="dashboard-coming-up" className="inline-flex items-center gap-2 text-base font-semibold text-heading">
          <CalendarClock className="size-4 text-primary" aria-hidden />
          Coming up
        </h2>
        {calendarHref ? (
          <Link
            href={calendarHref}
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Open calendar
          </Link>
        ) : (
          <span className="text-xs text-muted-foreground">Next 30 days</span>
        )}
      </div>
      <div className="max-h-80 min-h-0 flex-1 overflow-y-auto py-1 lg:max-h-none">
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
                className="flex items-center gap-3 px-4 py-2 transition-colors duration-hover hover:bg-tint/60 sm:px-5"
              >
                {body}
              </Link>
            ) : (
              <div className="flex items-center gap-3 px-4 py-2 sm:px-5">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
