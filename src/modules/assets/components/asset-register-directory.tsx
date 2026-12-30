"use client";

import { SELECTED_ROW_CLASS } from "@/src/components/record/panel-parts";
import Link from "next/link";
import type { ReactNode } from "react";

import { Building2, Download, PackageOpen, Printer, Shield, ShieldAlert, ShieldCheck, ShieldX } from "lucide-react";

import "@/components/ui/nx-icon-badge.css";
import { cn } from "@/lib/utils";
import { personInitials } from "@/src/lib/person-initials";
import { PhotoOrInitials } from "@/src/components/app/photo-or-initials";
import { profilePhotoSizedSrc } from "@/src/modules/hr/lib/profile-photo-shared";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { assetStatusBadgeVariant } from "@/src/config/ui-colors";
import { AssetTypeIcon } from "@/src/modules/assets/lib/asset-type-icon";
import { ListSearchFilters, type ListFilterField } from "@/src/components/list-search-filters";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import {
  DataTable,
  DensityToggle,
  Pagination,
  type DataTableColumn,
} from "@/src/components/app/collection";
import type { ListUrlState } from "@/src/lib/collection-url";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { dueState } from "@/src/modules/assets/lib/maintenance";
import type { RegisterLead } from "@/src/modules/assets/lib/asset-registers";
import { RegisterIcon } from "@/src/modules/assets/lib/register-icon";
import { warrantyShortLabel } from "@/src/modules/assets/lib/asset-sections";
import type {
  AssetRegisterData,
  AssetRegisterRow,
} from "@/src/modules/assets/data/get-assets";
import {
  isOpenLoanOverdue,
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
import { BulkChangeButton } from "@/src/modules/assets/components/change-many-dialog";
import { BulkDeleteAssetsButton } from "@/src/modules/assets/components/asset-delete-dialog";
import { BulkMoveRegisterButton } from "@/src/modules/assets/components/move-register-dialog";
import {
  RegisterColumnsMenu,
  useRegisterColumns,
  type OptionalRegisterColumn,
} from "@/src/modules/assets/components/asset-register-columns";
import { SUPPLY_LEVEL_LABELS, SUPPLY_LEVELS, type ItemPart, type SupplyLevel, type SupplyListItem } from "@/src/modules/assets/lib/all-items";
import { ItemThumb, LevelBar, StockStatusBadge } from "@/src/modules/inventory/components/inventory-ui";
import { leftLabel } from "@/src/modules/inventory/lib/levels";
import { NOT_SEEN_MONTHS } from "@/src/modules/assets/lib/asset-seen";

const BULK_FORM_ID = "asset-register-bulk";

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

const WARRANTY_TONE = {
  muted: "text-muted-foreground",
  ok: "text-success",
  soon: "text-warning-ink",
  expired: "text-destructive",
} as const;

function warrantyPresentation(warrantyEndsOn: string | null): {
  label: string;
  /** Full date, for the tooltip. */
  title: string | undefined;
  className: string;
  tone: keyof typeof WARRANTY_TONE;
} {
  const short = warrantyShortLabel(warrantyEndsOn, todayIsoDate());
  return {
    label: short.label,
    title: warrantyEndsOn ? `Warranty ends ${formatDisplayDate(warrantyEndsOn)}` : undefined,
    className: WARRANTY_TONE[short.tone],
    tone: short.tone,
  };
}

const WARRANTY_ICON = {
  muted: Shield,
  ok: ShieldCheck,
  soon: ShieldAlert,
  expired: ShieldX,
} as const satisfies Record<keyof typeof WARRANTY_TONE, unknown>;

/** Under a register's own column: when the asset was last seen in a stock count. */
function CountLine({ counted }: { counted: string | null | undefined }) {
  return (
    <span className="mt-0.5 flex items-start gap-1.5 text-xs text-muted-foreground">
      <span
        aria-hidden
        className={cn("mt-[0.4rem] size-1.5 shrink-0 rounded-full", counted ? "bg-success" : "bg-warning")}
      />
      {counted ? `Counted ${formatDisplayDate(counted)}` : "Not counted yet"}
    </span>
  );
}

/** Green while covered, amber ending soon, red expired, grey not recorded. */
function WarrantyLine({ row }: { row: AssetRegisterRow }) {
  const warranty = warrantyPresentation(row.warrantyEndsOn);
  const WarrantyIcon = WARRANTY_ICON[warranty.tone];
  return (
    <span className={cn("flex items-start gap-1", warranty.className)} title={warranty.title}>
      <WarrantyIcon aria-hidden className="mt-[0.2em] size-3.5 shrink-0" />
      <span className="min-w-0">{warranty.label}</span>
    </span>
  );
}

function NextServiceLine({ row }: { row: AssetRegisterRow }) {
  if (!row.nextServiceOn) return <span className="block text-muted-foreground">No schedule yet</span>;
  const due = dueState(row.nextServiceOn, todayIsoDate());
  return (
    <span
      className={cn("block", due.state === "overdue" ? "text-destructive" : due.state === "soon" ? "text-warning-ink" : "text-foreground")}
      title={`Due ${formatDisplayDate(row.nextServiceOn)}`}
    >
      {due.label}
    </span>
  );
}

function RegisterLine({ row }: { row: AssetRegisterRow }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <RegisterIcon code={row.register?.code} className="size-3.5 shrink-0 text-muted-foreground" />
      <span className={cn("min-w-0 truncate", row.register ? undefined : "text-muted-foreground")}>
        {row.register?.name ?? "Not in a register"}
      </span>
    </span>
  );
}

