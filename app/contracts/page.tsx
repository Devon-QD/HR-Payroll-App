import Link from "next/link";
import type { Metadata } from "next";
import { FileSignature } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { PageShell } from "@/src/components/layout/page-shell";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { DataTable, Pagination } from "@/src/components/app/collection";
import {
  paginateRows,
  parsePageParam,
  parseSortOrder,
  sortRows,
  type ListUrlState,
} from "@/src/lib/collection-url";
import { PageHeader } from "@/src/components/layout/page-header";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { ContractsKanbanBoard } from "@/src/modules/hr/components/contracts-kanban-board";
import { ExpiredContractsCleanupList } from "@/src/modules/hr/components/expired-contracts-cleanup-list";
import { formatMoney, formatDisplayDate } from "@/src/lib/format";
import {
  getContractMonitoringDashboard,
  type ContractMonitoringRecord,
} from "@/src/modules/hr/data/get-employment-contracts";
import { requireContractViewAccess } from "@/src/modules/hr/data/require-people-access";
import { ContractsToSign } from "@/src/modules/signoff/components/sign-off-lists";
import { getContractsToSign } from "@/src/modules/signoff/data/get-sign-off";
import {
  CONTRACTS_HEADER_ACTIONS_SLOT_CLASS,
  CONTRACTS_SHELL_SIZE,
} from "@/src/modules/hr/lib/contracts-shell";
import { PersonAvatar } from "@/src/core/dashboard/person-avatar";
import { ContractsFilterRow } from "@/src/modules/hr/components/contracts-filter-row";
import { ContractsToDecide } from "@/src/modules/hr/components/contracts-to-decide";
import { canViewProfilePhoto, getProfilePhotoSrcMap } from "@/src/modules/hr/data/profile-photo";
import { contractMatches, contractsToDecide, endsIn, probationText } from "@/src/modules/hr/lib/contract-decisions";
import { ReportDownloadButton } from "@/src/modules/reports/components/report-download-button";
import { filterReportsForCapabilities } from "@/src/modules/reports/lib/report-definitions";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  getEmploymentConfiguration,
  viewerAccessFor,
} from "@/src/modules/employment-config/data/load-employment-config";
import { getRegisterRows, type RegisterRow } from "@/src/modules/employment-config/data/get-register-rows";
import {
  chooseRegisterView,
  defaultRegisterViewKey,
  getRegisterViews,
} from "@/src/modules/employment-config/data/get-register-views";
import {
  registerColumnOptions,
  resolveRegisterColumns,
  type ResolvedRegisterColumn,
} from "@/src/modules/employment-config/lib/register-columns";
import { canReadField } from "@/src/modules/employment-config/lib/catalog";
import { milestoneTone } from "@/src/modules/employment-config/lib/milestones";
import { RegisterViewSwitcher } from "@/src/modules/employment-config/components/register-view-switcher";

export const metadata: Metadata = {
  title: "Contracts",
};

export const dynamic = "force-dynamic";

type ExpiringFilter = "30" | "60" | "90" | "none";
type StatusFilter = "pending" | "signature" | "draft";
type CategoryFilter = "EMPLOYEE" | "BOARD";
type ViewFilter = "active" | "expired";
type LayoutFilter = "list" | "board";

const CONTRACTS_PAGE_SIZE = 50;

/**
 * Sort keys of the classic register (kept so existing links still sort the
 * same way). Other columns sort by their field key.
 */
const CLASSIC_SORT_KEYS: Record<string, string> = {
  employee_with_position: "employee",
  officer_with_office: "employee",
  contract_reference: "contract",
  end_date_with_probation: "endDate",
  net_gratuity: "gratuity",
};

function rowSortAccessor(key: string): (row: RegisterRow) => string | number | null {
  switch (key) {
    case "employee":
      return (row) => row.employeeName;
    case "contract":
      return (row) => row.contract?.contractNumber ?? row.internalReference;
    case "endDate":
      return (row) => row.contract?.endDate ?? (row.sortValues.end_date as string | null) ?? null;
    case "gratuity":
      return (row) =>
        row.contract?.estimatedNetGratuity ? Number(row.contract.estimatedNetGratuity) : null;
    case "record_reference":
      return (row) => row.contract?.contractNumber ?? row.internalReference;
    case "personnel_or_establishment":
      return (row) => row.values.personnel_file_ref ?? row.values.establishment_ref ?? null;
    default:
      return (row) => row.sortValues[key] ?? row.values[key] ?? null;
  }
}

