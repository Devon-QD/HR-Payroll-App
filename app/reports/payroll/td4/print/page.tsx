import type { Metadata } from "next";

import { getTd4AnnualReturn } from "@/src/modules/payroll/data/get-td4-annual-return";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { resolveTd4Year } from "@/src/modules/payroll/lib/td4-download";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = { title: "Print TD4 statements" };
export const dynamic = "force-dynamic";

function money(value: number) {
  return value.toLocaleString("en-TT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** One page per employee: the TD4 figures, for checking (IRD's template is the certificate). */
export default async function Td4PrintPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  await requirePayrollViewAccess();
  const { year } = await searchParams;
  const data = await getTd4AnnualReturn(resolveTd4Year(year));
  const rows = (record: (typeof data.records)[number]): Array<[string, string]> => [
    ["Employee BIR number", record.employeeBirNumber || "—"],
    ["NIS number", record.employeeNisNumber || "—"],
    ["Address", record.employeeAddress || "—"],
    ["Weeks employed", String(record.weeksEmployed)],
    ["Remuneration", money(record.remuneration)],
    ["Travel allowance", money(record.travelAllowance)],
    ["Other allowance", money(record.otherAllowance)],
    ["Gross earnings", money(record.grossEarnings)],
    ["NIS deducted", money(record.nisDeducted)],
    ["Income tax (PAYE)", money(record.incomeTax)],
    ["Health surcharge weeks", `${record.healthSurchargeWeeks} (${record.healthSurchargeWeeksHigher} @ $8.25, ${record.healthSurchargeWeeksLower} @ $4.80)`],
    ["Health surcharge", money(record.healthSurchargeAmount)],
  ];
  return (
    <ReportPrintPage title={`TD4 statements ${data.year}`} metaLines={[`Employer: ${data.employer.tradeName}`, `BIR ${data.employer.birNumber || "not set"} · ${data.employer.payeNumber || "PAYE account not set"}`]}>
      {data.records.map((record) => (
        <section key={record.employeeId} className="mb-8 break-after-page space-y-3" data-testid="td4-statement">
          <h2 className="text-base font-semibold">
            {record.employeeName} <span className="font-normal text-muted-foreground">· {record.employeeNumber} · Income year {record.incomeYear}</span>
          </h2>
          <table className="w-full max-w-xl text-sm">
            <tbody>
              {rows(record).map(([label, value]) => (
                <tr key={label} className="border-b border-border/50">
                  <td className="py-1.5 pr-4 text-muted-foreground">{label}</td>
                  <td className="py-1.5 text-right tabular-nums">{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-muted-foreground">
            Statement of the figures on your {record.incomeYear} TD4 (Certificate of Emoluments). Your official TD4 is issued on the Inland Revenue Division&apos;s form.
          </p>
        </section>
      ))}
    </ReportPrintPage>
  );
}