/** The last column: the register the asset is in, or what matters most in the open register. */
export type RegisterLastColumn = RegisterLead | "register";

const LAST_COLUMN_HEADER: Record<RegisterLastColumn, string> = {
  warranty: "Warranty",
  condition: "Condition",
  nextService: "Next service",
  register: "Register",
};

function LastColumnCell({ row, shows, showCount }: { row: AssetRegisterRow; shows: RegisterLastColumn; showCount: boolean }) {
  return (
    <span className="block min-w-0">
      {shows === "register" ? (
        <RegisterLine row={row} />
      ) : shows === "nextService" ? (
        <NextServiceLine row={row} />
      ) : shows === "condition" ? (
        <span className={cn("block", conditionClass(row.condition))}>{labelAssetEnum(row.condition)}</span>
      ) : (
        <WarrantyLine row={row} />
      )}
      {showCount ? <CountLine counted={row.lastVerifiedAt} /> : null}
    </span>
  );
}

function conditionClass(condition: string): string {
  if (condition === "NEW" || condition === "EXCELLENT" || condition === "GOOD") return "text-success";
  if (condition === "FAIR") return "text-warning-ink";
  if (condition === "POOR" || condition === "DAMAGED" || condition === "BEYOND_REPAIR") return "text-destructive";
  if (condition === "NOT_ASSESSED") return "text-muted-foreground";
  return "text-foreground";
}

function storedLocationName(row: AssetRegisterRow): string | null {
  return row.location?.name ?? null;
}

/**
 * The small round mark before the holder: the person's photo or initials in
 * the theme tint (as on the People list), a grey building for an office, a
 * grey box for stock. With the panel docked it shows only on wide screens,
 * so all four columns still fit beside the panel.
 */
function HolderMark({
  row,
  employee,
  office,
  narrow,
}: {
  row: AssetRegisterRow;
  narrow: boolean;
  employee: { firstName: string; lastName: string; preferredName: string | null } | null | undefined;
  office: boolean;
}) {
  if (employee) {
    return (
      <span
        className={cn(
          "size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-tint text-[0.6875rem] font-bold text-primary",
          narrow ? "hidden 2xl:grid" : "grid",
        )}
        aria-hidden
      >
        <PhotoOrInitials
          src={row.holderPhotoSrc ? profilePhotoSizedSrc(row.holderPhotoSrc, 64) : null}
          initials={personInitials(employee.preferredName ?? employee.firstName, employee.lastName)}
          size={32}
        />
      </span>
    );
  }
  const Icon = office ? Building2 : PackageOpen;
  return (
    <span
      className={cn(
        "size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground",
        narrow ? "hidden 2xl:grid" : "grid",
      )}
      aria-hidden
    >
      <Icon className="size-3.5" />
    </span>
  );
}