type SearchParams = Promise<{
  sort?: string;
  order?: string;
  page?: string;
  expiring?: string;
  within?: string;
  status?: string;
  category?: string;
  view?: string;
  layout?: string;
  rv?: string;
  q?: string;
}>;

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatExpiryDays(daysUntilExpiry: number | null): string {
  if (daysUntilExpiry === null) {
    return "No end date";
  }

  if (daysUntilExpiry < 0) {
    const elapsed = Math.abs(daysUntilExpiry);
    return elapsed === 1
      ? "Expired 1 day ago"
      : `Expired ${elapsed} days ago`;
  }

  if (daysUntilExpiry === 0) {
    return "Ends today";
  }

  return daysUntilExpiry === 1
    ? "1 day remaining"
    : `${daysUntilExpiry} days remaining`;
}

function parseExpiringFilter(value: string | undefined): ExpiringFilter | null {
  if (value === "30" || value === "60" || value === "90" || value === "none") {
    return value;
  }

  return null;
}

function parseWithinDays(value: string | undefined): 90 | null {
  return value === "90" ? 90 : null;
}

function parseCategoryFilter(value: string | undefined): CategoryFilter | null {
  if (value === "EMPLOYEE" || value === "BOARD") {
    return value;
  }
  return null;
}

function parseViewFilter(
  view: string | undefined,
  expiring: string | undefined,
): ViewFilter {
  if (view === "expired" || expiring === "expired") {
    return "expired";
  }
  return "active";
}

function isExpiredMonitoringContract(contract: {
  expiryCategory: string;
  status: string;
}): boolean {
  return (
    contract.expiryCategory === "EXPIRED" ||
    contract.status === "EXPIRED" ||
    contract.status === "TERMINATED"
  );
}

function isActiveMonitoringContract(contract: {
  isCurrent: boolean;
  expiryCategory: string;
  status: string;
}): boolean {
  return contract.isCurrent && !isExpiredMonitoringContract(contract);
}

function contractsHref(params: {
  category?: CategoryFilter | null;
  view?: ViewFilter | null;
  expiring?: ExpiringFilter | null;
  within?: 90 | null;
  status?: StatusFilter | null;
  layout?: LayoutFilter | null;
  rv?: string | null;
  q?: string | null;
}): string {
  const query = new URLSearchParams();
  if (params.rv) {
    query.set("rv", params.rv);
  }
  if (params.q) {
    query.set("q", params.q);
  }
  if (params.category) {
    query.set("category", params.category);
  }
  if (params.view === "expired") {
    query.set("view", "expired");
  }
  if (params.expiring) {
    query.set("expiring", params.expiring);
  }
  if (params.within) {
    query.set("within", String(params.within));
  }
  if (params.status) {
    query.set("status", params.status);
  }
  if (params.layout === "board") {
    query.set("layout", "board");
  }
  const encoded = query.toString();
  return encoded ? `/contracts?${encoded}` : "/contracts";
}

function summarizeScopedContracts(contracts: ContractMonitoringRecord[]) {
  const currentRecords = contracts.filter((contract) => contract.isCurrent);
  const estimatedNetGratuityExposure = currentRecords.reduce(
    (total, contract) => total + Number(contract.estimatedNetGratuity ?? 0),
    0,
  );

  return {
    active: currentRecords.filter((contract) => contract.status === "ACTIVE")
      .length,
    pendingApproval: contracts.filter(
      (contract) => contract.status === "PENDING_APPROVAL",
    ).length,
    awaitingSignature: contracts.filter(
      (contract) =>
        contract.status === "APPROVED" ||
        contract.status === "AWAITING_SIGNATURE",
    ).length,
    draft: contracts.filter((contract) => contract.status === "DRAFT").length,
    expiringWithin30Days: currentRecords.filter(
      (contract) => contract.expiryCategory === "WITHIN_30_DAYS",
    ).length,
    expiringWithin60Days: currentRecords.filter(
      (contract) => contract.expiryCategory === "WITHIN_60_DAYS",
    ).length,
    expiringWithin90Days: currentRecords.filter(
      (contract) => contract.expiryCategory === "WITHIN_90_DAYS",
    ).length,
    estimatedNetGratuityExposure: estimatedNetGratuityExposure.toFixed(2),
    gratuityWithoutSalary: currentRecords.filter(
      (contract) => contract.gratuityEligible && contract.baseSalary === "",
    ).length,
  };
}

