"use client";

import { createElement, useMemo, useState } from "react";
import Link from "next/link";
import {
  Award,
  BookOpen,
  ChevronRight,
  FileCheck,
  FileText,
  GraduationCap,
  Laptop,
  LogOut,
  Palmtree,
  RefreshCw,
  UserPlus,
  Workflow,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import {
  HISTORY_FILTER_LABEL,
  HISTORY_KIND_LABEL,
  historyFilterFor,
  type HistoryActivityGroup,
  type HistoryEvent,
  type HistoryEventKind,
  type HistoryFilter,
} from "@/src/modules/hr/lib/employment-history";

/** Rows shown before "Show older". */
const PAGE = 25;

const KIND_STYLE: Record<HistoryEventKind, { icon: LucideIcon; tint: string }> = {
  hire: { icon: UserPlus, tint: "bg-primary/12 text-primary" },
  contract: { icon: RefreshCw, tint: "bg-primary/12 text-primary" },
  termination: { icon: LogOut, tint: "bg-destructive/12 text-destructive" },
  lifecycle: { icon: Workflow, tint: "bg-muted text-muted-foreground" },
  leave: { icon: Palmtree, tint: "bg-info/12 text-info-foreground" },
  asset: { icon: Laptop, tint: "bg-muted text-foreground" },
  correspondence: { icon: FileText, tint: "bg-info/12 text-info-foreground" },
  change: { icon: FileCheck, tint: "bg-info/12 text-info-foreground" },
  training: { icon: BookOpen, tint: "bg-chart-4/15 text-foreground" },
  qualification: { icon: GraduationCap, tint: "bg-chart-4/15 text-foreground" },
  appraisal: { icon: Award, tint: "bg-warning/12 text-warning-ink" },
};

function shortDate(iso: string, year: string): string {
  const label = formatDisplayDate(iso);
  // Inside a year group the year is the heading; keep the day and month.
  return iso.startsWith(year) ? label.replace(/\s\d{4}$/, "") : label;
}

function ActivityRow({ event, last, year }: { event: HistoryEvent; last: boolean; year: string }) {
  const style = KIND_STYLE[event.kind];
  const body = (
    <>
      <span className="flex flex-col items-center" aria-hidden="true">
        <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full", style.tint)}>
          {createElement(style.icon, { className: "size-3.5" })}
        </span>
        {last ? null : <span className="w-px flex-1 bg-border" />}
      </span>
      <span className={cn("min-w-0", last ? "pb-1" : "pb-4")}>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="text-sm font-medium text-heading">{event.title}</span>
          <span className={cn("rounded px-1.5 py-px text-[11px] font-medium", style.tint)}>{HISTORY_KIND_LABEL[event.kind]}</span>
        </span>
        {event.detail ? <span className="mt-0.5 block text-xs text-muted-foreground">{event.detail}</span> : null}
      </span>
      <span className="pt-0.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums">{shortDate(event.at, year)}</span>
      <span className="pt-0.5" aria-hidden="true">
        {event.href ? <ChevronRight className="size-4 text-muted-foreground/60 transition-colors group-hover:text-primary" /> : null}
      </span>
    </>
  );
  const className = "group grid grid-cols-[1.5rem_minmax(0,1fr)_auto_1rem] gap-x-3 rounded-lg px-1.5";
  return (
    <li data-testid="history-event" data-kind={event.kind}>
      {event.href ? (
        <Link href={event.href} className={cn(className, "hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none")}>
          {body}
        </Link>
      ) : (
        <div className={className}>{body}</div>
      )}
    </li>
  );
}

export function HistoryActivityList({
  groups,
  beforeJoining,
}: {
  groups: HistoryActivityGroup[];
  beforeJoining: HistoryEvent[];
}) {
  const [filter, setFilter] = useState<HistoryFilter | "all">("all");
  const [limit, setLimit] = useState(PAGE);

  const counts = useMemo(() => {
    const result = new Map<HistoryFilter, number>();
    for (const group of groups) {
      for (const event of group.events) {
        const key = historyFilterFor(event.kind);
        result.set(key, (result.get(key) ?? 0) + 1);
      }
    }
    return result;
  }, [groups]);
  const total = [...counts.values()].reduce((sum, value) => sum + value, 0);
  const filters = (Object.keys(HISTORY_FILTER_LABEL) as HistoryFilter[]).filter((key) => counts.get(key));

  const visible = useMemo(() => {
    let remaining = limit;
    const result: HistoryActivityGroup[] = [];
    for (const group of groups) {
      if (remaining <= 0) break;
      const events = group.events.filter((event) => filter === "all" || historyFilterFor(event.kind) === filter).slice(0, remaining);
      if (events.length) {
        result.push({ ...group, events });
        remaining -= events.length;
      }
    }
    return result;
  }, [groups, filter, limit]);
  const shown = visible.reduce((sum, group) => sum + group.events.length, 0);
  const matching = filter === "all" ? total : counts.get(filter) ?? 0;

  const choose = (value: HistoryFilter | "all") => {
    setFilter(value);
    setLimit(PAGE);
  };

  return (
    <section className="nx-calm-card" aria-labelledby="history-activity-heading" data-testid="history-activity">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="history-activity-heading" className="text-[0.9375rem] font-semibold text-heading">
          Activity
        </h2>
        {filters.length > 1 ? (
          <>
            <div className="hidden flex-wrap gap-1.5 sm:flex" role="group" aria-label="Show activity">
              {(["all", ...filters] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={filter === key}
                  onClick={() => choose(key)}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                    filter === key
                      ? "border-primary/40 bg-primary/10 font-medium text-primary"
                      : "border-border text-muted-foreground hover:bg-muted/60",
                  )}
                >
                  {key === "all" ? "All" : HISTORY_FILTER_LABEL[key]}
                  <span className="ml-1 tabular-nums opacity-70">{key === "all" ? total : counts.get(key)}</span>
                </button>
              ))}
            </div>
            <select
              aria-label="Show activity"
              className="h-8 rounded-md border bg-background px-2 text-xs sm:hidden"
              value={filter}
              onChange={(event) => choose(event.target.value as HistoryFilter | "all")}
            >
              <option value="all">All ({total})</option>
              {filters.map((key) => (
                <option key={key} value={key}>
                  {HISTORY_FILTER_LABEL[key]} ({counts.get(key)})
                </option>
              ))}
            </select>
          </>
        ) : null}
      </div>

      {total === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {visible.map((group) => (
            <div key={group.id}>
              <p className="mb-2 text-xs font-medium text-muted-foreground">{group.label}</p>
              <ol>
                {group.events.map((event, index) => (
                  <ActivityRow key={event.id} event={event} year={group.id} last={index === group.events.length - 1} />
                ))}
              </ol>
            </div>
          ))}
          {shown < matching ? (
            <button type="button" onClick={() => setLimit((value) => value + PAGE)} className="self-center rounded-md border px-3 py-1 text-xs hover:bg-muted/60">
              Show older
            </button>
          ) : null}
        </div>
      )}

      {beforeJoining.length ? (
        <details className="mt-4 border-t pt-3">
          <summary className="cursor-pointer text-xs text-muted-foreground">
            Before joining · {beforeJoining.length} {beforeJoining.length === 1 ? "entry" : "entries"}
          </summary>
          <ol className="mt-3">
            {beforeJoining.map((event, index) => (
              <ActivityRow key={event.id} event={event} year="" last={index === beforeJoining.length - 1} />
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  );
}
