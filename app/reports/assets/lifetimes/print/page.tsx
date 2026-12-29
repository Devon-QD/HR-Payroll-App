import type { Metadata } from "next";

import { formatDisplayDate } from "@/src/lib/format";
import { ageText, type LifetimeRow } from "@/src/modules/assets/lib/asset-lifetime";
import { ReportPrintEmptyState, ReportPrintSection, ReportPrintTable, ReportPrintTableCell, ReportPrintTableRow } from "@/src/modules/reports/components/report-print-table";
import { getAssetLifetimes } from "@/src/modules/reports/data/get-asset-lifetimes";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { lastsLabel, leftOut, reasonLabel } from "@/src/modules/reports/lib/asset-lifetimes-export";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = { title: "Print how long things last" };
export const dynamic = "force-dynamic";

function Rows({ title, header, rows }: { title: string; header: string; rows: LifetimeRow[] }) {
  return (
    <ReportPrintSection title={title}>
      <ReportPrintTable headers={[header, "Retired", "Usually lasts", "Main reason", "In use now"]}>
        {rows.map((r) => (
          <ReportPrintTableRow key={r.key}>
            <ReportPrintTableCell>{r.label}</ReportPrintTableCell>
            <ReportPrintTableCell>{r.retired}</ReportPrintTableCell>
            <ReportPrintTableCell>{lastsLabel(r)}</ReportPrintTableCell>
            <ReportPrintTableCell>{reasonLabel(r)}</ReportPrintTableCell>
            <ReportPrintTableCell>{r.inUse}</ReportPrintTableCell>
          </ReportPrintTableRow>
        ))}
      </ReportPrintTable>
    </ReportPrintSection>
  );
}

export default async function AssetLifetimesPrintPage() {
  await requireReportAccess(findReportDefinition("asset-lifetimes")!);
  const data = await getAssetLifetimes();
  return (
    <ReportPrintPage title="How long things last" metaLines={[`${data.totals.retired} retired, ${data.totals.lost + data.totals.stolen} lost or stolen`, ...leftOut(data.totals)]}>
      {data.kinds.length === 0 ? (
        <ReportPrintSection>
          <ReportPrintEmptyState message="Nothing has been retired yet." />
        </ReportPrintSection>
      ) : (
        <>
          <Rows title="By kind" header="Kind" rows={data.kinds} />
          <Rows title="By department" header="Department" rows={data.departments} />
        </>
      )}
      {data.next.length > 0 ? (
        <ReportPrintSection title="Likely next">
          <ReportPrintTable headers={["Asset", "Kind", "With", "Age", "Usually lasts", "Reaches it"]}>
            {data.next.map((r) => (
              <ReportPrintTableRow key={r.id}>
                <ReportPrintTableCell>{r.label}</ReportPrintTableCell>
                <ReportPrintTableCell>{r.kind}</ReportPrintTableCell>
                <ReportPrintTableCell>{[r.holder, r.department].filter(Boolean).join(" · ") || "—"}</ReportPrintTableCell>
                <ReportPrintTableCell>{ageText(r.ageDays)}</ReportPrintTableCell>
                <ReportPrintTableCell>{ageText(r.usualDays)}</ReportPrintTableCell>
                <ReportPrintTableCell>{formatDisplayDate(r.dueOn)}</ReportPrintTableCell>
              </ReportPrintTableRow>
            ))}
          </ReportPrintTable>
        </ReportPrintSection>
      ) : null}
    </ReportPrintPage>
  );
}
