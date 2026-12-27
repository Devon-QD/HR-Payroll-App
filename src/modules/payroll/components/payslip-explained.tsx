import Link from "next/link";

import { formatMoney } from "@/src/lib/format";
import { PayRunFold } from "@/src/modules/payroll/components/pay-run-fold";
import { explainPayslip, payslipChanges, type ExplainedLine, type PayslipChange } from "@/src/modules/payroll/lib/explain-payslip";
import type { PayslipPreview } from "@/src/modules/payroll/lib/payslip-preview";

const row = "flex items-start justify-between gap-4 px-4 py-3 text-sm sm:px-5";
const amount = "shrink-0 font-medium tabular-nums";

function Lines({ title, lines, total, currency }: { title: string; lines: ExplainedLine[]; total: { label: string; amount: number; meaning: string }; currency: string }) {
  return (
    <section>
      <h3 className="bg-muted/40 px-4 py-2 text-sm font-semibold text-heading sm:px-5">{title}</h3>
      <dl className="divide-y divide-border">
        {[...lines, total].map((line) => (
          <div key={line.label} className={row}>
            <div className="min-w-0">
              <dt className={line === total ? "font-semibold" : "font-medium"}>{line.label}</dt>
              <dd className="text-muted-foreground">{line.meaning}</dd>
            </div>
            <dd className={amount}>{formatMoney(line.amount, { currency })}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const changeText = (line: PayslipChange, currency: string) =>
  line.before == null ? "Not on the last payslip" : line.now == null ? "On the last payslip, not this one" : `It was ${formatMoney(line.before, { currency })}`;

/** Above a payslip on screen, for the person it belongs to. The payslip itself stays as it is. */
export function PayslipExplained({ payslip, previous }: { payslip: PayslipPreview; previous: { periodName: string; payslip: PayslipPreview } | null }) {
  const { currency } = payslip;
  const { earnings, deductions } = explainPayslip(payslip);
  const changes = previous ? payslipChanges(payslip, previous.payslip) : null;
  const net = changes?.netDifference ?? 0;
  const hint = net === 0 ? "Take-home pay is the same" : `Take-home pay is ${formatMoney(Math.abs(net), { currency })} ${net > 0 ? "more" : "less"}`;
  return (
    <div className="mb-4 space-y-3 print:hidden" data-testid="payslip-explained">
      {previous && changes ? (
        <PayRunFold title={`What changed since ${previous.periodName}`} hint={hint} testId="payslip-changes">
          {changes.lines.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted-foreground sm:px-5">Every line is the same as last time.</p>
          ) : (
            <ul className="divide-y divide-border">
              {changes.lines.map((line) => (
                <li key={`${line.side}-${line.label}`} className={row}>
                  <div className="min-w-0">
                    <p className="font-medium">{line.label}</p>
                    <p className="text-muted-foreground">{changeText(line, currency)}</p>
                  </div>
                  <p className={amount}>
                    {formatMoney(Math.abs(line.difference), { currency })} {line.difference > 0 ? "more" : "less"}
                    {line.side === "deduction" ? " taken" : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </PayRunFold>
      ) : null}
      <PayRunFold title="What each line means" hint="Every line on this payslip, in plain words" testId="payslip-lines">
        <Lines title="What you earned" lines={earnings} currency={currency} total={{ label: "Gross pay", amount: payslip.grossPay, meaning: "What you earned before anything is taken off." }} />
        <Lines title="What was taken off" lines={deductions} currency={currency} total={{ label: "Total deductions", amount: payslip.totalDeductions, meaning: "Everything taken from this pay." }} />
        <div className={`${row} border-t border-border`}>
          <div className="min-w-0">
            <p className="font-semibold">Net pay</p>
            <p className="text-muted-foreground">Your take-home pay: what is left for you.</p>
          </div>
          <p className={amount}>{formatMoney(payslip.netPay, { currency })}</p>
        </div>
        <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground sm:px-5">
          PAYE looks high? <Link href="/guides#hand-in-td1" className="font-medium text-primary underline-offset-4 hover:underline">Check that payroll has your TD1</Link>. Something looks wrong?{" "}
          <Link href="/messages/r/new" className="font-medium text-primary underline-offset-4 hover:underline">Ask for help</Link>.
        </p>
      </PayRunFold>
    </div>
  );
}