/**
 * Who holds the asset and where, in one cell: the holder on the first line
 * (a person, an office, or "In stock"), then the place and department. An
 * office holder is never repeated as its own location.
 */
function HeldByCell({
  row,
  linkAssignees,
  narrow,
}: {
  row: AssetRegisterRow;
  linkAssignees: boolean;
  /** Panel docked beside the list: a tighter width so all four columns fit. */
  narrow: boolean;
}): ReactNode {
  const open = row.openAssignment;
  const employee = open?.employee ?? (open ? null : row.assignedEmployee);
  const office =
    open?.location ??
    (!employee && (Boolean(open) || row.status === "ASSIGNED") ? row.location : null);
  const place = row.location?.name ?? null;

  let holder: ReactNode;
  let holderName: string | null;
  if (employee) {
    holderName = employeeDisplayName(employee);
    holder = linkAssignees ? (
      <Link href={assetHolderAssetsHref(employee)} className="font-medium underline-offset-2 hover:underline">
        {holderName}
      </Link>
    ) : (
      <span className="font-medium">{holderName}</span>
    );
  } else if (office) {
    holderName = office.name ?? null;
    holder = <span className="font-medium">{office.name ?? "Office assignment"}</span>;
  } else {
    holderName = null;
    holder =
      row.status === "AVAILABLE" ? (
        <span className="text-muted-foreground">In stock</span>
      ) : (
        <span className="text-muted-foreground">Unassigned</span>
      );
  }

  const second = [
    employee ? `#${employee.employeeNumber}` : null,
    place && place !== holderName ? place : null,
    row.departmentName,
  ].filter(Boolean);

  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <HolderMark row={row} employee={employee} office={Boolean(office)} narrow={narrow} />
      <span className={cn("block min-w-0", narrow ? "max-w-[8.5rem] 2xl:max-w-[11rem]" : "max-w-[13rem] xl:max-w-[15rem]")}>
        <span className="flex flex-wrap items-center gap-1.5">
          {holder}
          {employee ? <BoardHolderChip holder={employee} /> : null}
        </span>
        {second.length > 0 ? (
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">{second.join(" · ")}</span>
        ) : null}
      </span>
    </span>
  );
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
  optional,
  linkAssignees,
  showEssReceiptBadges,
  showCounts,
  narrow,
  lastColumn,
}: {
  lastColumn: RegisterLastColumn;
  /** Register pages: the last column also shows the last stock count. */
  showCounts: boolean;
  /** The preview is docked beside the list: cells get tighter widths. */
  narrow: boolean;
  /** Extra columns picked in the Columns menu (none while the preview is docked). */
  optional: ReadonlySet<OptionalRegisterColumn>;
  linkAssignees: boolean;
  showEssReceiptBadges: boolean;
}): DataTableColumn<AssetRegisterRow>[] {
  const columns: DataTableColumn<AssetRegisterRow>[] = [
    {
      id: "asset",
      header: "Asset",
      cell: (row) => (
        <div className="flex items-center gap-3">
          <span className="nx-icon-badge size-8" data-tone="default" aria-hidden>
            {row.assetType === "OTHER" && row.register?.code ? (
              <RegisterIcon code={row.register.code} className="size-4" />
            ) : (
              <AssetTypeIcon assetType={row.assetType} className="size-4" />
            )}
          </span>
          <div className={cn("min-w-0", narrow ? "max-w-[7rem] 2xl:max-w-[13rem]" : "max-w-[15rem] xl:max-w-[17rem]")}>
            <span className="block truncate font-medium" title={productLabel(row)}>{productLabel(row)}</span>
            <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
              {row.assetNumber}
              {` · ${row.assetType === "OTHER" && row.categoryName ? row.categoryName : labelAssetEnum(row.assetType)}`}
              {row.childCount > 0 ? ` · +${row.childCount} paired` : ""}
              {row.parentAsset ? ` · under ${row.parentAsset.assetNumber}` : ""}
            </p>
          </div>
        </div>
      ),
    },
    {
      id: "custodian",
      header: "Held by",
      card: "subtitle",
      interactive: linkAssignees,
      cell: (row) => <HeldByCell row={row} linkAssignees={linkAssignees} narrow={narrow} />,
    },
  ];
  if (optional.has("category")) {
    columns.push({
      id: "category",
      header: "Category",
      card: "hidden",
      // The configured category once classified; until then the built-in one, greyed.
      cell: (row) =>
        row.categoryName ?? (
          <span className="text-muted-foreground" title="Not classified yet">
            {labelAssetEnum(row.category)}
          </span>
        ),
    });
  }
  if (optional.has("location")) {
    columns.push({
      id: "location",
      header: "Location",
      card: "hidden",
      cell: (row) => storedLocationName(row) ?? <span className="text-muted-foreground">Not set</span>,
    });
  }
  if (optional.has("department")) {
    columns.push({
      id: "department",
      header: "Department",
      card: "hidden",
      cell: (row) => row.departmentName ?? <span className="text-muted-foreground">Not set</span>,
    });
  }
  if (optional.has("condition") && lastColumn !== "condition") {
    columns.push({
      id: "condition",
      header: "Condition",
      card: "hidden",
      cell: (row) => <span className={conditionClass(row.condition)}>{labelAssetEnum(row.condition)}</span>,
    });
  }
  if (optional.has("warranty") && lastColumn !== "warranty") {
    columns.push({
      id: "warranty-extra",
      header: "Warranty",
      card: "hidden",
      cell: (row) => <WarrantyLine row={row} />,
    });
  }
  if (optional.has("serial")) {
    columns.push({
      id: "serial",
      header: "Serial",
      card: "hidden",
      mono: true,
      cell: (row) => row.serialNumber ?? <span className="text-muted-foreground">—</span>,
    });
  }
  columns.push(
    {
      id: "status",
      header: "Status",
      card: "badges",
      cell: (row) => <StatusBadges row={row} showEssReceiptBadges={showEssReceiptBadges} />,
    },
    {
      id: "last",
      // Self-service lists have no count date to show.
      header: showCounts ? `${LAST_COLUMN_HEADER[lastColumn]} / count` : LAST_COLUMN_HEADER[lastColumn],
      card: "subtitle",
      cardOwnLine: true,
      cell: (row) => <LastColumnCell row={row} shows={lastColumn} showCount={showCounts} />,
    },
  );
  return columns;
}

