import Link from "next/link";
import { CircleCheck, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CalmCard } from "@/src/components/record/detail";
import type { PolicyCard, PolicyGroup } from "@/src/modules/governance/services/policies";

const GROUPS: PolicyGroup[] = ["Leave", "Appraisals", "Spending and stock"];

/** Every policy in one sentence, and whether it reaches someone for everybody. */
export function PolicyCards({ cards, canEdit }: { cards: PolicyCard[]; canEdit: boolean }) {
  return (
    <div className="space-y-5" data-testid="policy-cards">
      {GROUPS.map((group) => {
        const own = cards.filter((c) => c.group === group);
        if (!own.length) return null;
        return (
          <CalmCard key={group} title={group}>
            <ul className="divide-y divide-border">
              {own.map((c) => (
                <li key={c.kind} className="grid gap-x-5 gap-y-2 py-3.5 first:pt-0 last:pb-0 sm:grid-cols-[11rem_minmax(0,1fr)_auto] sm:items-start" data-testid={`policy-${c.kind}`}>
                  <h3 className="font-medium text-heading">{c.name}</h3>
                  <div className="space-y-1.5 text-sm">
                    <p>{c.text ?? "A custom route made in Workflow Studio."}</p>
                    {c.note ? <p className="text-destructive">{c.note}</p> : null}
                    {c.stuck.length ? (
                      <details className="text-warning-ink">
                        <summary className="cursor-pointer"><TriangleAlert aria-hidden className="mr-1.5 inline size-4 align-[-3px]" />{c.covered} of {c.people} covered. {c.stuck.length === 1 ? `Nobody can act for ${c.stuck[0]!.name}.` : `Nobody can act for ${c.stuck.length} people.`}</summary>
                        <ul className="mt-2 space-y-1.5 text-foreground">{c.stuck.map((s) => <li key={s.employeeId}><span className="font-medium">{s.name}.</span> {s.reason}</li>)}</ul>
                      </details>
                    ) : <p className="text-success"><CircleCheck aria-hidden className="mr-1.5 inline size-4 align-[-3px]" />{c.people} of {c.people} covered</p>}
                    {c.exceptions ? <p><Link href="/settings/approvals?tab=exceptions" className="text-primary underline-offset-2 hover:underline">{c.exceptions === 1 ? "1 person has an exception" : `${c.exceptions} people have an exception`}</Link></p> : null}
                  </div>
                  <Button nativeButton={false} size="sm" variant="outline" render={<Link href={c.href} />}>{canEdit ? "Change" : "View"}<span className="sr-only"> {c.name}</span></Button>
                </li>
              ))}
            </ul>
          </CalmCard>
        );
      })}
    </div>
  );
}
