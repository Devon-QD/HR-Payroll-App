"use client";

import { useState } from "react";
import { ArrowLeftRight, History, MapPin, PackageMinus, ScanEye, Wrench, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { groupsIn, HISTORY_GROUP_LABELS, type HistoryEvent, type HistoryGroup } from "@/src/modules/assets/lib/resource-history";

const ICONS: Record<HistoryGroup, LucideIcon> = { hands: ArrowLeftRight, moves: MapPin, repairs: Wrench, counts: ScanEye, supplies: PackageMinus, other: History };

/** Everything that happened, newest first, with one tap to see only repairs, moves or supplies. */
export function ResourceHistory({ events, more = false, empty = "Nothing recorded yet.", title = "History", first = 15, className }: { events: HistoryEvent[]; /** Older records exist than were read. */ more?: boolean; empty?: string; title?: string; /** How many before "Show all". */ first?: number; className?: string }) {
  const [group, setGroup] = useState<HistoryGroup | null>(null);
  const [all, setAll] = useState(false);
  const groups = groupsIn(events);
  const matching = group ? events.filter((event) => event.group === group) : events;
  const shown = all ? matching : matching.slice(0, first);
  const chip = (value: HistoryGroup | null, label: string) => (
    <button key={label} type="button" aria-pressed={group === value} onClick={() => { setGroup(value); setAll(false); }} className={cn("min-h-8 rounded-full border bg-card px-3 text-xs", group === value ? "border-primary bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted")}>
      {label}
    </button>
  );
  return (
    <div className={className} data-testid="resource-history">
      <CalmCard icon={History} title={title}>
        {events.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : null}
        {groups.length > 1 ? <div role="group" aria-label="Show" className="mb-3 flex flex-wrap gap-1.5">{[chip(null, "Everything"), ...groups.map((g) => chip(g, HISTORY_GROUP_LABELS[g]))]}</div> : null}
        <ol className="divide-y divide-border/60 text-sm">
          {shown.map((event) => {
            const Icon = ICONS[event.group];
            return (
              <li key={event.id} className="flex items-start gap-3 py-2.5" data-testid="history-event" data-group={event.group}>
                <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium break-words">
                    {event.href ? <Link href={event.href} className="underline-offset-2 hover:underline">{event.asset ? `${event.asset.name}: ${event.title.toLowerCase()}` : event.title}</Link> : event.title}
                  </p>
                  {event.detail ? <p className="break-words text-muted-foreground">{event.detail}</p> : null}
                  <p className="text-xs text-muted-foreground">{[formatDisplayDate(event.on), event.asset?.number, event.by ? `by ${event.by}` : null].filter(Boolean).join(" · ")}</p>
                </div>
              </li>
            );
          })}
        </ol>
        {matching.length > shown.length ? <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => setAll(true)}>{`Show all ${matching.length}`}</Button> : null}
        {more && shown.length === matching.length ? <p className="mt-2 text-xs text-muted-foreground">Only the newest records are listed.</p> : null}
      </CalmCard>
    </div>
  );
}
