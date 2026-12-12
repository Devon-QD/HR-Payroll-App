import type { CSSProperties } from "react";
import Link from "next/link";
import { CalendarClock } from "lucide-react";

import type { ComingUpItem } from "@/src/core/dashboard/spotlight-model";

/** Lists this many items before the card starts its slow loop. */
const SCROLL_FROM = 5;

/**
 * Dashboard card: the next 30 days (holidays, contract ends that are not
 * already in Needs you, starters, my hire / exit tasks, the open pay period).
 * Probation endings stay in Needs you. Longer lists scroll
 * slowly upward and loop; hovering or tabbing into the card pauses it, and
 * Reduce motion shows a plain scrollable list.
 */
export function ComingUpCard({ items }: { items: ComingUpItem[] }) {
  if (items.length === 0) return null;
  const scroll = items.length >= SCROLL_FROM;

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
      <div className={scroll ? "nx-coming-up-window mt-2" : "mt-2"}>
        <div
          className="nx-coming-up-track"
          data-scroll={scroll ? "" : undefined}
          style={scroll ? ({ "--coming-up-duration": `${items.length * 4}s` } as CSSProperties) : undefined}
        >
          <ComingUpList items={items} />
          {scroll ? <ComingUpList items={items} copy /> : null}
        </div>
      </div>
    </section>
  );
}

function ComingUpList({ items, copy = false }: { items: ComingUpItem[]; copy?: boolean }) {
  return (
    <ul className={copy ? "nx-coming-up-copy" : undefined} aria-hidden={copy || undefined}>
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
                tabIndex={copy ? -1 : undefined}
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
