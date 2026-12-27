import Link from "next/link";
import { CalendarRange } from "lucide-react";

import { formatDisplayDate } from "@/src/lib/format";
import type { LeaveOverlap, OverlapPerson } from "@/src/modules/hr/lib/leave-overlap";

const span = (from: string, to: string) => (from === to ? formatDisplayDate(from) : `${formatDisplayDate(from)} to ${formatDisplayDate(to)}`);
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
const SHOWN = 6;

function Person({ person: p, mayOpen }: { person: OverlapPerson; mayOpen: boolean }) {
  return (
    <li className="py-2 first:pt-0 last:pb-0">
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium">
        {mayOpen ? <Link href={`/people/leave/${p.id}`} className="underline-offset-2 hover:underline">{p.employeeName}</Link> : p.employeeName}
        {p.awayNow ? <span className="text-xs font-normal text-warning-ink">Away now</span> : null}
        {p.waiting ? <span className="text-xs font-normal text-muted-foreground">Asked for, not agreed yet</span> : null}
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">{p.leaveTypeName ? `${p.leaveTypeName} · ` : ""}{span(p.startDate, p.endDate)}</p>
      <p className="text-xs text-muted-foreground">{p.overlap ? `Same days: ${span(p.overlap.from, p.overlap.to)}, ${days(p.overlap.days)}` : "Back before these dates"}</p>
    </li>
  );
}

/** For the officer signing: who else in the department is away, and what staffing that leaves. */
export function LeaveOverlapPanel({ overlap, note, mayOpen }: { overlap: LeaveOverlap | null; note?: string | null; mayOpen: boolean }) {
  const s = overlap?.staffing;
  const people = overlap?.people ?? [];
  const rest = people.slice(SHOWN);
  return (
    <div data-testid="leave-overlap">
      <div className="mb-2 flex items-center gap-1.5">
        <CalendarRange className="size-3.5 text-muted-foreground" aria-hidden />
        <p className="text-xs font-semibold text-muted-foreground">Who else is away{overlap?.department ? ` in ${overlap.department}` : ""}</p>
      </div>
      {note ? <p className="mb-2 text-sm text-foreground">{note}</p> : null}
      {s && s.headcount > 0 ? (
        <p className={s.belowMinimum ? "mb-2 text-sm text-warning-ink" : "mb-2 text-sm"} data-testid="leave-overlap-staffing">
          {`${Math.max(0, s.headcount - s.mostAway)} of ${s.headcount} at work`}
          {s.mostAway > 1 && s.worstDay ? ` on the busiest day, ${formatDisplayDate(s.worstDay)}` : " with this person away"}
          {s.minimum != null ? `. The department needs ${s.minimum}.` : "."}
        </p>
      ) : null}
      {people.length === 0 && !overlap?.unnamed ? <p className="text-sm text-muted-foreground">Nobody else in the department is away on these dates.</p> : null}
      {people.length ? <ul className="divide-y divide-border/70">{people.slice(0, SHOWN).map((p) => <Person key={p.id} person={p} mayOpen={mayOpen} />)}</ul> : null}
      {rest.length ? (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-primary">{rest.length} more</summary>
          <ul className="mt-2 divide-y divide-border/70">{rest.map((p) => <Person key={p.id} person={p} mayOpen={mayOpen} />)}</ul>
        </details>
      ) : null}
      {overlap?.unnamed ? <p className="mt-2 text-xs text-muted-foreground">{`${overlap.unnamed} ${overlap.unnamed === 1 ? "other person has" : "other people have"} leave on the same days. The Who's Out setting does not let you see their names.`}</p> : null}
    </div>
  );
}