function matchesExpiringFilter(
  category:
    | "EXPIRED"
    | "WITHIN_30_DAYS"
    | "WITHIN_60_DAYS"
    | "WITHIN_90_DAYS"
    | "LATER"
    | "NO_END_DATE",
  filter: ExpiringFilter,
): boolean {
  switch (filter) {
    case "30":
      return category === "WITHIN_30_DAYS";
    case "60":
      return category === "WITHIN_60_DAYS";
    case "90":
      return category === "WITHIN_90_DAYS";
    case "none":
      return category === "NO_END_DATE";
  }
}

function matchesWithinDays(
  category:
    | "EXPIRED"
    | "WITHIN_30_DAYS"
    | "WITHIN_60_DAYS"
    | "WITHIN_90_DAYS"
    | "LATER"
    | "NO_END_DATE",
  withinDays: 90,
): boolean {
  if (withinDays !== 90) {
    return false;
  }

  return (
    category === "WITHIN_30_DAYS" ||
    category === "WITHIN_60_DAYS" ||
    category === "WITHIN_90_DAYS"
  );
}

/** The probation in a few words; red when it ended and nobody decided. */
function ProbationCell({ contract }: { contract: ContractMonitoringRecord }) {
  const { text, late } = probationText(contract);
  return <span className={late ? "font-medium text-destructive" : undefined}>{text}</span>;
}

function AttentionChip({
  href,
  label,
  count,
  active = false,
}: {
  href: string;
  label: string;
  count: number;
  active?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors",
        active
          ? "border-warning/40 bg-warning/15 font-medium text-warning-ink"
          : "border-warning/40 bg-background/60 text-warning-ink hover:bg-warning/10",
      )}
    >
      <span>{label}</span>
      <span className="tabular-nums opacity-80">{count}</span>
    </Link>
  );
}

