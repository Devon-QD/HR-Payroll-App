import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { formatDisplayDate } from "@/src/lib/format";
import {
  ASSET_CATEGORIES,
  labelAssetEnum,
} from "@/src/modules/assets/lib/asset-enums";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import {
  groupAssetRegisterRows,
  type AssetRegisterReport,
} from "@/src/modules/reports/data/get-asset-reports";
import {
  ReportEmptyState,
  ReportGenerateButton,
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

function buildQuery(data: AssetRegisterReport): string {
  const params = new URLSearchParams();
  if (data.groupBy !== "none") params.set("groupBy", data.groupBy);
  if (data.category) params.set("category", data.category);
  if (data.locationId) params.set("locationId", data.locationId);
  if (data.employeeId) params.set("employeeId", data.employeeId);
  const query = params.toString();
  return query ? `?${query}` : "";
}

function custodianCell(row: AssetRegisterReport["rows"][number]) {
  if (row.assignedEmployee) {
    return (
      <>
        <Link
          href={`/people/employees/${row.assignedEmployee.id}/assets`}
          className="font-medium hover:underline"
        >
          {employeeDisplayName(row.assignedEmployee)}
        </Link>
        <div className="mt-0.5 text-xs text-muted-foreground">
          {row.assignedEmployee.employeeNumber}
        </div>
      </>
    );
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
  return <span className="text-muted-foreground">Unassigned</span>;
}

export function AssetRegisterReportView({
  data,
}: {
  data: AssetRegisterReport;
}) {
  const query = buildQuery(data);
  const groups = groupAssetRegisterRows(data.rows, data.groupBy);
  const assignedCount = data.summary.byStatus.ASSIGNED ?? 0;
  const availableCount = data.summary.byStatus.AVAILABLE ?? 0;

  return (
    <ReportLayout
      title="Asset register"
      description="Org-wide asset register. Filter by category, location, or employee, and optionally group the list."
      actions={
        <ReportOverflowActions
          printHref={reportPrintHref("/reports/assets/register", {
            groupBy: data.groupBy !== "none" ? data.groupBy : undefined,
            category: data.category ?? undefined,
            locationId: data.locationId ?? undefined,
            employeeId: data.employeeId ?? undefined,
            })}
          exportHref={`/reports/assets/register/export${query}`}
        />
      }
      filters={
        <form
          method="get"
          action="/reports/assets/register"
          className="flex flex-wrap items-end gap-3"
        >
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Category</span>
            <select
              name="category"
              defaultValue={data.category ?? ""}
              className="h-9 min-w-[11rem] rounded-md border border-input bg-transparent px-3"
            >
              <option value="">All categories</option>
              {ASSET_CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {labelAssetEnum(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Location</span>
            <select
              name="locationId"
              defaultValue={data.locationId ?? ""}
              className="h-9 min-w-[12rem] rounded-md border border-input bg-transparent px-3"
            >
              <option value="">All locations</option>
              {data.filterOptions.locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Employee</span>
            <select
              name="employeeId"
              defaultValue={data.employeeId ?? ""}
              className="h-9 min-w-[14rem] rounded-md border border-input bg-transparent px-3"
            >
              <option value="">All employees</option>
              {data.filterOptions.employees.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.employeeNumber} —{" "}
                  {employeeDisplayName(employee)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Group by</span>
            <select
              name="groupBy"
              defaultValue={data.groupBy}
              className="h-9 min-w-[10rem] rounded-md border border-input bg-transparent px-3"
            >
              <option value="none">None</option>
              <option value="category">Category</option>
              <option value="location">Location</option>
              <option value="employee">Employee</option>
            </select>
          </label>
          <ReportGenerateButton />
        </form>
      }
    >
      <ReportSummaryGrid
        items={[
          { label: "Assets", value: data.summary.total },
          { label: "Assigned", value: assignedCount },
          { label: "Available", value: availableCount },
        ]}
      />

      {data.rows.length === 0 ? (
        <ReportEmptyState
          message="No assets match these filters."
          hint="Clear a filter or change grouping, then generate again."
        />
      ) : (
        <div className="space-y-8">
          {groups.map((group) => (
            <div key={group.key} className="space-y-3">
              {data.groupBy !== "none" ? (
                <h3 className="text-sm font-medium text-foreground">
                  {group.label}{" "}
                  <span className="text-muted-foreground">
                    ({group.rows.length})
                  </span>
                </h3>
              ) : null}
              <ReportTable
                headers={[
                  "Asset",
                  "Category",
                  "Type",
                  "Status",
                  "Custodian",
                  "Location",
                  "Warranty",
                ]}
              >
                {group.rows.map((row) => (
                  <ReportTableRow key={row.id}>
                    <ReportTableCell>
                      <Link
                        href={`/assets/${row.id}`}
                        className="font-medium hover:underline"
                      >
                        {row.assetNumber}
                      </Link>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {[row.manufacturer, row.modelName]
                          .filter(Boolean)
                          .join(" ") ||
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
                        {labelAssetEnum(row.status)}
                      </Badge>
                    </ReportTableCell>
                    <ReportTableCell>{custodianCell(row)}</ReportTableCell>
                    <ReportTableCell className="text-xs">
                      {row.location?.name ?? "—"}
                    </ReportTableCell>
                    <ReportTableCell>
                      {formatDisplayDate(row.warrantyEndsOn, {
                        fallback: "—",
                      })}
                    </ReportTableCell>
                  </ReportTableRow>
                ))}
              </ReportTable>
            </div>
          ))}
        </div>
      )}
    </ReportLayout>
  );
}
