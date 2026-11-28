import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { formatDisplayDate } from "@/src/lib/format";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import type { AssetUnassignedReport } from "@/src/modules/reports/data/get-asset-reports";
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

export function AssetUnassignedReportView({
  data,
}: {
  data: AssetUnassignedReport;
}) {
  const topCategories = Object.entries(data.summary.byCategory)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  return (
    <ReportLayout
      title="Unassigned assets"
      description="Assets in AVAILABLE status — the free pool ready for assignment."
      actions={
        <ReportOverflowActions
          printHref={reportPrintHref("/reports/assets/unassigned")}
          exportHref="/reports/assets/unassigned/export"
        />
      }
    >
      <ReportSummaryGrid
        items={[
          { label: "Unassigned", value: data.summary.total },
          ...topCategories.map(([category, count]) => ({
            label: labelAssetEnum(category),
            value: count,
          })),
        ]}
      />

      {data.rows.length === 0 ? (
        <ReportEmptyState message="No available assets in the pool." />
      ) : (
        <ReportTable
          headers={[
            "Asset",
            "Category",
            "Type",
            "Condition",
            "Location",
            "Warranty",
          ]}
        >
          {data.rows.map((row) => (
            <ReportTableRow key={row.id}>
              <ReportTableCell>
                <Link
                  href={`/assets/${row.id}`}
                  className="font-medium hover:underline"
                >
                  {row.assetNumber}
                </Link>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {[row.manufacturer, row.modelName].filter(Boolean).join(" ") ||
                    row.serialNumber ||
                    "—"}
                </div>
              </ReportTableCell>
              <ReportTableCell className="text-xs">
                {labelAssetEnum(row.category)}
              </ReportTableCell>
              <ReportTableCell className="text-xs">
                {labelAssetEnum(row.assetType)}
              </ReportTableCell>
              <ReportTableCell>
                <Badge variant="secondary">
                  {labelAssetEnum(row.condition)}
                </Badge>
              </ReportTableCell>
              <ReportTableCell className="text-xs">
                {row.location?.name ?? "—"}
              </ReportTableCell>
              <ReportTableCell>
                {formatDisplayDate(row.warrantyEndsOn, { fallback: "—" })}
              </ReportTableCell>
            </ReportTableRow>
          ))}
        </ReportTable>
      )}
    </ReportLayout>
  );
}
