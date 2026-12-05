import type { Metadata } from "next";

import { Ni184Table, Ni187Summary } from "@/src/modules/payroll/components/nis-monthly-return-view";
import { getNisMonthlyReturn } from "@/src/modules/payroll/data/get-nis-monthly-return";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = { title: "Print NIS monthly return" };
export const dynamic = "force-dynamic";

export default async function NisReturnPrintPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  await requirePayrollViewAccess();
  const { period } = await searchParams;
  const data = await getNisMonthlyReturn(period);
  const e = data.employer;
  return (
    <ReportPrintPage
      title={`NIS contributions · ${data.monthLabel}`}
      wide
      metaLines={[
        `Employer's trade name: ${e.tradeName}`,
        `Address: ${e.address || "—"} · Telephone: ${e.telephone || "—"}`,
        `Employer's registration number: ${e.nisRegistrationNumber || "—"}`,
      ]}
    >
      {data.groups.map((group) => (
        <section key={group.frequency} className="mb-8 break-after-page space-y-4">
          <h2 className="text-base font-semibold">
            NI 184 · Contribution period {group.periodStart} to {group.periodEnd} · {group.summary.weeksInPeriod} weeks · {group.lines.length} employees
          </h2>
          <Ni184Table group={group} />
          <h2 className="pt-4 text-base font-semibold">NI 187 · Contributions due for {data.monthLabel}</h2>
          <Ni187Summary group={group} />
          <div className="grid grid-cols-3 gap-6 pt-8 text-sm">
            <p className="border-t border-foreground pt-1">Prepared by: {e.preparedBy}</p>
            <p className="border-t border-foreground pt-1">Signature of employer</p>
            <p className="border-t border-foreground pt-1">Date</p>
          </div>
        </section>
      ))}
    </ReportPrintPage>
  );
}
