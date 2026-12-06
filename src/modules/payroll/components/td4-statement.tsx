import type { Td4Record } from "@/src/modules/payroll/lib/td4";

function money(value: number | null) {
  return value == null ? "—" : value.toLocaleString("en-TT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** The figures on a TD4, as label/value rows (print views and the employee's page). */
export function td4StatementRows(record: Td4Record): Array<[string, string]> {
  const rows: Array<[string, string]> = [
    ["Certificate type", record.td4Type],
    ["Employee BIR number", record.employeeBirNumber || "—"],
    ["NIS number", record.employeeNisNumber || "—"],
    ["Address", record.employeeAddress || "—"],
    ["Weeks employed", String(record.weeksEmployed)],
    ["Remuneration", money(record.remuneration)],
  ];
  if (record.commission) rows.push(["Commission", money(record.commission)]);
  if (record.allowanceIt76) rows.push(["Allowance (IT 76)", money(record.allowanceIt76)]);
  rows.push(["Travel allowance", money(record.travelAllowance)], ["Other allowance", money(record.otherAllowance)]);
  if (record.previousIncome) rows.push(["Previous years' income", money(record.previousIncome)]);
  rows.push(
    ["Gross earnings", money(record.grossEarnings)],
    ["NIS deducted", money(record.nisDeducted)],
    ["Income tax (PAYE)", money(record.incomeTax)],
    ["Health surcharge weeks", `${record.healthSurchargeWeeks} (${record.healthSurchargeWeeksHigher} @ $8.25, ${record.healthSurchargeWeeksLower} @ $4.80)`],
    ["Health surcharge", money(record.healthSurchargeAmount)],
  );
  return rows;
}

/** One employee's TD4 figures as a printable statement. */
export function Td4Statement({ record, note, heading }: { record: Td4Record; note?: string; heading?: string }) {
  return (
    <section className="mb-8 break-after-page space-y-3" data-testid="td4-statement">
      <h2 className="text-base font-semibold">
        {heading ?? record.employeeName} <span className="font-normal text-muted-foreground">· {record.employeeNumber} · Income year {record.incomeYear}</span>
      </h2>
      <table className="w-full max-w-xl text-sm">
        <tbody>
          {td4StatementRows(record).map(([label, value]) => (
            <tr key={label} className="border-b border-border/50">
              <td className="py-1.5 pr-4 text-muted-foreground">{label}</td>
              <td className="py-1.5 text-right tabular-nums">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted-foreground">
        {note ??
          `Statement of the figures on your ${record.incomeYear} TD4 (Certificate of Emoluments). Your official TD4 is issued on the Inland Revenue Division's form.`}
      </p>
    </section>
  );
}
