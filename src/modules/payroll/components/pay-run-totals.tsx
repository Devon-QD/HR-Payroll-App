import type { ReactNode } from "react";

import { MoneyAmount } from "@/src/components/money-amount";
import { Term } from "@/src/components/ui/term";
import type { PreviousRunTotals } from "@/src/modules/payroll/data/get-previous-run-totals";
import { roundToCents } from "@/src/modules/payroll/lib/money";
import { amountChange } from "@/src/modules/payroll/lib/pay-run-changes";

type RunTotals = {
  currency: string;
  sourceRunNumber?: string | null;
  totalGross: string | number;
  totalDeductions: string | number;
  totalNet: string | number;
  totalPaye: string | number;
  totalNisEmployee: string | number;
  totalHealthSurcharge: string | number;
};

const other = (deductions: number, paye: number, nis: number, health: number) => roundToCents(deductions - paye - nis - health);

/** Gross to net in one row: what was taken, what is paid, and what moved since last time. */
export function PayRunTotals({ run, previous = null, plain = false }: { run: RunTotals; previous?: PreviousRunTotals | null; /** Inside another card: no border of its own. */ plain?: boolean }) {
  const [gross, paye, nis, health, deductions, net] = [run.totalGross, run.totalPaye, run.totalNisEmployee, run.totalHealthSurcharge, run.totalDeductions, run.totalNet].map(Number) as [number, number, number, number, number, number];
  const figures: { key: string; label: ReactNode; value: number; before?: number }[] = [
    { key: "gross", label: "Gross", value: gross, before: previous?.gross },
    { key: "paye", label: <Term code="PAYE">PAYE</Term>, value: paye, before: previous?.paye },
    { key: "nis", label: <Term code="NIS">NIS</Term>, value: nis, before: previous?.nis },
    { key: "hs", label: <Term code="HS">Health Surcharge</Term>, value: health, before: previous?.healthSurcharge },
    { key: "other", label: "Other deductions", value: other(deductions, paye, nis, health), before: previous ? other(previous.deductions, previous.paye, previous.nis, previous.healthSurcharge) : undefined },
    { key: "net", label: "Net pay", value: net, before: previous?.net },
  ];
  return (
    <section aria-label="Totals" className={plain ? undefined : "overflow-hidden rounded-xl border border-border bg-card"} data-testid="pay-run-totals">
      {/* One pixel of the border colour shows between the cells, however many fit in a row. */}
      <dl className="grid grid-cols-2 gap-px bg-border sm:grid-cols-3 xl:grid-cols-6">
        {figures.map((figure) => (
          <div key={figure.key} className="min-w-0 bg-card px-4 py-3.5 sm:px-5">
            <dt className="text-xs text-muted-foreground">{figure.label}</dt>
            <dd data-figure={figure.key}>
              <MoneyAmount value={figure.value} className="text-lg font-bold" />
            </dd>
            {figure.before != null ? (
              <dd className="text-xs text-muted-foreground">{amountChange(figure.value, figure.before)}</dd>
            ) : null}
          </div>
        ))}
      </dl>
      <p className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
        All amounts in {run.currency}.{previous ? ` Compared with ${previous.period}.` : ""}
        {run.sourceRunNumber ? ` Made from ${run.sourceRunNumber}.` : ""}
      </p>
    </section>
  );
}
