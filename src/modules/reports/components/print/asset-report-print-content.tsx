import { formatDisplayDate } from "@/src/lib/format";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import {
  groupAssetRegisterRows,
  type AssetOutstandingReturnsReport,
  type AssetRegisterReport,
  type AssetUnassignedReport,
  type AssetWarrantyReport,
} from "@/src/modules/reports/data/get-asset-reports";
import {
  ReportPrintEmptyState,
  ReportPrintMuted,
  ReportPrintSummaryGrid,
  ReportPrintTable,
  ReportPrintTableCell,
  ReportPrintTableRow,
} from "@/src/modules/reports/components/report-print-table";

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

function custodianText(row: {
  assignedEmployee: {
    preferredName: string | null;
    firstName: string;
    lastName: string;
    employeeNumber: string;
    workforceCategory?: string | null;
  } | null;
  location: { name: string; code: string } | null;
}): string {
  if (row.assignedEmployee) {
    const board = row.assignedEmployee.workforceCategory === "BOARD";
    return `${employeeDisplayName(row.assignedEmployee)} (${row.assignedEmployee.employeeNumber})${
      board ? " · Board" : ""
    }`;
  }
  if (row.location) {
    return `${row.location.name} (${row.location.code})`;
  }
  return "Unassigned";
}

export function AssetRegisterPrintContent({
  data,
}: {
  data: AssetRegisterReport;
}) {
  const groups = groupAssetRegisterRows(data.rows, data.groupBy);

  return (
    <>
      <ReportPrintSummaryGrid
        items={[
          { label: "Assets", value: data.summary.total },
          {
            label: "Assigned",
            value: data.summary.byStatus.ASSIGNED ?? 0,
          },
          {
            label: "Available",
            value: data.summary.byStatus.AVAILABLE ?? 0,
          },
        ]}
      />

      {data.rows.length === 0 ? (
        <ReportPrintEmptyState message="No assets match these filters." />
      ) : (
        groups.map((group) => (
          <div key={group.key} className="space-y-2">
            {data.groupBy !== "none" ? (
              <p className="text-sm font-medium">
                {group.label} ({group.rows.length})
              </p>
            ) : null}
            <ReportPrintTable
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
                <ReportPrintTableRow key={row.id}>
                  <ReportPrintTableCell>
                    <div>{row.assetNumber}</div>
                    <ReportPrintMuted>
                      {[row.manufacturer, row.modelName]
                        .filter(Boolean)
                        .join(" ") ||
                        row.serialNumber ||
                        "—"}
                    </ReportPrintMuted>
                  </ReportPrintTableCell>
                  <ReportPrintTableCell>
                    {labelAssetEnum(row.category)}
                  </ReportPrintTableCell>
                  <ReportPrintTableCell>
                    {labelAssetEnum(row.assetType)}
                  </ReportPrintTableCell>
                  <ReportPrintTableCell>
                    {labelAssetEnum(row.status)}
                  </ReportPrintTableCell>
                  <ReportPrintTableCell>{custodianText(row)}</ReportPrintTableCell>
                  <ReportPrintTableCell>
                    {row.location?.name ?? "—"}
                  </ReportPrintTableCell>
                  <ReportPrintTableCell>
                    {formatDisplayDate(row.warrantyEndsOn, { fallback: "—" })}
                  </ReportPrintTableCell>
                </ReportPrintTableRow>
              ))}
            </ReportPrintTable>
          </div>
        ))
      )}
    </>
  );
}

export function AssetUnassignedPrintContent({
  data,
}: {
  data: AssetUnassignedReport;
}) {
  return (
    <>
      <ReportPrintSummaryGrid
        items={[{ label: "Unassigned", value: data.summary.total }]}
      />

      {data.rows.length === 0 ? (
        <ReportPrintEmptyState message="No available assets in the pool." />
      ) : (
        <ReportPrintTable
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
            <ReportPrintTableRow key={row.id}>
              <ReportPrintTableCell>
                <div>{row.assetNumber}</div>
                <ReportPrintMuted>
                  {[row.manufacturer, row.modelName].filter(Boolean).join(" ") ||
                    row.serialNumber ||
                    "—"}
                </ReportPrintMuted>
              </ReportPrintTableCell>
              <ReportPrintTableCell>
                {labelAssetEnum(row.category)}
              </ReportPrintTableCell>
              <ReportPrintTableCell>
                {labelAssetEnum(row.assetType)}
              </ReportPrintTableCell>
              <ReportPrintTableCell>
                {labelAssetEnum(row.condition)}
              </ReportPrintTableCell>
              <ReportPrintTableCell>
                {row.location?.name ?? "—"}
              </ReportPrintTableCell>
              <ReportPrintTableCell>
                {formatDisplayDate(row.warrantyEndsOn, { fallback: "—" })}
              </ReportPrintTableCell>
            </ReportPrintTableRow>
          ))}
        </ReportPrintTable>
      )}
    </>
  );
}

