import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { formatDisplayDate } from "@/src/lib/format";
import { STAGES, type OverviewItem, type OverviewPerson } from "@/src/modules/hr/lib/lifecycle-overview";

const SHOWN = 4;

function Item({ item: i }: { item: OverviewItem }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5">
      <span className="min-w-0">
        <Link prefetch={false} href={i.href} className="underline-offset-4 hover:underline">{i.label}</Link>
        {i.detail ? <span className="block text-xs text-muted-foreground">{i.detail}</span> : null}
      </span>
      <span className={`text-xs ${i.overdue ? "text-destructive" : "text-muted-foreground"}`}>{[i.who, i.due ? `${i.overdue ? "overdue since" : "due"} ${formatDisplayDate(i.due)}` : null].filter(Boolean).join(" · ")}</span>
    </li>
  );
}

/** One block per person, what is open first. Every line opens where it gets settled. */
export function LifecycleOverviewList({ people }: { people: OverviewPerson[] }) {
  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-card">
      {people.map((p) => (
        <li key={p.id} className="grid gap-x-6 gap-y-2 px-4 py-3 text-sm md:grid-cols-[minmax(0,15rem)_1fr]" data-testid="lifecycle-person" data-stage={p.stage}>
          <div className="min-w-0 space-y-1">
            <Link prefetch={false} href={`/people/employees/${p.id}/lifecycle`} className="font-medium underline-offset-4 hover:underline">{p.name}</Link>
            <p className="text-xs text-muted-foreground">{[p.number, p.department].filter(Boolean).join(" · ")}</p>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <Badge variant={p.stage === "WORKING" ? "outline" : "secondary"}>{STAGES[p.stage]}</Badge>
              {[p.date ? `${p.stage === "LEAVING" ? "last day" : "starts"} ${formatDisplayDate(p.date)}` : null, p.progress != null ? `${p.progress}% done` : null].filter(Boolean).join(" · ")}
            </p>
            {p.officer ? <p className="text-xs text-muted-foreground">HR officer: {p.officer}</p> : null}
          </div>
          {p.items.length ? (
            <div className="min-w-0">
              <ul>{p.items.slice(0, SHOWN).map((i) => <Item key={i.key} item={i} />)}</ul>
              {p.items.length > SHOWN ? (
                <details>
                  <summary className="cursor-pointer py-1 text-xs text-muted-foreground">{p.items.length - SHOWN} more</summary>
                  <ul>{p.items.slice(SHOWN).map((i) => <Item key={i.key} item={i} />)}</ul>
                </details>
              ) : null}
            </div>
          ) : <p className="text-muted-foreground">Nothing to do right now.</p>}
        </li>
      ))}
    </ul>
  );
}
