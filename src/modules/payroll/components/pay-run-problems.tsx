import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { groupPayProblems, type PayProblemGroup } from "@/src/modules/payroll/lib/pay-problem-groups";
import type { PayProblem } from "@/src/modules/payroll/lib/pay-problems";

import { CountTile, type CountTileTone } from "./count-tile";

const TONE: Record<PayProblem["severity"], CountTileTone> = { blocks: "blocked", check: "check", info: "note" };

const people = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;

function Title({ title, hint }: { title: string; hint: ReactNode }) {
  return (
    <span className="min-w-0 flex-1 max-sm:basis-48">
      <span className="block text-sm font-semibold text-heading">{title}</span>
      <span className="block text-xs text-muted-foreground">{hint}</span>
    </span>
  );
}

function Fix({ problem }: { problem: PayProblem }) {
  if (!problem.fixHref || !problem.fixLabel) return null;
  return (
    <Button
      nativeButton={false}
      variant="outline"
      className="shrink-0 max-sm:ml-12"
      render={<Link href={problem.fixHref} aria-label={problem.name ? `${problem.fixLabel}: ${problem.name}` : undefined} />}
    >
      {problem.fixLabel}
    </Button>
  );
}

const lineClass = "flex min-h-16 flex-wrap items-center gap-3 border-t border-border px-4 py-3 sm:flex-nowrap sm:px-5 max-sm:flex-wrap";

/** One kind of problem: a plain line when it is about one person, else a line that opens to the people. */
function Group({ group, open }: { group: PayProblemGroup; open: boolean }) {
  const tile = <CountTile tone={TONE[group.severity]} count={group.people} />;
  // The amounts are in the list of who changed, once.
  if (group.code === "NET_PAY_CHANGE") {
    return (
      <div className={lineClass}>
        {tile}
        <Title title={group.title} hint={group.hint} />
        <Button nativeButton={false} variant="outline" className="shrink-0 max-sm:ml-12" render={<a href="#changes" />}>See who</Button>
      </div>
    );
  }
  const only = group.problems.length === 1 ? group.problems[0]! : null;
  if (only) {
    return (
      <div className={lineClass}>
        {tile}
        <Title title={group.title} hint={only.name ? <><span className="font-medium text-foreground">{only.name}</span>: {only.reason}</> : only.reason} />
        <Fix problem={only} />
      </div>
    );
  }
  return (
    <details open={open} className="group/row border-t border-border">
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 outline-none hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-5 [&::-webkit-details-marker]:hidden">
        {tile}
        <Title title={group.title} hint={group.hint} />
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open/row:rotate-180" aria-hidden />
      </summary>
      <div className="px-4 pb-3 sm:pr-5 sm:pl-17">
        {group.sharedReason ? <p className="mb-2 max-w-prose text-sm">{group.sharedReason}</p> : null}
        <ul className="divide-y divide-border border-t border-border">
          {group.problems.map((problem, index) => (
            <li key={`${problem.employeeId ?? ""}-${index}`} className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 py-1.5 text-sm">
              <span className="min-w-0 flex-1 basis-40">
                {problem.name ? <span className="font-medium text-foreground">{problem.name}{group.sharedReason ? "" : ": "}</span> : null}
                {group.sharedReason ? null : problem.reason}
              </span>
              <Fix problem={problem} />
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

/**
 * The run's one list of things to check, a line per kind of problem. What
 * stops someone being paid comes first.
 */
export function PayRunProblems({ problems }: { problems: PayProblem[] }) {
  const groups = groupPayProblems(problems);
  if (groups.length === 0) {
    return (
      <p id="problems" className="scroll-mt-24 text-sm text-muted-foreground" data-testid="pay-run-problems">
        No problems found on this run.
      </p>
    );
  }
  const blocking = new Set(groups.filter((group) => group.severity === "blocks").flatMap((group) => group.problems.map((problem) => problem.employeeId))).size;
  const toCheck = groups.some((group) => group.severity !== "info");
  const firstList = groups.find((group) => group.severity !== "info" && group.code !== "NET_PAY_CHANGE" && group.problems.length > 1);
  return (
    <section id="problems" className="scroll-mt-24 overflow-hidden rounded-xl border border-border bg-card" data-testid="pay-run-problems" aria-label="Problems">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3.5 sm:px-5">
        <h2 className="text-base font-semibold text-heading">Problems</h2>
        <span className="text-sm text-muted-foreground">
          {blocking > 0 ? `${people(blocking)} can't be paid yet` : toCheck ? "None of these stops the run" : "Nothing to fix"}
        </span>
      </div>
      {groups.map((group) => <Group key={`${group.severity}-${group.code}`} group={group} open={group === firstList} />)}
    </section>
  );
}
