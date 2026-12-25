import type { ReactNode } from "react";

import { MoneyAmount } from "@/src/components/money-amount";
import { Term } from "@/src/components/ui/term";
import { roundToCents } from "@/src/modules/payroll/lib/money";
import { grossChangeNote } from "@/src/modules/payroll/lib/pay-run-gross-change";

type RunTotals = {
  runKind: string;
  currency: string;
  sourceRunNumber?: string | null;
  totalGross: string | number;
  totalDeductions: string | number;
  totalNet: string | number;
  totalPaye: string | number;
  totalNisEmployee: string | number;
  totalHealthSurcharge: string | number;
};

/** Gross to net in one row: what was taken, and what is paid. */
export function PayRunTotals({ run, recentGross }: { run: RunTotals; recentGross: readonly { label: string; gross: number }[] }) {
  const other = roundToCents(
    Number(run.totalDeductions) - Number(run.totalPaye) - Number(run.totalNisEmployee) - Number(run.totalHealthSurcharge),
  );
  const figures: { key: string; label: ReactNode; value: string | number; main?: boolean }[] = [
    { key: "gross", label: "Gross", value: run.totalGross, main: true },
    { key: "paye", label: <Term code="PAYE">PAYE</Term>, value: run.totalPaye },
    { key: "nis", label: <Term code="NIS">NIS</Term>, value: run.totalNisEmployee },
    { key: "hs", label: <Term code="HS">Health Surcharge</Term>, value: run.totalHealthSurcharge },
    { key: "other", label: "Other deductions", value: other },
    { key: "net", label: "Net pay", value: run.totalNet, main: true },
  ];
  // Corrections and off-cycle runs aren't part of the regular trend.
  const change = run.runKind === "REGULAR" ? grossChangeNote(recentGross) : null;
  return (
    <section aria-label="Totals" className="space-y-3 rounded-xl border border-border bg-card px-5 py-4" data-testid="pay-run-totals">
      <dl className="grid grid-cols-2 items-end gap-4 sm:grid-cols-3 xl:grid-cols-6">
        {figures.map((figure) => (
          <div key={figure.key} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{figure.label}</dt>
            <dd className="mt-0.5">
              <MoneyAmount value={figure.value} className={figure.main ? "text-xl" : undefined} />
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        All amounts in {run.currency}.{change ? ` ${change}` : ""}
        {run.sourceRunNumber ? ` Made from ${run.sourceRunNumber}.` : ""}
      </p>
    </section>
  );
}
