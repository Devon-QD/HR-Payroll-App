"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { assetStatusBadgeVariant } from "@/src/config/ui-colors";
import { AssetTypeIcon } from "@/src/modules/assets/lib/asset-type-icon";
import { ListSearchFilters } from "@/src/components/list-search-filters";
import { useAssetWorkspaceMode } from "@/src/modules/assets/components/asset-workspace-mode-toggle";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import {
  DataTable,
  DensityToggle,
  Pagination,
  type DataTableColumn,
} from "@/src/components/app/collection";
import type { ListUrlState } from "@/src/lib/collection-url";
import { formatDisplayDate } from "@/src/lib/format";
import type {
  AssetRegisterData,
  AssetRegisterRow,
} from "@/src/modules/assets/data/get-assets";
import {
  isOpenLoanOverdue,
  warrantyAttention,
  warrantyRegisterLabel,
} from "@/src/modules/assets/lib/asset-attention-rules";
import {
  ASSET_CATEGORIES,
  ASSET_STATUSES,
  ASSET_TYPES,
  labelAssetEnum,
} from "@/src/modules/assets/lib/asset-enums";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import {
  assetHolderAssetsHref,
  isBoardHolder,
} from "@/src/modules/assets/lib/asset-holder";
import { BoardHolderChip } from "@/src/modules/assets/components/board-holder-chip";

function productLabel(row: {
  manufacturer: string | null;
  modelName: string | null;
  assetNumber: string;
}): string {
  return (
    [row.manufacturer, row.modelName].filter(Boolean).join(" ") ||
    row.assetNumber
  );
}

function warrantyPresentation(warrantyEndsOn: string | null): {
  label: string;
  detail: string | null;
  className: string;
} {
  const registered = warrantyRegisterLabel(warrantyEndsOn);
  if (registered.kind === "missing") {
    return {
      label: "Not recorded",
      detail: null,
      className: "text-muted-foreground",
    };
  }
  if (registered.kind === "expired") {
    return {
      label: "Expired",
      detail: formatDisplayDate(registered.endsOn),
      className: "text-destructive",
    };
  }
  const attention = warrantyAttention(warrantyEndsOn);
  const soon =
    attention?.kind === "expiring"
      ? attention.daysUntilEnd === 0
        ? "Ends today"
        : `${attention.daysUntilEnd}d left`
      : null;
  return {
    label: "Active",
    detail: [formatDisplayDate(registered.endsOn), soon].filter(Boolean).join(" · "),
    className: "text-success",
  };
}

function conditionClass(condition: string): string {
  if (condition === "NEW" || condition === "GOOD") return "text-success";
  if (condition === "FAIR") return "text-warning-ink";
  if (condition === "POOR") return "text-destructive";
  return "text-foreground";
}

function storedLocationName(row: AssetRegisterRow): string | null {
  return row.location?.name ?? null;
}

function LocationAssignee({
  name,
  code,
}: {
  name?: string | null;
  code?: string | null;
}) {
  if (!name) {
    return <span className="text-muted-foreground">Office assignment</span>;
  }

  return (
    <span>
      {name}
      {code ? (
        <span className="mt-0.5 block text-xs text-muted-foreground">{code}</span>
      ) : null}
    </span>
  );
}

function AssigneeCell({
  row,
  linkAssignees,
}: {
  row: AssetRegisterRow;
  linkAssignees: boolean;
}): ReactNode {
  const open = row.openAssignment;
  const employee = open?.employee ?? (open ? null : row.assignedEmployee);
  const location =
    open?.location ??
    (!employee && (Boolean(open) || row.status === "ASSIGNED")
      ? row.location
      : null);

  if (employee) {
    const body = (
      <>
        {employeeDisplayName(employee)}
        <span className="mt-0.5 block text-xs text-muted-foreground">
          #{employee.employeeNumber}
        </span>
      </>
    );
    const chip = <BoardHolderChip holder={employee} className="mt-1" />;
    if (!linkAssignees) {
      return (
        <span>
          {body}
          {chip}
        </span>
      );
    }
    return (
      <span>
        <Link
          href={assetHolderAssetsHref(employee)}
          className="underline-offset-2 hover:underline"
        >
          {body}
        </Link>
        {chip}
      </span>
    );
  }

  if (open && !employee) {
    return (
      <LocationAssignee name={location?.name} code={location?.code} />
    );
  }

  if (row.status === "ASSIGNED" && location) {
    return <LocationAssignee name={location.name} code={location.code} />;
  }

  return <span className="text-muted-foreground">Unassigned</span>;
}

