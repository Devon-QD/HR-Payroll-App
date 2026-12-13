import Link from "next/link";

import { Button } from "@/components/ui/button";
import { formatDisplayDate } from "@/src/lib/format";
import { ReportEmptyState, ReportLayout, ReportSummaryGrid } from "@/src/modules/reports/components/report-layout";
import { ReportOverflowActions } from "@/src/modules/reports/components/report-overflow-actions";
import { ReportTable, ReportTableCell, ReportTableRow } from "@/src/modules/reports/components/report-table";
import { reportPrintHref } from "@/src/modules/reports/lib/report-print";
import { policyReportQuery, type PolicyReport } from "@/src/modules/signoff/data/get-policy-compliance";

const SELECT = "h-9 rounded-lg border border-input bg-card px-3 text-sm";

export function PolicyComplianceReportView({ report }: { report: PolicyReport }) {
  const { rows } = report;
  const query = policyReportQuery(report);
  const count = (state: string) => rows.filter((r) => r.state === state).length;
  return (
    <ReportLayout
      title="Policy acknowledgements"
      description="Who has read, signed or acknowledged each policy, and who still has to. People without an active login can't be asked, so they are not listed."
      actions={<ReportOverflowActions printHref={reportPrintHref(`/reports/people/policies${query}`)} exportHref={`/reports/people/policies/export${query}`} />}
    >
      <form className="mb-6 flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm"><span className="block text-xs text-muted-foreground">Policy</span>
          <select name="policy" defaultValue={report.policyId} className={SELECT}>
            <option value="">All policies</option>
            {report.policies.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm"><span className="block text-xs text-muted-foreground">Show</span>
          <select name="show" defaultValue={report.show} className={SELECT}>
            <option value="all">Everyone asked</option>
            <option value="outstanding">Still to do</option>
          </select>
        </label>
        <Button type="submit" variant="outline">Show</Button>
      </form>
      <ReportSummaryGrid items={[{ label: "Overdue", value: count("overdue") }, { label: "Waiting", value: count("waiting") }, { label: "To be checked", value: count("checking") }, ...(report.show === "all" ? [{ label: "Done", value: count("signed") }] : [])]} />
      {rows.length === 0 ? <ReportEmptyState message={report.show === "outstanding" ? "Nothing is outstanding." : "Nobody is asked for a policy here."} /> : (
        <ReportTable headers={["Employee", "Department", "Policy", "Status", "Finish by", "Last done"]}>
          {rows.map((r) => (
            <ReportTableRow key={r.key}>
              <ReportTableCell><Link href={`/people/employees/${r.employeeId}`} className="font-medium hover:underline">{r.name}</Link><div className="mt-0.5 text-xs text-muted-foreground">{r.employeeNumber}</div></ReportTableCell>
              <ReportTableCell>{r.department ?? "—"}</ReportTableCell>
              <ReportTableCell><Link href={`/announcements/policies/${r.policyId}`} className="hover:underline">{r.policy}</Link><div className="mt-0.5 text-xs text-muted-foreground">{r.asked}</div></ReportTableCell>
              <ReportTableCell>{r.status}</ReportTableCell>
              <ReportTableCell>{r.due ? formatDisplayDate(r.due) : "—"}</ReportTableCell>
              <ReportTableCell>{r.doneOn ? `Version ${r.doneVersion} · ${formatDisplayDate(r.doneOn)}` : "—"}</ReportTableCell>
            </ReportTableRow>
          ))}
        </ReportTable>
      )}
    </ReportLayout>
  );
}
