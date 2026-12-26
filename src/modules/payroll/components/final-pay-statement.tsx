"use client";

import { Printer, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { formatDisplayDate } from "@/src/lib/format";
import type { FinalPayStatementView } from "@/src/modules/payroll/data/get-final-pay";
import type { FinalPayRow } from "@/src/modules/payroll/lib/final-pay";
import { PAYSLIP_PAGE_STYLE } from "@/src/modules/payroll/lib/payslip-print-page-css";

const money = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Lines({ name, rows, total, amount }: { name: string; rows: FinalPayRow[]; total: string; amount: number }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-[0.8125rem] text-muted-foreground"><th scope="col" className="border-b border-border px-1 py-2 text-left font-semibold">{name}</th><th scope="col" className="border-b border-border px-1 py-2 text-right font-semibold">TTD</th></tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key}><th scope="row" className="border-b border-border px-1 py-2 text-left font-normal">{row.name}</th><td className="border-b border-border px-1 py-2 text-right tabular-nums">{money(row.amount ?? 0)}</td></tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="font-semibold"><th scope="row" className="px-1 py-2 text-left">{total}</th><td className="px-1 py-2 text-right tabular-nums">{money(amount)}</td></tr>
      </tfoot>
    </table>
  );
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div><p className="text-[0.8125rem] text-muted-foreground">{label}</p><p className="font-semibold">{value}</p></div>
);

/** One A4 page for the leaver, after payment. */
export function FinalPayStatement({ view, closeHref }: { view: FinalPayStatementView; closeHref: string }) {
  return (
    <div className="w-full min-w-0 bg-background text-foreground print:min-h-0">
      <style>{PAYSLIP_PAGE_STYLE}</style>
      <div className="sticky top-0 z-50 border-b border-border/70 bg-background px-4 py-3 text-foreground print:hidden">
        <div className="mx-auto flex max-w-[210mm] flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">{view.name} · Final pay statement</p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => window.print()}><Printer />Print</Button>
            <Button nativeButton={false} variant="ghost" render={<Link href={closeHref} />}><X />Close</Button>
          </div>
        </div>
      </div>
      <article data-testid="final-pay-statement" className="mx-auto flex w-full max-w-[210mm] flex-col gap-6 px-4 py-6 sm:px-12 sm:py-10 print:max-w-none print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-[3px] border-primary pb-4">
          <div><p className="text-sm text-muted-foreground">{view.organization}</p><h1 className="text-2xl font-semibold">Final pay statement</h1></div>
          <p className="text-sm sm:text-right">Paid {formatDisplayDate(view.paidOn)}<br /><span className="text-muted-foreground">Pay run {view.runNumber}</span></p>
        </header>
        <div className="flex flex-wrap gap-x-10 gap-y-3">
          <Fact label="Name" value={view.name} />
          <Fact label="Worked" value={`${formatDisplayDate(view.from)} to ${formatDisplayDate(view.to)}`} />
          {view.job ? <Fact label="Job" value={view.job} /> : null}
        </div>
        <Lines name="Pay" rows={view.pay} total="Before deductions" amount={view.totals.gross} />
        <Lines name="Taken off" rows={view.off} total="Deductions" amount={view.totals.deductions} />
        <div className="space-y-1 rounded-lg border border-primary/30 bg-primary/8 px-5 py-4">
          {view.banks.length > 1 ? view.banks.map((bank) => (
            <p key={`${bank.name}${bank.ending}`} className="flex justify-between gap-4 text-sm"><span>Paid to {bank.name}{bank.ending ? `, ending ${bank.ending}` : ""}</span><span className="tabular-nums">{money(bank.amount)}</span></p>
          )) : null}
          <p className="flex flex-wrap items-center justify-between gap-4">
            <span className="font-semibold">{view.banks.length === 1 ? `Paid to ${view.banks[0]!.name}${view.banks[0]!.ending ? `, ending ${view.banks[0]!.ending}` : ""}` : "Paid to you"}</span>
            <span className="text-2xl font-semibold tabular-nums">{money(view.totals.net)}</span>
          </p>
        </div>
        <div className="space-y-1.5 text-sm">
          <p className="font-semibold">What comes next</p>
          <p>Your TD4 for {view.taxYear} will be sent to you after the year ends.</p>
          <p className="text-muted-foreground">{[view.sentBy ? `Worked out by ${view.sentBy}.` : null, view.approvedBy ? `Approved by ${view.approvedBy}, ${formatDisplayDate(view.approvedAt)}.` : null].filter(Boolean).join(" ")}</p>
        </div>
      </article>
    </div>
  );
}
