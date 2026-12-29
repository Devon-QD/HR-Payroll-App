import { ReportCompleteness } from "@/src/modules/reports/components/report-completeness";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDisplayDate } from "@/src/lib/format";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import { BoardHolderChip } from "@/src/modules/assets/components/board-holder-chip";
import {
  AssetHolderTypeFilter,
  holderTypeParam,
} from "@/src/modules/reports/components/asset-holder-report-ui";
import type { AssetWarrantyReport } from "@/src/modules/reports/data/get-asset-reports";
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

const WINDOW_OPTIONS = [
  { value: "30", label: "30 days" },
  { value: "60", label: "60 days" },
  { value: "90", label: "90 days" },
  { value: "expired", label: "Expired" },
  { value: "all", label: "All with warranty" },
] as const;

function windowLabel(window: AssetWarrantyReport["window"]): string {
  switch (window) {
    case "expired":
      return "expired warranties";
    case "all":
      return "all warranty end dates";
    default:
      return `the next ${window} days (including expired)`;
  }
}

function expiryLabel(category: string): string {
  switch (category) {
    case "EXPIRED":
      return "Expired";
    case "WITHIN_30_DAYS":
      return "≤ 30 days";
    case "WITHIN_60_DAYS":
      return "≤ 60 days";
    case "WITHIN_90_DAYS":
      return "≤ 90 days";
    case "LATER":
      return "Later";
    default:
      return category;
  }
}

export function AssetWarrantyReportView({
  data,
}: {
  data: AssetWarrantyReport;
}) {
  const holderParam = holderTypeParam(data.holderType);
  const exportHref = `/reports/assets/warranty/export?window=${data.window}${
    holderParam ? `&holderType=${holderParam}` : ""
  }`;

  return (
    <ReportLayout
      title="Warranty expiration"
      description="Assets with warranty end dates. Choose a window to focus on warranties ending soon."
      actions={
        <ReportOverflowActions
          printHref={reportPrintHref("/reports/assets/warranty", {
            window: data.window,
            holderType: holderParam,
            })}
          exportHref={exportHref}
        />
      }
      filters={
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Showing warranties in{" "}
            <span className="font-medium text-foreground">
              {windowLabel(data.window)}
            </span>
            .
          </p>
          <div className="flex flex-wrap gap-2">
            {WINDOW_OPTIONS.map((option) => (
              <Button
                key={option.value}
                nativeButton={false}
                variant={data.window === option.value ? "default" : "outline"}
                size="sm"
                render={
                  <Link
                    href={`/reports/assets/warranty?window=${option.value}${
                      holderParam ? `&holderType=${holderParam}` : ""
                    }`}
                  />
                }
              >
                {option.label}
              </Button>
            ))}
          </div>
          <AssetHolderTypeFilter
            basePath="/reports/assets/warranty"
            current={data.holderType}
            params={{ window: data.window }}
          />
        </div>
      }
    >
      <ReportCompleteness details={["warranty"]} />
      <ReportSummaryGrid
        items={[
          {
            label: "With warranty",
            value: data.summary.totalWithWarranty,
          },
          { label: "Within 30 days", value: data.summary.within30Days },
          { label: "Within 90 days", value: data.summary.within90Days },
          { label: "Expired", value: data.summary.expired },
        ]}
      />

      {data.rows.length === 0 ? (
        <ReportEmptyState
          message={`No assets with warranties in ${windowLabel(data.window)}.`}
          hint={
            data.summary.totalWithWarranty > 0
              ? `${data.summary.totalWithWarranty} asset${data.summary.totalWithWarranty === 1 ? "" : "s"} have warranty dates outside this window — try “All with warranty”.`
              : "No warranty end dates are recorded on active assets."
          }
        />
      ) : (
        <ReportTable
          headers={[
            "Asset",
            "Category",
            "Custodian",
            "Warranty ends",
            "Expiry",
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
                  {labelAssetEnum(row.assetType)}
                  {row.serialNumber ? ` · ${row.serialNumber}` : ""}
                </div>
              </ReportTableCell>
              <ReportTableCell className="text-xs">
                {labelAssetEnum(row.category)}
              </ReportTableCell>
              <ReportTableCell className="text-xs">
                {row.assignedEmployee ? (
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    {employeeDisplayName(row.assignedEmployee)}
                    <BoardHolderChip holder={row.assignedEmployee} />
                  </span>
                ) : (
                  row.location?.name ?? "—"
                )}
              </ReportTableCell>
              <ReportTableCell>
                {formatDisplayDate(row.warrantyEndsOn, { fallback: "—" })}
              </ReportTableCell>
              <ReportTableCell>
                <Badge
                  variant={
                    row.expiryCategory === "EXPIRED" ||
                    row.expiryCategory === "WITHIN_30_DAYS"
                      ? "warning"
                      : "secondary"
                  }
                >
                  {expiryLabel(row.expiryCategory)}
                </Badge>
              </ReportTableCell>
            </ReportTableRow>
          ))}
        </ReportTable>
      )}
    </ReportLayout>
  );
}
