import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import {
  SEVERITY_LABEL,
  countProblems,
  problemSummary,
  type PayProblem,
} from "@/src/modules/payroll/lib/pay-problems";

const BADGE: Record<PayProblem["severity"], "destructive" | "warning" | "secondary"> = {
  blocks: "destructive",
  check: "warning",
  info: "secondary",
};

/**
 * Pay engine step 4: the run's one problem list. Each line says who, what
 * and where to fix it; what blocks comes first.
 */
export function PayRunProblems({ problems }: { problems: PayProblem[] }) {
  const summary = problemSummary(countProblems(problems));
  if (problems.length === 0) {
    return (
      <p className="mt-4 text-sm text-muted-foreground" data-testid="pay-run-problems">
        No problems found on this run.
      </p>
    );
  }
  return (
    <section className="mt-4 rounded-lg border bg-card p-4" data-testid="pay-run-problems" aria-label="Problems">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">Problems</h2>
        <span className="text-sm text-muted-foreground">{summary ?? `${problems.length} ${problems.length === 1 ? "note" : "notes"}`}</span>
      </div>
      <ul className="mt-3 divide-y">
        {problems.map((problem, index) => (
          <li key={`${problem.code}-${problem.employeeId ?? ""}-${index}`} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2 text-sm">
            <Badge variant={BADGE[problem.severity]} className="mt-0.5 shrink-0">
              {SEVERITY_LABEL[problem.severity]}
            </Badge>
            <span className="min-w-0 flex-1">
              {problem.name ? <span className="font-medium text-foreground">{problem.name}: </span> : null}
              {problem.reason}
            </span>
            {problem.fixHref && problem.fixLabel ? (
              <Link href={problem.fixHref} className="shrink-0 font-medium text-foreground underline underline-offset-4">
                {problem.fixLabel}
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
