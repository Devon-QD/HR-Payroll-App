import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { MoneyAmount } from "@/src/components/money-amount";
import { groupPayProblems, netPayChangeReason, type PayProblemGroup } from "@/src/modules/payroll/lib/pay-problem-groups";
import type { PayProblem } from "@/src/modules/payroll/lib/pay-problems";
import type { PayRunChangeDigest } from "@/src/modules/payroll/lib/pay-run-change-digest";
import type { PayVarianceFlag } from "@/src/modules/payroll/lib/pay-variance";

const BADGE: Record<PayProblem["severity"], "destructive" | "warning" | "secondary"> = {
  blocks: "destructive",
  check: "warning",
  info: "secondary",
};

const people = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;

function Row({ title, hint, badge, open = false, children }: { title: string; hint: string; badge: ReactNode; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group/row border-t border-border">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-5 py-3 outline-none hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open/row:rotate-90" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-heading">{title}</span>
          <span className="block text-xs text-muted-foreground">{hint}</span>
        </span>
        {badge}
      </summary>
      <div className="px-5 pb-4 sm:pl-12">{children}</div>
    </details>
  );
}

function NetPayTable({ flags, digest, currency }: { flags: PayVarianceFlag[]; digest: PayRunChangeDigest; currency: string }) {
  const cell = "px-3 py-2.5";
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-left sm:min-w-[600px] text-sm">
        <caption className="sr-only">Net pay changes, in {currency}</caption>
        <thead className="bg-[var(--table-head)] text-xs text-muted-foreground">
          <tr>
            <th scope="col" className={cell}>Person</th>
            <th scope="col" className={`${cell} hidden text-right sm:table-cell`}>Last time</th>
            <th scope="col" className={`${cell} text-right`}>This run</th>
            <th scope="col" className={`${cell} text-right`}>Difference</th>
            <th scope="col" className={`${cell} hidden sm:table-cell`}>Why</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {flags.map((flag) => (
            <tr key={flag.employeeId}>
              <th scope="row" className={`${cell} font-medium`}>
                {flag.employeeName}
                {/* A phone has no room for the Why column. */}
                <span className="block text-xs font-normal text-muted-foreground sm:hidden">{netPayChangeReason(flag, digest)}</span>
              </th>
              <td className={`${cell} hidden text-right sm:table-cell`}>
                {flag.reason === "NEW" ? "None" : <MoneyAmount value={flag.priorNet} size="sm" align="end" />}
              </td>
              <td className={`${cell} text-right`}><MoneyAmount value={flag.currentNet} size="sm" align="end" /></td>
              <td className={`${cell} text-right`}>
                <span className="inline-flex items-baseline">
                  {flag.deltaNet > 0 ? <span className="text-sm font-medium">+</span> : null}
                  <MoneyAmount value={flag.deltaNet} size="sm" />
                </span>
              </td>
              <td className={`${cell} hidden sm:table-cell`}>{netPayChangeReason(flag, digest)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProblemLines({ group }: { group: PayProblemGroup }) {
  return (
    <>
      {group.sharedReason ? <p className="mb-2 max-w-prose text-sm">{group.sharedReason}</p> : null}
      <ul className="divide-y divide-border">
        {group.problems.map((problem, index) => (
          <li key={`${problem.employeeId ?? ""}-${index}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
            <span className="min-w-0 flex-1 basis-60">
              {problem.name ? <span className="font-medium text-foreground">{problem.name}{group.sharedReason ? "" : ": "}</span> : null}
              {group.sharedReason ? null : problem.reason}
            </span>
            {problem.fixHref && problem.fixLabel ? (
              <Link
                href={problem.fixHref}
                aria-label={problem.name ? `${problem.fixLabel}: ${problem.name}` : undefined}
                className="inline-flex min-h-9 shrink-0 items-center font-medium text-foreground underline underline-offset-4"
              >
                {problem.fixLabel}
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * The run's one list of things to check: a line per kind of problem that
 * opens to the people in it. What stops the run comes first. Net pay changes
 * show last time, this run and the difference; everything else that changed
 * (leave, overtime, amounts set by hand) is one last line.
 */
export function PayRunProblems({
  problems,
  flags = [],
  digest,
  currency,
  isPosted = false,
}: {
  problems: PayProblem[];
  flags?: PayVarianceFlag[];
  digest: PayRunChangeDigest;
  currency: string;
  isPosted?: boolean;
}) {
  const groups = groupPayProblems(problems);
  // Readiness warnings are already problems above.
  const changes = isPosted ? [] : digest.categories.filter((category) => category.key !== "readiness");
  const changedPeople = new Set(changes.flatMap((category) => category.examples.map((example) => example.employeeId))).size;
  if (groups.length === 0 && changes.length === 0) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="pay-run-problems">
        No problems found on this run.
      </p>
    );
  }
  const blocking = groups.filter((group) => group.severity === "blocks").reduce((sum, group) => sum + group.people, 0);
  const toCheck = groups.some((group) => group.severity !== "info");
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card" data-testid="pay-run-problems" aria-label="Problems">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-4">
        <h2 className="text-base font-semibold text-heading">{isPosted ? "Check on this run" : "Check before approving"}</h2>
        <span className="text-sm text-muted-foreground">
          {blocking > 0
            ? `${people(blocking)} can't be paid yet`
            : toCheck
              ? "None of these stops the run"
              : "Nothing to fix"}
        </span>
      </div>
      {groups.map((group, index) => (
        <Row
          key={`${group.severity}-${group.code}`}
          title={group.title}
          hint={group.hint}
          open={index === 0 && group.severity !== "info"}
          badge={<Badge variant={BADGE[group.severity]}>{group.people > 0 ? people(group.people) : "Note"}</Badge>}
        >
          {group.code === "NET_PAY_CHANGE" && flags.length > 0 ? (
            <NetPayTable flags={flags} digest={digest} currency={currency} />
          ) : (
            <ProblemLines group={group} />
          )}
        </Row>
      ))}
      {changes.length > 0 ? (
        <Row
          title="What else changed"
          hint="Leave, overtime, amounts set by hand and earlier jobs"
          badge={<Badge variant="secondary">{people(changedPeople)}</Badge>}
        >
          <dl className="space-y-3 text-sm">
            {changes.map((category) => (
              <div key={category.key}>
                <dt className="font-medium">{category.label}</dt>
                {category.examples.map((example) => (
                  <dd key={`${example.employeeId}-${example.detail}`} className="text-muted-foreground">
                    <span className="text-foreground">{example.employeeName}</span>: {example.detail}
                  </dd>
                ))}
              </div>
            ))}
          </dl>
        </Row>
      ) : null}
    </section>
  );
}