export function AssetWarrantyPrintContent({
  data,
}: {
  data: AssetWarrantyReport;
}) {
  return (
    <>
      <ReportPrintSummaryGrid
        items={[
          { label: "With warranty", value: data.summary.totalWithWarranty },
          { label: "Within 30 days", value: data.summary.within30Days },
          { label: "Expired", value: data.summary.expired },
        ]}
      />

      {data.rows.length === 0 ? (
        <ReportPrintEmptyState message="No assets with warranties in this window." />
      ) : (
        <ReportPrintTable
          headers={[
            "Asset",
            "Category",
            "Custodian",
            "Warranty ends",
            "Expiry",
          ]}
        >
          {data.rows.map((row) => (
            <ReportPrintTableRow key={row.id}>
              <ReportPrintTableCell>
                <div>{row.assetNumber}</div>
                <ReportPrintMuted>
                  {labelAssetEnum(row.assetType)}
                  {row.serialNumber ? ` · ${row.serialNumber}` : ""}
                </ReportPrintMuted>
              </ReportPrintTableCell>
              <ReportPrintTableCell>
                {labelAssetEnum(row.category)}
              </ReportPrintTableCell>
              <ReportPrintTableCell>{custodianText(row)}</ReportPrintTableCell>
              <ReportPrintTableCell>
                {formatDisplayDate(row.warrantyEndsOn, { fallback: "—" })}
              </ReportPrintTableCell>
              <ReportPrintTableCell>
                {expiryLabel(row.expiryCategory)}
              </ReportPrintTableCell>
            </ReportPrintTableRow>
          ))}
        </ReportPrintTable>
      )}
    </>
  );
}

export function AssetOutstandingReturnsPrintContent({
  data,
}: {
  data: AssetOutstandingReturnsReport;
}) {
  return (
    <>
      <ReportPrintSummaryGrid
        items={[
          { label: "Outstanding", value: data.summary.total },
          { label: "Overdue", value: data.summary.overdue },
          { label: "Due within 14 days", value: data.summary.dueSoon },
        ]}
      />

      {data.rows.length === 0 ? (
        <ReportPrintEmptyState message="No outstanding returns." />
      ) : (
        <ReportPrintTable
          headers={[
            "Asset",
            "Assignment",
            "Custodian",
            "Assigned",
            "Expected return",
            "Status",
          ]}
        >
          {data.rows.map((row) => (
            <ReportPrintTableRow key={row.assignmentId}>
              <ReportPrintTableCell>
                <div>{row.assetNumber}</div>
                <ReportPrintMuted>
                  {labelAssetEnum(row.category)} ·{" "}
                  {labelAssetEnum(row.assetType)}
                </ReportPrintMuted>
              </ReportPrintTableCell>
              <ReportPrintTableCell>
                {labelAssetEnum(row.assignmentType)}
              </ReportPrintTableCell>
              <ReportPrintTableCell>
                {row.employee
                  ? `${employeeDisplayName(row.employee)} (${row.employee.employeeNumber})${
                      row.employee.workforceCategory === "BOARD" ? " · Board" : ""
                    }`
                  : row.location
                    ? `${row.location.name} (${row.location.code})`
                    : "—"}
              </ReportPrintTableCell>
              <ReportPrintTableCell>
                {formatDisplayDate(row.assignedAt, { fallback: "—" })}
              </ReportPrintTableCell>
              <ReportPrintTableCell>
                {row.expectedReturnAt
                  ? formatDisplayDate(row.expectedReturnAt, { fallback: "—" })
                  : "—"}
              </ReportPrintTableCell>
              <ReportPrintTableCell>
                {row.boardFlag ? `${row.boardFlag}. ` : ""}
                {row.isOverdue
                  ? `Overdue${row.daysOverdue != null ? ` (${row.daysOverdue}d)` : ""}`
                  : row.expectedReturnAt
                    ? "Due"
                    : row.assignmentType === "LOAN"
                      ? "Open loan"
                      : "Open"}
              </ReportPrintTableCell>
            </ReportPrintTableRow>
          ))}
        </ReportPrintTable>
      )}
    </>
  );
}

export function assetRegisterMetaLines(data: AssetRegisterReport): string[] {
  const parts: string[] = [];
  if (data.category) parts.push(`Category: ${labelAssetEnum(data.category)}`);
  if (data.holderType !== "all") {
    parts.push(`Holder type: ${data.holderType === "board" ? "Board" : "Staff"}`);
  }
  if (data.locationId) {
    const location = data.filterOptions.locations.find(
      (item) => item.id === data.locationId,
    );
    parts.push(`Location: ${location?.name ?? data.locationId}`);
  }
  if (data.employeeId) {
    const employee = data.filterOptions.employees.find(
      (item) => item.id === data.employeeId,
    );
    parts.push(
      `Employee: ${
        employee
          ? `${employeeDisplayName(employee)} (${employee.employeeNumber})`
          : data.employeeId
      }`,
    );
  }
  if (data.groupBy !== "none") {
    parts.push(`Grouped by ${data.groupBy}`);
  }
  return parts.length > 0 ? parts : ["All assets"];
}

export function assetWarrantyMetaLines(data: AssetWarrantyReport): string[] {
  const windowLabel =
    data.window === "all"
      ? "All with warranty"
      : data.window === "expired"
        ? "Expired"
        : `${data.window}-day window`;
  const lines = [`Warranty window: ${windowLabel}`];
  if (data.holderType !== "all") {
    lines.push(`Holder type: ${data.holderType === "board" ? "Board" : "Staff"}`);
  }
  return lines;
}