function registerTableColumn(column: ResolvedRegisterColumn, sortKey: string, photos: ReadonlyMap<string, string>) {
  const header = column.header;
  const sortable = column.sortable ? { sortKey } : {};
  switch (column.field) {
    case "employee_with_position":
    case "officer_with_office":
      return {
        id: sortKey,
        header,
        ...sortable,
        cell: (row: RegisterRow) => (
          <span className="flex min-w-0 items-center gap-3">
            <PersonAvatar name={row.employeeName} photoUrl={row.contract ? photos.get(row.contract.employeeId) : undefined} size="small" />
            <span className="min-w-0">
              <span className="block font-medium">{row.employeeName}</span>
              <span className="block text-xs text-muted-foreground">{row.positionTitle}</span>
            </span>
          </span>
        ),
      };
    case "contract_reference":
      return {
        id: sortKey,
        header,
        ...sortable,
        cell: (row: RegisterRow) => (
          <>
            <p className="font-medium">
              {row.contract
                ? (row.contract.contractNumber ?? "No contract number")
                : row.internalReference}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {row.contract ? label(row.contract.contractType) : row.values.employment_model}
            </p>
          </>
        ),
      };
    case "record_reference":
      return {
        id: sortKey,
        header,
        ...sortable,
        cell: (row: RegisterRow) => (
          <span className="font-medium">
            {row.contract?.contractNumber ?? row.internalReference ?? "—"}
          </span>
        ),
      };
    case "end_date_with_probation":
      return {
        id: sortKey,
        header,
        ...sortable,
        cell: (row: RegisterRow) => (
          <>
            <p>{row.values.end_date ?? "No end date"}</p>
            {row.contract && endsIn(row.contract.daysUntilExpiry) ? (
              <p className="mt-1 text-xs text-muted-foreground">{endsIn(row.contract.daysUntilExpiry)}</p>
            ) : null}
          </>
        ),
      };
    case "nearing_end":
      return {
        id: "nearing",
        // Its first name, from before the column said only this.
        header: header === "Nearing end" ? "Probation" : header,
        cell: (row: RegisterRow) =>
          row.contract ? (
            <ProbationCell contract={row.contract} />
          ) : (
            <MilestoneBadge row={row} />
          ),
      };
    case "next_milestone":
      return {
        id: sortKey,
        header,
        ...sortable,
        card: "badges" as const,
        cell: (row: RegisterRow) => <MilestoneBadge row={row} />,
      };
    case "personnel_or_establishment":
      return {
        id: sortKey,
        header,
        ...sortable,
        cell: (row: RegisterRow) =>
          row.values.personnel_file_ref ?? row.values.establishment_ref ?? (
            <span className="text-muted-foreground">—</span>
          ),
      };
    case "net_gratuity":
      return {
        id: sortKey,
        header,
        ...sortable,
        defaultOrder: "desc" as const,
        cellClassName: "tabular-nums",
        cell: (row: RegisterRow) =>
          row.contract?.estimatedNetGratuity ? (
            formatMoney(row.contract.estimatedNetGratuity, {
              currency: row.contract.currency,
            })
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      };
    default:
      return {
        id: sortKey,
        header,
        ...sortable,
        cell: (row: RegisterRow) =>
          row.values[column.field] ?? <span className="text-muted-foreground">—</span>,
      };
  }
}

const MILESTONE_BADGE_VARIANT = {
  destructive: "destructive",
  warning: "warning",
  success: "success",
  neutral: "secondary",
} as const;

function MilestoneBadge({ row }: { row: RegisterRow }) {
  if (!row.milestone) {
    return <span className="text-xs text-muted-foreground">No upcoming milestone</span>;
  }
  return (
    <Badge variant={MILESTONE_BADGE_VARIANT[milestoneTone(row.milestone.state)]}>
      {row.milestone.label} · {row.milestone.detail}
    </Badge>
  );
}

type RegisterSummary =
  | { kind: "gratuity"; amount: string; unknown: number }
  | { kind: "milestones"; overdue: number; dueSoon: number; label: string }
  | { kind: "active"; active: number; outstanding: number }
  | { kind: "none" };

function buildRegisterSummary(input: {
  mode: string;
  remuneration: boolean;
  gratuityExposure: string;
  gratuityUnknown: number;
  rows: RegisterRow[];
  workflowOutstanding: number;
  terminology: "NEARING_END" | "NEXT_MILESTONE";
}): RegisterSummary {
  if (input.mode === "GRATUITY_EXPOSURE") {
    // Exposure is remuneration: without access, show nothing rather than zero.
    return input.remuneration
      ? { kind: "gratuity", amount: input.gratuityExposure, unknown: input.gratuityUnknown }
      : { kind: "none" };
  }
  if (input.mode === "MILESTONES") {
    return {
      kind: "milestones",
      overdue: input.rows.filter((row) => row.milestone?.state === "OVERDUE").length,
      dueSoon: input.rows.filter((row) => row.milestone?.state === "DUE_SOON").length,
      label: input.terminology === "NEARING_END" ? "Nearing end" : "Milestones",
    };
  }
  return {
    kind: "active",
    active: input.rows.length,
    outstanding:
      input.workflowOutstanding +
      input.rows.filter(
        (row) => row.milestone?.state === "OVERDUE" || row.milestone?.state === "DUE_SOON",
      ).length,
  };
}

function RegisterSummaryLine(summary: RegisterSummary) {
  switch (summary.kind) {
    case "gratuity":
      return (
        <p className="text-xs text-muted-foreground">
          Est. net gratuity ·{" "}
          <span className="font-medium tabular-nums text-foreground">
            {formatMoney(summary.amount, { currency: "TTD" })}
          </span>
          {summary.unknown > 0
            ? `, without ${summary.unknown} ${summary.unknown === 1 ? "contract" : "contracts"} whose salary is not known yet`
            : null}
        </p>
      );
    case "milestones":
      return (
        <p className="text-xs text-muted-foreground">
          {summary.label} · due soon{" "}
          <span className="font-medium tabular-nums text-foreground">{summary.dueSoon}</span>
          {" "}· overdue{" "}
          <span className="font-medium tabular-nums text-foreground">{summary.overdue}</span>
        </p>
      );
    case "active":
      return (
        <p className="text-xs text-muted-foreground">
          Active records{" "}
          <span className="font-medium tabular-nums text-foreground">{summary.active}</span>
          {" "}· actions outstanding{" "}
          <span className="font-medium tabular-nums text-foreground">{summary.outstanding}</span>
        </p>
      );
    case "none":
      return null;
  }
}

export default async function ContractsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  // Only the Ended tab and the board show contracts that are over.
  const showsEnded = parseViewFilter(params.view, params.expiring) === "expired" || params.layout === "board";
  const [capabilities, dashboard] = await Promise.all([
    requireContractViewAccess(),
    getContractMonitoringDashboard({ scope: showsEnded ? "all" : "live" }),
  ]);
  const canManageContracts = capabilities.canAny(
    "contracts.manage",
    "people.manage",
  );
  // Employment configuration: register views, field access, summary.
  const organizationId = await getSessionOrganizationId();
  const configuration = await getEmploymentConfiguration(organizationId ?? "");
  const fieldAccess = viewerAccessFor(capabilities, null);
  // Remuneration never reaches a viewer without contracts.remuneration.view
  // (not in a column, a sort order, the summary or the board's payload).
  const allContracts: ContractMonitoringRecord[] = fieldAccess.remuneration
    ? dashboard.contracts
    : dashboard.contracts.map((contract) => ({
        ...contract,
        baseSalary: "",
        estimatedGrossEarnings: null,
        estimatedGrossGratuity: null,
        estimatedTax: null,
        estimatedNetGratuity: null,
      }));
  const registerViews = await getRegisterViews(configuration, capabilities.userId);
  const register = configuration.document.register;
  const registerView = chooseRegisterView(registerViews, params.rv, register.defaultViewId);
  const viewParam =
    registerView.key === defaultRegisterViewKey(registerViews, register.defaultViewId)
      ? null
      : registerView.key;
  const registerColumns = resolveRegisterColumns(registerView, configuration.catalog, fieldAccess);
  // Contracts waiting for the employee's or the organisation's signature.
  const signing = canManageContracts ? await getContractsToSign(capabilities) : null;

  const categoryFilter = parseCategoryFilter(params.category);
  const typed = params.q?.trim() ?? "";
  const viewFilter = parseViewFilter(params.view, params.expiring);
  const isExpiredView = viewFilter === "expired";
  const expiringFilter = isExpiredView
    ? null
    : parseExpiringFilter(params.expiring);
  const withinDays =
    isExpiredView || expiringFilter ? null : parseWithinDays(params.within);
  const statusFilter: StatusFilter | null =
    !isExpiredView &&
    (params.status === "pending" ||
      params.status === "signature" ||
      params.status === "draft")
      ? params.status
      : null;
  const hasListFilter = Boolean(expiringFilter || withinDays || statusFilter);
  const layoutFilter: LayoutFilter =
    params.layout === "board" ? "board" : "list";
  const isBoardLayout = layoutFilter === "board";
  const hrefBase = {
    category: categoryFilter,
    view: viewFilter,
    layout: layoutFilter === "board" ? ("board" as const) : null,
    rv: viewParam,
    q: typed || null,
  } as const;

  const categoryContracts = allContracts.filter(
    (contract) =>
      (!categoryFilter || contract.workforceCategory === categoryFilter) &&
      contractMatches(contract, typed),
  );

  const activeContracts = categoryContracts.filter(isActiveMonitoringContract);
  const expiredContracts = categoryContracts.filter(isExpiredMonitoringContract);
  const workflowSummary = summarizeScopedContracts(categoryContracts);
  const summary = summarizeScopedContracts(
    isExpiredView ? expiredContracts : activeContracts,
  );

  // Everyone's, whatever the list below is narrowed to.
  const currentCount = allContracts.filter(isActiveMonitoringContract).length;
  const endedCount = dashboard.endedCount;
  const decisions = contractsToDecide(allContracts);
  const photos = await getProfilePhotoSrcMap(
    [...new Set(allContracts.map((contract) => contract.employeeId))].filter((id) => canViewProfilePhoto(capabilities, id)),
  );
  const canDownload = filterReportsForCapabilities(capabilities).some((report) => report.id === "contract-expiry");

  const monitoredContracts = isExpiredView
    ? expiredContracts
    : activeContracts;

  const statusQueueContracts = statusFilter
    ? categoryContracts.filter((contract) => {
        if (statusFilter === "pending") {
          return contract.status === "PENDING_APPROVAL";
        }
        if (statusFilter === "signature") {
          return (
            contract.status === "APPROVED" ||
            contract.status === "AWAITING_SIGNATURE"
          );
        }
        return contract.status === "DRAFT";
      })
    : null;

  const filteredContracts = statusQueueContracts
    ? statusQueueContracts
    : expiringFilter
      ? monitoredContracts.filter((contract) =>
          matchesExpiringFilter(contract.expiryCategory, expiringFilter),
        )
      : withinDays
        ? monitoredContracts.filter((contract) =>
            matchesWithinDays(contract.expiryCategory, withinDays),
          )
        : monitoredContracts;

  /** Board pipeline: workflow queues + active + ended (same dashboard rows). */
  const boardContracts =
    isBoardLayout && !isExpiredView && !hasListFilter
      ? categoryContracts.filter((contract) => {
          if (
            contract.status === "DRAFT" ||
            contract.status === "PENDING_APPROVAL" ||
            contract.status === "APPROVED" ||
            contract.status === "AWAITING_SIGNATURE"
          ) {
            return true;
          }
          if (isActiveMonitoringContract(contract)) {
            return true;
          }
          return isExpiredMonitoringContract(contract);
        })
      : filteredContracts;

  const registerRows =
    isBoardLayout || isExpiredView
      ? []
      : await getRegisterRows({
          configuration,
          contracts: filteredContracts,
          view: registerView,
          access: fieldAccess,
          includeConcurrent:
            registerView.includeConcurrent === true && !hasListFilter,
        });
  const sortKeyOf = (column: ResolvedRegisterColumn) =>
    CLASSIC_SORT_KEYS[column.field] ?? column.field;
  const sortableKeys = new Set(
    registerColumns.filter((column) => column.sortable).map(sortKeyOf),
  );
  const sortField =
    params.sort && sortableKeys.has(params.sort) ? params.sort : undefined;
  const sortOrder = parseSortOrder(params.order);
  // With no sort in the URL, the view's own initial sort applies (if its
  // column is still visible to this viewer).
  const viewSortKey = registerView.sort
    ? (CLASSIC_SORT_KEYS[registerView.sort.field] ?? registerView.sort.field)
    : undefined;
  const effectiveSort = sortField
    ? { field: sortField, order: sortOrder }
    : viewSortKey && sortableKeys.has(viewSortKey)
      ? { field: viewSortKey, order: registerView.sort!.order }
      : undefined;
  const contractsPage = paginateRows(
    effectiveSort
      ? sortRows(registerRows, rowSortAccessor(effectiveSort.field), effectiveSort.order)
      : registerRows,
    parsePageParam(params.page),
    CONTRACTS_PAGE_SIZE,
  );
  const listUrl: ListUrlState = {
    basePath: "/contracts",
    params: {
      category: categoryFilter ?? undefined,
      view: viewFilter === "expired" ? "expired" : undefined,
      expiring: expiringFilter ?? undefined,
      within: withinDays ? String(withinDays) : undefined,
      status: statusFilter ?? undefined,
      layout: layoutFilter === "board" ? "board" : undefined,
      rv: viewParam ?? undefined,
      q: typed || undefined,
      sort: sortField,
      order: sortField ? sortOrder : undefined,
      page: params.page,
    },
  };

  // Contracts not yet in force. What is ending is under Need a decision.
  const attentionChips = !isExpiredView
    ? (
        [
          workflowSummary.pendingApproval > 0
            ? {
                key: "pending",
                href: contractsHref({ ...hrefBase, status: "pending" }),
                label: "Pending approval",
                count: workflowSummary.pendingApproval,
                active: statusFilter === "pending",
              }
            : null,
          workflowSummary.awaitingSignature > 0
            ? {
                key: "signature",
                href: contractsHref({ ...hrefBase, status: "signature" }),
                label: "Awaiting signature",
                count: workflowSummary.awaitingSignature,
                active: statusFilter === "signature",
              }
            : null,
          workflowSummary.draft > 0
            ? {
                key: "draft",
                href: contractsHref({ ...hrefBase, status: "draft" }),
                label: "Draft",
                count: workflowSummary.draft,
                active: statusFilter === "draft",
              }
            : null,
        ] as const
      ).filter((chip): chip is NonNullable<typeof chip> => chip != null)
    : [];

  const categoryLabel =
    categoryFilter === "BOARD"
      ? "board members"
      : categoryFilter === "EMPLOYEE"
        ? "employees"
        : null;

  const filterMessage = isExpiredView
    ? null
    : statusFilter
      ? `Showing ${categoryLabel ?? "all"} contracts in the “${
          statusFilter === "pending"
            ? "Pending approval"
            : statusFilter === "signature"
              ? "Awaiting signature"
              : "Draft"
        }” queue.`
      : expiringFilter
        ? `Showing ${categoryLabel ?? "active"} contracts in the “${
            expiringFilter === "none"
              ? "No end date"
              : `Within ${expiringFilter} days`
          }” window.`
        : withinDays
          ? `Showing ${categoryLabel ?? "active"} contracts ending within 90 days.`
          : categoryLabel
            ? `Showing active contracts for ${categoryLabel}.`
            : null;

  const registerSummary = buildRegisterSummary({
    mode: register.summary,
    remuneration: fieldAccess.remuneration,
    gratuityExposure: summary.estimatedNetGratuityExposure,
    gratuityUnknown: summary.gratuityWithoutSalary,
    rows: registerRows,
    workflowOutstanding:
      workflowSummary.pendingApproval +
      workflowSummary.awaitingSignature +
      workflowSummary.draft,
    terminology: configuration.document.milestones.terminology,
  });

  const expiredCleanupRows = isExpiredView
    ? filteredContracts.map((contract) => ({
        id: contract.id,
        employeeId: contract.employeeId,
        employeeName: contract.employeeName,
        employeeNumber: contract.employeeNumber,
        contractNumber: contract.contractNumber,
        positionTitle: contract.positionTitle,
        endDateLabel: contract.endDate
          ? formatDisplayDate(contract.endDate)
          : "None",
        expiryLabel: formatExpiryDays(contract.daysUntilExpiry),
        expiryCategory: contract.expiryCategory,
        statusLabel: label(contract.status),
        isCurrent: contract.isCurrent,
      }))
    : [];

  return (
    <PageShell size={CONTRACTS_SHELL_SIZE}>
      <PageHeader
        title="Contracts"
        icon={FileSignature}
        description={`${currentCount} current, ${decisions.length === 0 ? "nothing to decide" : `${decisions.length} ${decisions.length === 1 ? "needs" : "need"} a decision`}`}
        actions={
          <div className={CONTRACTS_HEADER_ACTIONS_SLOT_CLASS}>
            {canDownload ? <ReportDownloadButton href="/reports/people/contract-expiry/export?window=all&format=xlsx" /> : null}
            <OverflowMenu
              label="Contracts actions"
              items={[
                {
                  key: "workflow",
                  label: "Contract approval",
                  href: "/settings/approvals/contract-employment",
                },
              ]}
            />
          </div>
        }
      />

      <ContractsToDecide decisions={decisions} photos={photos} canDecide={canManageContracts} />

      {signing && signing.contracts.length ? (
        <section aria-labelledby="contracts-to-sign" className="space-y-3" data-testid="contracts-to-sign">
          <h2 id="contracts-to-sign" className="text-[0.9375rem] font-semibold text-heading">
            Waiting for a signature · {signing.contracts.length}
          </h2>
          <ContractsToSign contracts={signing.contracts} signerName={signing.signerName} />
        </section>
      ) : null}

      <ContractsFilterRow
        q={typed}
        params={listUrl.params as Record<string, string | undefined>}
        choices={[
          { label: "Current", count: currentCount, active: !isExpiredView, href: contractsHref({ ...hrefBase, view: null }) },
          { label: "Ended", count: endedCount, active: isExpiredView, href: contractsHref({ ...hrefBase, view: "expired", layout: null }) },
        ]}
      >
        {!isExpiredView ? (
          <RegisterViewSwitcher
            layouts={[
              { label: "List", active: !isBoardLayout, href: contractsHref({ ...hrefBase, layout: null }) },
              { label: "Board", active: isBoardLayout, href: contractsHref({ ...hrefBase, layout: "board" }) },
            ]}
            views={
              isBoardLayout
                ? []
                : registerViews.map((view) => ({
                    key: view.key,
                    id: view.id,
                    name: view.name,
                    scope: view.scope,
                    active: view.key === registerView.key,
                    href: contractsHref({
                      ...hrefBase,
                      expiring: expiringFilter,
                      within: withinDays,
                      status: statusFilter,
                      rv: view.key === defaultRegisterViewKey(registerViews, register.defaultViewId) ? null : view.key,
                    }),
                  }))
            }
            columns={registerColumnOptions(configuration.catalog)
              .filter((option) => canReadField(option, fieldAccess))
              .map((option) => ({ key: option.key, label: option.label, group: option.group }))}
            currentColumns={registerColumns.map((column) => column.field)}
            allowPersonal={register.allowPersonalViews && !isBoardLayout}
          />
        ) : null}
      </ContractsFilterRow>

      {attentionChips.length > 0 ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>Not in force yet</span>
          {attentionChips.map((chip) => (
            <AttentionChip key={chip.key} href={chip.href} label={chip.label} count={chip.count} active={chip.active} />
          ))}
        </div>
      ) : null}

      {filterMessage || hasListFilter ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4 text-sm">
          <p className="text-muted-foreground">
            {filterMessage ?? "Filtered list."}
          </p>
          {hasListFilter ? (
            <Link
              href={contractsHref({
                rv: viewParam,
                q: typed || null,
                category: categoryFilter,
                view: viewFilter,
              })}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Clear filter
            </Link>
          ) : null}
        </div>
      ) : null}

      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileSignature className="size-4 text-muted-foreground" />
            <h2 className="text-[0.9375rem] font-semibold text-heading">
              {isExpiredView
                ? "Ended contracts"
                : isBoardLayout
                  ? "Contract pipeline"
                  : "Current contracts"}
            </h2>
            <span className="text-xs tabular-nums text-muted-foreground">
              {isBoardLayout && !isExpiredView
                ? boardContracts.length
                : isExpiredView
                  ? filteredContracts.length
                  : registerRows.length}
            </span>
          </div>
          {!isExpiredView ? <RegisterSummaryLine {...registerSummary} /> : null}
        </div>

        {isBoardLayout && !isExpiredView ? (
          <ContractsKanbanBoard
            contracts={boardContracts}
            canManage={canManageContracts}
          />
        ) : isExpiredView ? (
          <ExpiredContractsCleanupList
            contracts={expiredCleanupRows}
            canManage={canManageContracts}
            redirectTo={contractsHref({
              rv: viewParam,
              q: typed || null,
              category: categoryFilter,
              view: "expired",
              layout: layoutFilter === "board" ? "board" : null,
            })}
          />
        ) : (
          <div className="space-y-3">
            <DataTable
              caption="Contracts"
              rows={contractsPage.rows}
              getRowId={(row) => row.id}
              rowHref={(row) => row.href}
              rowLabel={(row) => `View ${row.employeeName}`}
              url={listUrl}
              sort={{ field: effectiveSort?.field, order: effectiveSort?.order ?? sortOrder }}
              minWidthClassName="md:min-w-[760px]"
              empty={
                <HubEmptyState
                  message={
                    hasListFilter || categoryFilter || typed
                      ? "No contracts match this."
                      : "No current contracts yet."
                  }
                />
              }
              columns={registerColumns.map((column) =>
                registerTableColumn(column, sortKeyOf(column), photos),
              )}
            />
            {contractsPage.totalPages > 1 ? (
              <Pagination
                url={listUrl}
                page={contractsPage.page}
                totalPages={contractsPage.totalPages}
                total={contractsPage.total}
                pageSize={CONTRACTS_PAGE_SIZE}
                itemLabel="contract"
              />
            ) : null}
          </div>
        )}
      </section>
    </PageShell>
  );
}