/** A supply in the same list as equipment. */
export type SupplyRow = { id: string; supply: SupplyListItem };
type ListRow = AssetRegisterRow | SupplyRow;
const isSupply = (row: ListRow): row is SupplyRow => "supply" in row;

/** What a supply says in each of the list's columns; empty where the column is about equipment. */
function supplyCell(columnId: string, item: SupplyListItem, last: RegisterLastColumn, narrow: boolean): ReactNode {
  const place = item.places.length === 0 ? null : item.places.length === 1 ? item.places[0].name : `${item.places.length} places`;
  const none = <span className="text-muted-foreground">—</span>;
  switch (columnId) {
    case "asset":
      return (
        <div className="flex items-center gap-3">
          <ItemThumb itemId={item.id} photoFileId={item.photoFileId} name={item.name} size="sm" />
          <div className={cn("min-w-0", narrow ? "max-w-[7rem] 2xl:max-w-[13rem]" : "max-w-[15rem] xl:max-w-[17rem]")}>
            <span className="block truncate font-medium" title={item.name}>{item.name}</span>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              <span className="font-mono">{item.sku}</span>
              {` · ${item.categoryPath}`}
            </p>
          </div>
        </div>
      );
    case "custodian":
      return (
        <span className={cn("block min-w-0", narrow ? "max-w-[8.5rem] 2xl:max-w-[11rem]" : "max-w-[13rem] xl:max-w-[15rem]")}>
          <span className="font-medium tabular-nums">{leftLabel(item.available, item.unit)}</span>
          <LevelBar available={item.available} levels={item.levels} status={item.stock} className="mt-1 max-w-32" />
          {place || item.selfServe ? (
            <span className="mt-1 block truncate text-xs text-muted-foreground" title={item.places.map((at) => at.name).join(", ")}>
              {[place, item.selfServe ? "Staff take it" : null].filter(Boolean).join(" · ")}
            </span>
          ) : null}
        </span>
      );
    case "category":
      return item.categoryPath;
    case "location":
      return place ?? none;
    case "status":
      return <StockStatusBadge status={item.stock} />;
    case "last":
      return (
        <span className="block min-w-0">
          {last === "register" ? (
            <span className="flex min-w-0 items-center gap-1.5">
              <RegisterIcon code={item.register?.code} className="size-3.5 shrink-0 text-muted-foreground" />
              <span className={cn("min-w-0 truncate", item.register ? undefined : "text-muted-foreground")}>{item.register?.name ?? "Not in a register"}</span>
            </span>
          ) : null}
          <span className="block text-xs text-muted-foreground">
            {item.coming ?? (item.levels?.reorderAt != null ? `Reorder at ${item.levels.reorderAt.toLocaleString("en-TT")}` : "No reorder point")}
          </span>
        </span>
      );
    default:
      return none;
  }
}

