"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { ChevronDown, CircleCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { MoneyAmount } from "@/src/components/money-amount";
import type { PayRunListItem } from "@/src/modules/payroll/data/get-pay-runs";
import { payRunPayeeGroupLabel } from "@/src/modules/payroll/lib/pay-run-payee-group";
import { payRunStatusLabel } from "@/src/modules/payroll/lib/pay-run-lifecycle";
import type { PayRunMonth } from "@/src/modules/payroll/lib/pay-runs-by-month";

const KIND = { REGULAR: null, CORRECTION: "Correction", OFF_CYCLE: "Off-cycle" } as const;

function Amount({ value }: { value: number | null | undefined }) {
  return value == null ? <span className="text-muted-foreground">None</span> : <MoneyAmount value={value} size="sm" align="end" />;
}

/** One line per past month, staff and board side by side; a month opens to its runs. */
export function PastPayMonths({ months, cleanMonths = 0 }: { months: PayRunMonth<PayRunListItem>[]; cleanMonths?: number }) {
  const years = [...new Set(months.map((month) => month.year))];
  const [year, setYear] = useState(years[0]);
  const [open, setOpen] = useState<string | null>(null);
  // Loading fresh runs can take a year away.
  const shownYear = year && years.includes(year) ? year : years[0];
  const shown = months.filter((month) => month.year === shownYear);
  const currencies = [...new Set(months.map((month) => month.currency))];
  const hasBoard = months.some((month) => month.board);
  const cell = "px-4 py-3 sm:px-5";
  const money = "hidden px-4 py-3 text-right md:table-cell";

  return (
    <section aria-label="Past months" className="overflow-hidden rounded-xl border border-border bg-card" data-testid="past-pay-months">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border px-4 py-3.5 sm:px-5">
        <h2 className="text-base font-semibold text-heading">Past months</h2>
        {cleanMonths > 1 ? (
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground" data-testid="clean-months">
            <CircleCheck className="size-4 shrink-0 text-success" aria-hidden />
            {cleanMonths} months in a row with no corrections
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div role="group" aria-label="Year" className="flex max-w-full gap-1 overflow-x-auto rounded-lg border border-border bg-muted/50 p-1">
          {years.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={item === shownYear}
              onClick={() => {
                setYear(item);
                setOpen(null);
              }}
              className={cn(
                "inline-flex min-h-9 items-center rounded-md border px-3 text-sm font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring",
                item === shownYear ? "border-border bg-card text-foreground shadow-xs" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {item}
            </button>
          ))}
        </div>
        {currencies.length === 1 ? <p className="text-xs text-muted-foreground">All amounts in {currencies[0]}</p> : null}
      </div>
      <table className="phone-cards w-full text-left text-sm">
        <caption className="sr-only">Pay runs in {shownYear}, by month</caption>
        <thead className="border-y border-border bg-[var(--table-head)] text-xs text-muted-foreground">
          <tr>
            <th scope="col" className={cn(cell, "py-2.5")}>Month</th>
            <th scope="col" className={cn(money, "py-2.5")}>Staff gross</th>
            <th scope="col" className={cn(money, "py-2.5")}>Staff net</th>
            {hasBoard ? <th scope="col" className={cn(money, "py-2.5")}>Board gross</th> : null}
            {hasBoard ? <th scope="col" className={cn(money, "py-2.5")}>Board net</th> : null}
            <th scope="col" className={cn(cell, "py-2.5 max-md:text-right")}>Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {shown.map((month) => {
            const expanded = open === month.key;
            const several = month.runs.length > 1;
            return (
              <Fragment key={month.key}>
                <tr className="hover:bg-muted/30">
                  <th scope="row" className={cn(cell, "font-normal")}>
                    <span className="flex items-center gap-1.5">
                      <Link href={`/payroll/runs/${month.runs[0]!.id}`} className="inline-flex min-h-8 items-center font-semibold hover:underline">
                        {month.name}
                      </Link>
                      {several ? (
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-label={`${month.runs.length} pay runs in ${month.name}`}
                          onClick={() => setOpen(expanded ? null : month.key)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {month.runs.length} runs
                          <ChevronDown className={cn("size-3.5 transition-transform", expanded && "rotate-180")} aria-hidden />
                        </button>
                      ) : null}
                    </span>
                    {month.note ? <span className="block text-xs text-muted-foreground">{month.note}</span> : null}
                    {currencies.length > 1 ? <span className="block text-xs text-muted-foreground">{month.currency}</span> : null}
                    <span className="mt-0.5 block text-xs text-muted-foreground md:hidden">
                      Net: {month.staff ? <>staff <MoneyAmount value={month.staff.net} size="sm" className="text-xs" /></> : null}
                      {month.staff && month.board ? " · " : null}
                      {month.board ? <>board <MoneyAmount value={month.board.net} size="sm" className="text-xs" /></> : null}
                    </span>
                  </th>
                  <td data-label="Staff gross" className={money}><Amount value={month.staff?.gross} /></td>
                  <td data-label="Staff net" className={money}><Amount value={month.staff?.net} /></td>
                  {hasBoard ? <td data-label="Board gross" className={money}><Amount value={month.board?.gross} /></td> : null}
                  {hasBoard ? <td data-label="Board net" className={money}><Amount value={month.board?.net} /></td> : null}
                  <td data-label="Status" className={cn(cell, "max-md:text-right")}>
                    <Badge variant={month.finished ? "success" : "warning"}>{month.statusLabel}</Badge>
                  </td>
                </tr>
                {several && expanded ? (
                  <tr className="bg-muted/20">
                    <td colSpan={hasBoard ? 6 : 4} className="px-4 py-1 sm:px-5">
                      <ul role="list" className="divide-y divide-border">
                        {month.runs.map((run) => (
                          <li key={run.id}>
                            <Link href={`/payroll/runs/${run.id}`} className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-0.5 rounded-sm py-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                              <span className="min-w-0 flex-1 basis-48">
                                <span className="font-medium">{run.runNumber}</span>{" "}
                                <span className="text-muted-foreground">
                                  {[run.payeeGroupLabel ?? payRunPayeeGroupLabel(run.payeeGroup), KIND[run.runKind], payRunStatusLabel(run.status)].filter(Boolean).join(" · ")}
                                </span>
                              </span>
                              <span className="text-xs text-muted-foreground">
                                Net <MoneyAmount value={run.totalNet} size="sm" />
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
