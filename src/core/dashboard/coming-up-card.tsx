"use client";

import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { CalendarClock, ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PersonAvatar } from "@/src/core/dashboard/person-avatar";
import {
  comingUpLastWeekOffset,
  comingUpOn,
  comingUpWeek,
  type ComingUpItem,
} from "@/src/core/dashboard/spotlight-model";

import "./dashboard-spotlight.css";

const leaveStyle = (colour: string) => ({ "--leave": colour }) as CSSProperties;

const DAY_LABEL = new Intl.DateTimeFormat("en-TT", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

/**
 * Dashboard card: the next 30 days as a still list (holidays, who is away,
 * starters and leavers, birthdays and work anniversaries, hire / exit tasks,
 * the open pay period). Probation endings stay in Needs you. A long list
 * scrolls inside the card. A week strip on top picks one day: what is on
 * then, and who is away.
 */
export function ComingUpCard({
  items,
  today,
  calendarHref,
}: {
  items: ComingUpItem[];
  /** yyyy-mm-dd, the organisation's today. */
  today: string;
  /** Set when the viewer may open the calendar. */
  calendarHref?: string;
}) {
  const [weekOffset, setWeekOffset] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  if (items.length === 0) return null;

  const lastWeek = comingUpLastWeekOffset(today, items);
  const week = comingUpWeek(today, weekOffset, items);
  const shown = selected ? items.filter((item) => comingUpOn(item, selected)) : items;
  const moveWeek = (by: number) => {
    setWeekOffset((offset) => Math.min(lastWeek, Math.max(0, offset + by)));
    setSelected(null);
  };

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
      <div className="nx-coming-week" role="group" aria-label="Pick a day">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Previous week"
          disabled={weekOffset === 0}
          onClick={() => moveWeek(-1)}
        >
          <ChevronLeft aria-hidden />
        </Button>
        <ol className="nx-coming-days">
          {week.map((day) => (
            <li key={day.date}>
              <button
                type="button"
                className="nx-coming-day"
                data-today={day.isToday || undefined}
                data-past={day.isPast || undefined}
                aria-pressed={selected === day.date}
                disabled={day.isPast}
                aria-label={`${DAY_LABEL.format(new Date(`${day.date}T12:00:00Z`))}${
                  day.count > 0 ? `, ${day.count} ${day.count === 1 ? "item" : "items"}` : ", nothing on"
                }`}
                onClick={() => setSelected(selected === day.date ? null : day.date)}
              >
                <span className="nx-coming-day-initial" aria-hidden>{day.initial}</span>
                <span className="nx-coming-day-number" aria-hidden>{day.day}</span>
                <span
                  className="nx-coming-day-dot"
                  data-on={day.count > 0 || undefined}
                  style={day.leaveColour ? leaveStyle(day.leaveColour) : undefined}
                  aria-hidden
                />
              </button>
            </li>
          ))}
        </ol>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Next week"
          disabled={weekOffset >= lastWeek}
          onClick={() => moveWeek(1)}
        >
          <ChevronRight aria-hidden />
        </Button>
      </div>
      {selected ? (
        <div className="flex items-center justify-between gap-2 px-4 pt-2 text-xs text-muted-foreground sm:px-5" aria-live="polite">
          <span className="font-medium text-heading">{DAY_LABEL.format(new Date(`${selected}T12:00:00Z`))}</span>
          <button
            type="button"
            className="font-medium text-primary underline-offset-4 hover:underline"
            onClick={() => setSelected(null)}
          >
            All dates
          </button>
        </div>
      ) : null}
      <div className="max-h-80 min-h-0 flex-1 overflow-y-auto py-1 lg:max-h-none">
        {shown.length > 0 ? (
          <ComingUpList key={selected ?? "all"} items={shown} />
        ) : (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground sm:px-5">
            Nothing on this day.
          </p>
        )}
      </div>
    </section>
  );
}

const UNTIL = new Intl.DateTimeFormat("en-TT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

function ComingUpList({ items }: { items: ComingUpItem[] }) {
  return (
    <ul className="nx-coming-list">
      {items.map((item) => {
        const date = new Date(`${item.date}T12:00:00Z`);
        const month = new Intl.DateTimeFormat("en-TT", { month: "short", timeZone: "UTC" }).format(date);
        const day = date.getUTCDate();
        const body = (
          <>
            <span className="flex w-11 shrink-0 flex-col items-center rounded-lg bg-muted py-1 text-heading">
              <span className="text-[0.625rem] font-semibold tracking-wide uppercase">{month}</span>
              <span className="text-base leading-tight font-semibold tabular-nums">{day}</span>
            </span>
            {item.personName ? (
              <PersonAvatar name={item.personName} photoUrl={item.photoUrl} employeeId={item.employeeId} />
            ) : null}
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-heading">{item.title}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {item.leaveColour ? <span className="nx-leave-mark" style={leaveStyle(item.leaveColour)} aria-hidden /> : null}
                {item.detail}
                {item.endDate ? ` · until ${UNTIL.format(new Date(`${item.endDate}T12:00:00Z`))}` : ""}
              </span>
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