/** The equipment columns, also able to show a supply. */
function listColumns(columns: DataTableColumn<AssetRegisterRow>[], part: ItemPart, last: RegisterLastColumn, narrow: boolean): DataTableColumn<ListRow>[] {
  const header: Record<string, string> =
    part === "supplies" ? { asset: "Item", custodian: "How many", last: last === "register" ? "Register" : "Reorder" } : part === "all" ? { asset: "Item", custodian: "Who has it, or how many" } : {};
  return columns.map((column) => ({
    ...column,
    sortKey: undefined,
    header: header[column.id] ?? column.header,
    cell: (row: ListRow) => (isSupply(row) ? supplyCell(column.id, row.supply, last, narrow) : column.cell(row)),
  }));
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
  filterOptions,
  bulk = null,
  empty,
  lastColumn = "warranty",
  showTypeFilter = true,
  grouped = null,
  mixed = null,
  showBy = null,
}: {
  data: AssetRegisterData;
  /** All items: which of equipment and supplies the list holds, the page's rows in order, and their total. */
  mixed?: { part: ItemPart; rows: ListRow[]; total: number; page: number; totalPages: number } | null;
  /** List, or grouped by place, person or department. */
  showBy?: ReactNode;
  filters: {
    query?: string;
    status?: string;
    assetType?: string;
    category?: string;
    warranty?: string;
    loan?: string;
    attention?: string;
    categoryId?: string;
    location?: string;
    department?: string;
    /** The register open now. */
    register?: string;
    /** "old": not seen for six months. */
    seen?: string;
    /** Shown by place, person or department. */
    show?: string;
    page?: string;
    /** "equipment" or "supplies" only. */
    part?: string;
    /** Supplies: how much is left, and which kind. */
    stock?: string;
    stockCategory?: string;
  };
  /** What the last column shows (each register has its own). */
  lastColumn?: RegisterLastColumn;
  /** The same assets grouped, in place of the list. */
  grouped?: ReactNode;
  /** The types are all ICT equipment, so other registers leave the filter out. */
  showTypeFilter?: boolean;
  /** Register only: the configured trees to filter by (null categories = none set up yet). */
  filterOptions?: {
    categories: Array<{ value: string; label: string }> | null;
    locations: Array<{ value: string; label: string }>;
    departments: Array<{ value: string; label: string }>;
    registers?: Array<{ value: string; label: string }>;
    supplyCategories?: Array<{ value: string; label: string }>;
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
  /** Register only: tick rows to print their labels or export them. */
  bulk?: { canExport: boolean; canMove: boolean; canDelete: boolean } | null;
  /** Shown instead of "No assets match these filters." (for example the first-asset prompt). */
  empty?: ReactNode;
}) {
  const [picked] = useRegisterColumns();
  // The register offers the Columns menu.
  // With the preview docked beside the list, only the core columns stay.
  const optional = new Set<OptionalRegisterColumn>(
    selectedId ? [] : showFilters ? picked : [],
  );
  const filterValues = {
    query: filters.query ?? "",
    status: filters.status ?? "",
    assetType: filters.assetType ?? "",
    category: filters.category ?? "",
    warranty: filters.warranty ?? "",
    loan: filters.loan ?? "",
    attention: filters.attention ?? "",
    categoryId: filters.categoryId ?? "",
    location: filters.location ?? "",
    department: filters.department ?? "",
    register: filters.register ?? "",
    seen: filters.seen ?? "",
    show: filters.show ?? "",
    ...(mixed ? { part: filters.part ?? "", stock: filters.stock ?? "", stockCategory: filters.stockCategory ?? "" } : {}),
  };
  const part = mixed?.part ?? "equipment";
  const rows: ListRow[] = mixed?.rows ?? data.rows;
  const total = mixed?.total ?? data.totalCount;
  const kept = new URLSearchParams();
  if (filters.register) kept.set("register", filters.register);
  if (filters.part) kept.set("part", filters.part);
  const clearHref = kept.size ? `${basePath}?${kept}` : basePath;
  const optionLabel = (list: Array<{ value: string; label: string }> | null | undefined, value: string) =>
    list?.find((option) => option.value === value)?.label ?? value;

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
    filters.categoryId
      ? { key: "categoryId", value: filters.categoryId, label: `Category: ${optionLabel(filterOptions?.categories, filters.categoryId)}` }
      : null,
    filters.location
      ? { key: "location", value: filters.location, label: `Location: ${optionLabel(filterOptions?.locations, filters.location)}` }
      : null,
    filters.department
      ? { key: "department", value: filters.department, label: `Department: ${optionLabel(filterOptions?.departments, filters.department)}` }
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
    filters.stock
      ? { key: "stock", value: filters.stock, label: `Supplies: ${SUPPLY_LEVEL_LABELS[filters.stock as SupplyLevel].toLowerCase()}` }
      : null,
    filters.stockCategory
      ? { key: "stockCategory", value: filters.stockCategory, label: `Kind: ${optionLabel(filterOptions?.supplyCategories, filters.stockCategory)}` }
      : null,
    filters.seen === "old" ? { key: "seen", value: "old", label: `Not seen for ${NOT_SEEN_MONTHS} months` } : null,
  ].filter(Boolean) as Array<{ key: string; value?: string; label: string }>;

  const listUrl: ListUrlState = {
    basePath,
    params: { ...filterValues, page: filters.page },
  };

  const equipmentFields: ListFilterField[] = [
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
            ...(showTypeFilter
              ? [
                  {
                    type: "checkbox" as const,
                    name: "assetType",
                    label: "Type",
                    multi: false,
                    options: ASSET_TYPES.map((value) => ({ value, label: labelAssetEnum(value) })),
                  },
                ]
              : []),
            filterOptions?.categories
              ? { type: "checkbox" as const, name: "categoryId", label: "Category", multi: false, options: filterOptions.categories }
              : {
                  type: "checkbox" as const,
                  name: "category",
                  label: "Category",
                  multi: false,
                  options: ASSET_CATEGORIES.map((value) => ({
                    value,
                    label: labelAssetEnum(value),
                  })),
                },
            ...(filterOptions
              ? [
                  { type: "checkbox" as const, name: "location", label: "Location", multi: false, options: filterOptions.locations },
                  { type: "checkbox" as const, name: "department", label: "Department", multi: false, options: filterOptions.departments },
                ]
              : []),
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
  ];

  return (
    <div className="flex flex-col gap-4">
      {showFilters ? (
        <ListSearchFilters
          basePath={basePath}
          clearHref={clearHref}
          searchPlaceholder={mixed ? "Search a name, person or place, or scan a tag" : "Asset #, serial, device name, brand, assignee…"}
          searchValue={filters.query ?? ""}
          values={filterValues}
          chips={chips}
          openControls
          trailing={
            <>
              {showBy}
              <RegisterColumnsMenu />
              <DensityToggle />
            </>
          }
          fields={[
            ...(filterOptions?.registers?.length ? [{ type: "checkbox" as const, name: "register", label: "Register", multi: false, options: filterOptions.registers }] : []),
            ...(part !== "equipment"
              ? [
                  {
                    type: "checkbox" as const,
                    name: "stock",
                    label: "Supplies left",
                    multi: false,
                    options: SUPPLY_LEVELS.map((value) => ({ value: value as string, label: SUPPLY_LEVEL_LABELS[value] })),
                  },
                ]
              : []),
            ...(part === "supplies"
              ? [
                  ...(filterOptions?.supplyCategories?.length ? [{ type: "checkbox" as const, name: "stockCategory", label: "Kind", multi: false, options: filterOptions.supplyCategories }] : []),
                  ...(filterOptions ? [{ type: "checkbox" as const, name: "location", label: "Location", multi: false, options: filterOptions.locations }] : []),
                ]
              : equipmentFields),
          ]}
        />
      ) : null}

      {grouped && total > 0 ? grouped : (
      <section className="space-y-3">
        {rows.length > 0 ? (
          showFilters ? (
            // The toolbar above holds Columns and density; the count stays for screen readers.
            <h2 className="sr-only">{mixed ? "Items" : "Asset register"} ({total})</h2>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">{mixed ? "Items" : "Asset register"} ({total})</h2>
              <DensityToggle />
            </div>
          )
        ) : null}

        <DataTable
          caption={mixed ? "Items" : "Asset register"}
          rows={rows}
          getRowId={(row) => row.id}
          rowHref={(row) =>
            previewQuery === undefined
              ? `${detailBasePath}/${row.id}`
              : `${basePath}?${previewQuery ? `${previewQuery}&` : ""}${isSupply(row) ? "item" : "asset"}=${encodeURIComponent(row.id)}`
          }
          rowClassName={(row) =>
            row.id === selectedId ? SELECTED_ROW_CLASS : undefined
          }
          rowLabel={(row) => (isSupply(row) ? `Open ${row.supply.name} (${row.supply.sku})` : `Open ${productLabel(row)} (${row.assetNumber})`)}
          url={listUrl}
          minWidthClassName={selectedId ? "md:min-w-0" : optional.size > 0 ? "md:min-w-[860px]" : "md:min-w-[620px]"}
          // Embedded in a record page (no filters): scroll inside the card
          // rather than spill past it; the sticky header is for the full register.
          // Docked preview: the list scrolls sideways inside its own column instead.
          stickyHeader={showFilters && !selectedId}
          empty={empty ?? <HubEmptyState message="No assets match these filters." />}
          columns={listColumns(registerColumns({ optional, linkAssignees, showEssReceiptBadges, showCounts: showFilters && part !== "supplies", narrow: Boolean(selectedId), lastColumn }), part, lastColumn, Boolean(selectedId))}
          // While one asset is open beside the list, the tick boxes give way so all four columns fit.
          selection={
            bulk && !selectedId && part !== "supplies"
              ? {
                  exceptIds: rows.filter(isSupply).map((row) => row.id),
                  name: "id",
                  formId: BULK_FORM_ID,
                  actions: (
                    <>
                      <Button type="submit" form={BULK_FORM_ID} size="sm" variant="outline" formAction="/assets/labels/print" formTarget="_blank">
                        <Printer aria-hidden />
                        Print labels
                      </Button>
                      {bulk.canExport ? (
                        <Button type="submit" form={BULK_FORM_ID} size="sm" variant="outline" formAction="/assets/export">
                          <Download aria-hidden />
                          Export selected
                        </Button>
                      ) : null}
                      {bulk.canMove ? <BulkChangeButton /> : null}
                      {bulk.canMove ? <BulkMoveRegisterButton /> : null}
                      {bulk.canDelete ? <BulkDeleteAssetsButton /> : null}
                    </>
                  ),
                }
              : undefined
          }
        />

        {/* The picked rows' checkboxes belong to this form (GET: ?id=…&id=…). */}
        {bulk ? <form id={BULK_FORM_ID} method="get" action="/assets/labels/print" hidden /> : null}

        {rows.length > 0 ? (
          <Pagination
            url={listUrl}
            page={mixed?.page ?? data.page}
            totalPages={mixed?.totalPages ?? data.totalPages}
            total={total}
            pageSize={data.pageSize}
            itemLabel={mixed ? "item" : "asset"}
          />
        ) : null}
      </section>
      )}
    </div>
  );
}