function StatusBadges({
  row,
  showEssReceiptBadges,
}: {
  row: AssetRegisterRow;
  showEssReceiptBadges: boolean;
}) {
  const loanOverdue = isOpenLoanOverdue(row.openAssignment?.expectedReturnAt);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge variant={assetStatusBadgeVariant(row.status)}>
        {labelAssetEnum(row.status)}
      </Badge>
      {showEssReceiptBadges && !isBoardHolder(row.openAssignment?.employee) ? (
        row.openAssignment?.receiptAcknowledgedAt ? (
          <Badge variant="secondary">Receipt ok</Badge>
        ) : (
          <Badge variant="outline">Ack receipt</Badge>
        )
      ) : null}
      {loanOverdue ? <Badge variant="destructive">Loan overdue</Badge> : null}
    </div>
  );
}

function registerColumns({
  advanced,
  showLocation,
  linkAssignees,
  showEssReceiptBadges,
  narrow = false,
}: {
  advanced: boolean;
  showLocation: boolean;
  linkAssignees: boolean;
  showEssReceiptBadges: boolean;
  narrow?: boolean;
}): DataTableColumn<AssetRegisterRow>[] {
  const columns: DataTableColumn<AssetRegisterRow>[] = [
    {
      id: "asset",
      header: "Asset",
      cell: (row) => (
        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <AssetTypeIcon assetType={row.assetType} className="size-5" />
          </span>
          <div className="min-w-0">
            <span className="block font-semibold">{productLabel(row)}</span>
            <p className="mt-0.5 font-mono text-xs text-muted-foreground">
              {row.assetNumber}
              {` · ${labelAssetEnum(row.assetType)}`}
              {advanced && row.serialNumber ? ` · ${row.serialNumber}` : ""}
              {row.childCount > 0 ? ` · +${row.childCount} paired` : ""}
              {row.parentAsset ? ` · under ${row.parentAsset.assetNumber}` : ""}
            </p>
          </div>
        </div>
      ),
    },
  ];
  if (advanced) {
    columns.push({
      id: "category",
      header: "Category",
      cell: (row) => labelAssetEnum(row.category),
    });
  }
  columns.push({
    id: "custodian",
    header: "Custodian",
    interactive: linkAssignees,
    cell: (row) => <AssigneeCell row={row} linkAssignees={linkAssignees} />,
  });
  if (showLocation) {
    columns.push({
      id: "location",
      header: "Location",
      cell: (row) =>
        storedLocationName(row) ?? <span className="text-muted-foreground">—</span>,
    });
  }
  columns.push(
    {
      id: "condition",
      header: "Condition",
      cell: (row) => (
        <span className={conditionClass(row.condition)}>
          {labelAssetEnum(row.condition)}
        </span>
      ),
    },
    {
      id: "warranty",
      header: "Warranty",
      cell: (row) => {
        const warranty = warrantyPresentation(row.warrantyEndsOn);
        return (
          <>
            <span className={warranty.className}>{warranty.label}</span>
            {warranty.detail ? (
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {warranty.detail}
              </span>
            ) : null}
          </>
        );
      },
    },
    {
      id: "status",
      header: "Status",
      card: "badges",
      cell: (row) => (
        <StatusBadges row={row} showEssReceiptBadges={showEssReceiptBadges} />
      ),
    },
  );
  // With the side panel open, location and condition are in the panel.
  return narrow ? columns.filter((column) => column.id !== "location" && column.id !== "condition") : columns;
}

