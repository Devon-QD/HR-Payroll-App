import Link from "next/link";
import { Circle, CircleCheck, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CalmCard } from "@/src/components/record/detail";
import { openGettingStartedStep, skipGettingStarted } from "@/src/modules/hr/actions/getting-started";
import type { GettingStarted } from "@/src/modules/hr/lib/getting-started";

/** The first weeks: a few short steps, in any order. */
export function GettingStartedCard({ data, firstName }: { data: GettingStarted; firstName: string }) {
  const total = data.steps.length;
  const allDone = data.done === total;
  return (
    <CalmCard
      id="getting-started"
      icon={Sparkles}
      title={allDone ? `You're all set, ${firstName}` : `Welcome, ${firstName}`}
      meta={<span className="text-sm text-muted-foreground">{data.done} of {total} done</span>}
      data-testid="getting-started"
    >
      <p className="text-sm text-muted-foreground">{allDone ? "Everything here is done." : "A few quick things to get started. Do them in any order."}</p>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Getting started" aria-valuemin={0} aria-valuemax={total} aria-valuenow={data.done}>
        <div className="h-full rounded-full bg-primary" style={{ width: `${(data.done / total) * 100}%` }} />
      </div>
      <ul className="mt-2 divide-y divide-border">
        {data.steps.map((step) => (
          <li key={step.id} className="flex min-h-14 items-center gap-3 py-2 text-sm" data-step={step.id} data-done={step.done || undefined}>
            {step.done ? (
              <CircleCheck className="size-5 shrink-0 text-success" aria-label="Done" />
            ) : (
              <Circle className="size-5 shrink-0 text-muted-foreground" aria-label="To do" />
            )}
            <div className="min-w-0 flex-1">
              <p className="font-medium">{step.label}</p>
              <p className="text-muted-foreground">{step.detail}</p>
            </div>
            {step.done ? null : step.href ? (
              <Button variant="outline" size="sm" nativeButton={false} render={<Link href={step.href} />} aria-label={`${step.id === "td1" ? "Show me" : "Open"}: ${step.label}`}>
                {step.id === "td1" ? "Show me" : "Open"}
              </Button>
            ) : (
              <form action={openGettingStartedStep}>
                <input type="hidden" name="step" value={step.id} />
                <Button type="submit" variant="outline" size="sm" aria-label={`Show me: ${step.label}`}>Show me</Button>
              </form>
            )}
          </li>
        ))}
      </ul>
      <form action={skipGettingStarted} className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <Button type="submit" variant="ghost" size="sm">{allDone ? "Close" : "Skip for now"}</Button>
        <span>You can bring this back from Guides.</span>
      </form>
    </CalmCard>
  );
}
