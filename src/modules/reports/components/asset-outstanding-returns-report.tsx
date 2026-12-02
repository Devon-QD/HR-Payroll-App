import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { formatDisplayDate } from "@/src/lib/format";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import {
  AssetHolderCell,
  AssetHolderTypeFilter,
  holderTypeParam,
} from "@/src/modules/reports/components/asset-holder-report-ui";
import type { AssetOutstandingReturnsReport } from "@/src/modules/reports/data/get-asset-reports";
import {
  ReportEmptyState,
  ReportLayout,
  ReportSummaryGrid,
} from "@/src/modules/reports/components/report-layout";
import { ReportOverflowActions } from "@/src/modules/reports/components/report-overflow-actions";
import { reportPrintHref } from "@/src/modules/reports/lib/report-print";
import {
  ReportTable,
  ReportTableCell,
  ReportTableRow,
} from "@/src/modules/reports/components/report-table";

function custodianLabel(row: AssetOutstandingReturnsReport["rows"][number]) {
  if (row.employee) {
    return <AssetHolderCell person={row.employee} />;
  }
  if (row.location) {
    return (
      <>
        <span className="font-medium">{row.location.name}</span>
        <div className="mt-0.5 text-xs text-muted-foreground">
          Office · {row.location.code}
        </div>
      </>
    );
  }
  return <span className="text-muted-foreground">—</span>;
}

export function AssetOutstandingReturnsReportView({
  data,
}: {
  data: AssetOutstandingReturnsReport;
}) {
  const holderParam = holderTypeParam(data.holderType);
  return (
    <ReportLayout
      title="Outstanding returns"
      description="Open loans and timed custody that still need return — overdue first when a due date is set. Assets held by Board members who left, or whose term ended or ends within 30 days, are flagged."
      actions={
        <ReportOverflowActions
          printHref={reportPrintHref("/reports/assets/outstanding-returns", {
            holderType: holderParam,
          })}
          exportHref={`/reports/assets/outstanding-returns/export${
            holderParam ? `?holderType=${holderParam}` : ""
          }`}
        />
      }
      filters={
        <AssetHolderTypeFilter
          basePath="/reports/assets/outstanding-returns"
          current={data.holderType}
        />
      }
    >
      <ReportSummaryGrid
        items={[
          { label: "Outstanding", value: data.summary.total },
          { label: "Overdue", value: data.summary.overdue },
          { label: "Due within 14 days", value: data.summary.dueSoon },
          { label: "No due date", value: data.summary.noDueDate },
          { label: "Board term flags", value: data.summary.boardFlagged },
        ]}
      />

      {data.rows.length === 0 ? (
        <ReportEmptyState
          message="No outstanding returns."
          hint="Open loans and assignments with an expected return date appear here."
        />
      ) : (
        <ReportTable
          headers={[
            "Asset",
            "Type",
            "Custodian",
            "Assigned",
            "Expected return",
            "Status",
          ]}
        >
          {data.rows.map((row) => (
            <ReportTableRow key={row.assignmentId}>
              <ReportTableCell>
                <Link
                  href={`/assets/${row.assetId}`}
                  className="font-medium hover:underline"
                >
                  {row.assetNumber}
                </Link>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {labelAssetEnum(row.category)} ·{" "}
                  {labelAssetEnum(row.assetType)}
                </div>
              </ReportTableCell>
              <ReportTableCell className="text-xs">
                {labelAssetEnum(row.assignmentType)}
              </ReportTableCell>
              <ReportTableCell>{custodianLabel(row)}</ReportTableCell>
              <ReportTableCell>
                {formatDisplayDate(row.assignedAt, { fallback: "—" })}
              </ReportTableCell>
              <ReportTableCell>
                {row.expectedReturnAt
                  ? formatDisplayDate(row.expectedReturnAt, { fallback: "—" })
                  : "—"}
              </ReportTableCell>
              <ReportTableCell>
                {row.boardFlag ? (
                  <Badge variant="warning" className="mb-1" data-testid="board-term-flag">
                    {row.boardFlag}
                  </Badge>
                ) : null}
                {row.isOverdue ? (
                  <Badge variant="warning">
                    Overdue
                    {row.daysOverdue != null ? ` · ${row.daysOverdue}d` : ""}
                  </Badge>
                ) : row.expectedReturnAt ? (
                  <Badge variant="secondary">Due</Badge>
                ) : row.assignmentType === "LOAN" ? (
                  <Badge variant="secondary">Open loan</Badge>
                ) : row.boardFlag ? null : (
                  <Badge variant="secondary">Open</Badge>
                )}
              </ReportTableCell>
            </ReportTableRow>
          ))}
        </ReportTable>
      )}
    </ReportLayout>
  );
}
