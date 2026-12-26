import Link from "next/link";

import { cn } from "@/lib/utils";
import { MoneyAmount } from "@/src/components/money-amount";
import type { PayRunChangeRow } from "@/src/modules/payroll/lib/pay-run-changes";

/** Rows shown before "Show the other 6". */
const FIRST = 8;
const cell = "px-4 py-2.5 sm:px-5";

function Difference({ row }: { row: PayRunChangeRow }) {
  if (row.difference == null) return <span className="text-muted-foreground">Not compared</span>;
  if (row.difference === 0) return <span className="text-muted-foreground">Same</span>;
  return (
    <span className="inline-flex items-baseline">
      {row.difference > 0 ? <span className="text-sm font-medium">+</span> : null}
      <MoneyAmount value={row.difference} size="sm" />
    </span>
  );
}

function Rows({ rows }: { rows: PayRunChangeRow[] }) {
  return (
    <tbody className="divide-y divide-border">
      {rows.map((row) => (
        <tr key={row.employeeId}>
          <th scope="row" className={cn(cell, "font-semibold")}>
            {row.name}
            {row.needsNote ? <span className="block text-xs font-normal text-warning-ink">Needs a note when approving</span> : null}
            {/* A phone has no room for the Why column. */}
            <span className="block text-xs font-normal text-muted-foreground sm:hidden">{row.why}</span>
          </th>
          <td className={cn(cell, "hidden text-right md:table-cell")}>{row.before == null ? <span className="text-muted-foreground">None</span> : <MoneyAmount value={row.before} size="sm" align="end" />}</td>
          <td className={cn(cell, "hidden text-right sm:table-cell")}>{row.now == null ? <span className="text-muted-foreground">None</span> : <MoneyAmount value={row.now} size="sm" align="end" />}</td>
          <td className={cn(cell, "text-right")}><Difference row={row} /></td>
          <td className={cn(cell, "hidden sm:table-cell")}>{row.why}</td>
        </tr>
      ))}
    </tbody>
  );
}

/** The same title on the fold and on the review page. */
export const changesTitle = (compared: boolean, since: string | null) =>
  compared ? `Who changed since ${since ?? "last time"}` : "What is different on this run";

/** Whose pay is different from last time, and why. */
export function PayRunChanges({ rows, compared = true, since, month, total, paysheetHref, currency, plain = false }: {
  rows: PayRunChangeRow[];
  /** False for a correction or off-cycle run. */
  compared?: boolean;
  /** "December 2026" when everyone was last paid in the same month. */
  since: string | null;
  month: string;
  /** People on the run. */
  total: number;
  paysheetHref: string;
  currency: string;
  /** Inside a fold that already has the heading: no border or title of its own. */
  plain?: boolean;
}) {
  const [first, rest] = rows.length > FIRST + 1 ? [rows.slice(0, FIRST), rows.slice(FIRST)] : [rows, []];
  const head = (
    <thead className="border-y border-border bg-[var(--table-head)] text-xs text-muted-foreground">
      <tr>
        <th scope="col" className={cell}>Person</th>
        <th scope="col" className={cn(cell, "hidden text-right md:table-cell")}>{since ?? "Last time"}</th>
        <th scope="col" className={cn(cell, "hidden text-right sm:table-cell")}>{month}</th>
        <th scope="col" className={cn(cell, "text-right")}>Difference</th>
        <th scope="col" className={cn(cell, "hidden sm:table-cell")}>Why</th>
      </tr>
    </thead>
  );
  return (
    <section id="changes" className={cn("scroll-mt-24", !plain && "overflow-hidden rounded-xl border border-border bg-card")} data-testid="pay-run-changes" aria-label="Who changed">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 sm:px-5">
        {plain ? null : <h2 className="text-base font-semibold text-heading">{changesTitle(compared, since)}</h2>}
        <Link href={paysheetHref} className="inline-flex min-h-9 items-center text-sm font-medium text-primary hover:underline">
          See all {total}
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className="border-t border-border px-4 py-4 text-sm text-muted-foreground sm:px-5">Everyone&apos;s net pay is the same.</p>
      ) : (
        <>
          <table className="w-full text-left text-sm sm:table-fixed">
            <caption className="sr-only">Net pay changes, in {currency}</caption>
            {head}
            <Rows rows={first} />
          </table>
          {rest.length > 0 ? (
            <details className="group/rest border-t border-border">
              <summary className="flex min-h-11 cursor-pointer list-none items-center px-4 text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset group-open/rest:hidden sm:px-5 [&::-webkit-details-marker]:hidden">
                Show the other {rest.length}
              </summary>
              <table className="w-full text-left text-sm sm:table-fixed">
                <caption className="sr-only">More net pay changes, in {currency}</caption>
                {head}
                <Rows rows={rest} />
              </table>
            </details>
          ) : null}
        </>
      )}
    </section>
  );
}