export function AssetRegisterDirectory({
  data,
  filters,
  basePath = "/assets",
  detailBasePath = "/assets",
  showFilters = true,
  linkAssignees = true,
  showEssReceiptBadges = false,
  previewQuery,
  selectedId = null,
}: {
  data: AssetRegisterData;
  filters: {
    query?: string;
    status?: string;
    assetType?: string;
    category?: string;
    warranty?: string;
    loan?: string;
    attention?: string;
    page?: string;
  };
  basePath?: string;
  /** Detail deep-link prefix (`/assets` or ESS `/me/assets`). */
  detailBasePath?: string;
  showFilters?: boolean;
  /** When false (ESS), assignee names are plain text — no HR employee links. */
  linkAssignees?: boolean;
  /** ESS list: show receipt-ack pending/done badges. */
  showEssReceiptBadges?: boolean;
  /**
   * Register: open the asset in the side panel instead of its page. The
   * list's own query string (filters, page) is kept: `/assets?<query>&asset=`.
   */
  previewQuery?: string;
  /** Asset shown in the side panel (highlighted). */
  selectedId?: string | null;
}) {
  const { mode } = useAssetWorkspaceMode();
  const advanced = mode === "advanced";
  const filterValues = {
    query: filters.query ?? "",
    status: filters.status ?? "",
    assetType: filters.assetType ?? "",
    category: filters.category ?? "",
    warranty: filters.warranty ?? "",
    loan: filters.loan ?? "",
    attention: filters.attention ?? "",
  };

  const chips = [
    filters.status
      ? {
          key: "status",
          value: filters.status,
          label: `Status: ${labelAssetEnum(filters.status)}`,
        }
      : null,
    filters.assetType
      ? {
          key: "assetType",
          value: filters.assetType,
          label: `Type: ${labelAssetEnum(filters.assetType)}`,
        }
      : null,
    filters.category
      ? {
          key: "category",
          value: filters.category,
          label: `Category: ${labelAssetEnum(filters.category)}`,
        }
      : null,
    filters.warranty
      ? {
          key: "warranty",
          value: filters.warranty,
          label:
            filters.warranty === "expired"
              ? "Warranty: expired"
              : `Warranty: within ${filters.warranty} days`,
        }
      : null,
    filters.loan === "overdue"
      ? {
          key: "loan",
          value: "overdue",
          label: "Loans: overdue",
        }
      : null,
    filters.attention === "required"
      ? {
          key: "attention",
          value: "required",
          label: "Attention required",
        }
      : null,
  ].filter(Boolean) as Array<{ key: string; value?: string; label: string }>;

  const listUrl: ListUrlState = {
    basePath,
    params: { ...filterValues, page: filters.page },
  };

  return (
    <div className="flex flex-col gap-6">
      {showFilters ? (
        <ListSearchFilters
          basePath={basePath}
          clearHref={basePath}
          searchPlaceholder="Asset #, serial, device name, brand, assignee…"
          searchValue={filters.query ?? ""}
          values={filterValues}
          chips={chips}
          fields={[
            {
              type: "checkbox",
              name: "status",
              label: "Status",
              multi: false,
              options: ASSET_STATUSES.map((value) => ({
                value,
                label: labelAssetEnum(value),
              })),
            },
            {
              type: "checkbox",
              name: "assetType",
              label: "Type",
              multi: false,
              options: ASSET_TYPES.map((value) => ({
                value,
                label: labelAssetEnum(value),
              })),
            },
            {
              type: "checkbox",
              name: "category",
              label: "Category",
              multi: false,
              options: ASSET_CATEGORIES.map((value) => ({
                value,
                label: labelAssetEnum(value),
              })),
            },
            {
              type: "checkbox",
              name: "warranty",
              label: "Warranty",
              multi: false,
              options: [
                { value: "30", label: "Ends within 30 days" },
                { value: "60", label: "Ends within 60 days" },
                { value: "90", label: "Ends within 90 days" },
                { value: "expired", label: "Already expired" },
              ],
            },
            {
              type: "checkbox",
              name: "loan",
              label: "Loans",
              multi: false,
              options: [{ value: "overdue", label: "Overdue returns" }],
            },
          ]}
        />
      ) : null}

      <section className="space-y-3">
        {data.rows.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">
              Asset register ({data.totalCount})
            </h2>
            <DensityToggle />
          </div>
        ) : null}

        <DataTable
          caption="Asset register"
          rows={data.rows}
          getRowId={(row) => row.id}
          rowHref={(row) =>
            previewQuery === undefined
              ? `${detailBasePath}/${row.id}`
              : `${basePath}?${previewQuery ? `${previewQuery}&` : ""}asset=${encodeURIComponent(row.id)}`
          }
          rowClassName={(row) => (row.id === selectedId ? "bg-primary/10" : undefined)}
          rowLabel={(row) => `Open ${productLabel(row)} (${row.assetNumber})`}
          url={listUrl}
          minWidthClassName={selectedId ? "md:min-w-[520px]" : "md:min-w-[720px]"}
          // Embedded in a record page (no filters): scroll inside the card
          // rather than spill past it; the sticky header is for the full register.
          stickyHeader={showFilters}
          empty={<HubEmptyState message="No assets match these filters." />}
          columns={registerColumns({
            advanced,
            showLocation: data.rows.some((row) => storedLocationName(row)),
            linkAssignees,
            showEssReceiptBadges,
            narrow: Boolean(selectedId),
          })}
        />

        {data.rows.length > 0 ? (
          <Pagination
            url={listUrl}
            page={data.page}
            totalPages={data.totalPages}
            total={data.totalCount}
            pageSize={data.pageSize}
            itemLabel="asset"
          />
        ) : null}
      </section>
    </div>
  );
}
