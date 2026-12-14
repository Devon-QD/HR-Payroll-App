import Link from "next/link";
import type { Metadata } from "next";
import { FileSignature } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  HubAttentionStrip,
  HubEmptyState,
} from "@/src/components/layout/hub-ui";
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
import {
  BOARD_MEMBER_UI,
  WorkforceCategory,
} from "@/src/modules/hr/lib/workforce-category";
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

function formatProbationDays(daysUntilProbationEnd: number | null): string {
  if (daysUntilProbationEnd === null) {
    return "No probation";
  }

  if (daysUntilProbationEnd < 0) {
    const elapsed = Math.abs(daysUntilProbationEnd);
    return elapsed === 1
      ? "Ended 1 day ago"
      : `Ended ${elapsed} days ago`;
  }

  if (daysUntilProbationEnd === 0) {
    return "Ends today";
  }

  return daysUntilProbationEnd === 1
    ? "1 day remaining"
    : `${daysUntilProbationEnd} days remaining`;
}

/**
 * Nearing-end bubble colors:
 * - yellow — still within the probation period
 * - red — contract expired
 * - green — after probation (or no probation)
 */
function nearingEndBubbleVariant(contract: {
  expiryCategory: string;
  status: string;
  daysUntilExpiry: number | null;
  daysUntilProbationEnd: number | null;
  probationCategory: string;
}): "warning" | "destructive" | "success" {
  const contractExpired =
    contract.expiryCategory === "EXPIRED" ||
    contract.status === "EXPIRED" ||
    contract.status === "TERMINATED" ||
    (contract.daysUntilExpiry != null && contract.daysUntilExpiry < 0);

  if (contractExpired) {
    return "destructive";
  }

  const inProbation =
    contract.probationCategory !== "CONFIRMED" &&
    contract.daysUntilProbationEnd != null &&
    contract.daysUntilProbationEnd >= 0;

  if (inProbation) {
    return "warning";
  }

  return "success";
}

function isProbationNearing(
  category: "ENDED" | "WITHIN_30_DAYS" | "LATER" | "CONFIRMED" | "NO_PROBATION",
): boolean {
  return category === "ENDED" || category === "WITHIN_30_DAYS";
}

function isContractNearing(
  category:
    | "EXPIRED"
    | "WITHIN_30_DAYS"
    | "WITHIN_60_DAYS"
    | "WITHIN_90_DAYS"
    | "LATER"
    | "NO_END_DATE",
): boolean {
  return (
    category === "EXPIRED" ||
    category === "WITHIN_30_DAYS" ||
    category === "WITHIN_60_DAYS" ||
    category === "WITHIN_90_DAYS"
  );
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
}): string {
  const query = new URLSearchParams();
  if (params.rv) {
    query.set("rv", params.rv);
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

function NearingEndBadges({
  contract,
}: {
  contract: ContractMonitoringRecord;
}) {
  const showContractWatch = isContractNearing(contract.expiryCategory);
  const showProbationWatch =
    contract.isCurrent && isProbationNearing(contract.probationCategory);
  const bubbleVariant = nearingEndBubbleVariant(contract);
  const inProbation =
    contract.probationCategory !== "CONFIRMED" &&
    contract.daysUntilProbationEnd != null &&
    contract.daysUntilProbationEnd >= 0;

  return (
    <div className="flex flex-col items-start gap-1.5">
      {showProbationWatch ? (
        <Badge variant={bubbleVariant}>
          Probation · {formatProbationDays(contract.daysUntilProbationEnd)}
        </Badge>
      ) : null}
      {showContractWatch ? (
        <Badge variant={bubbleVariant}>
          Contract · {formatExpiryDays(contract.daysUntilExpiry)}
        </Badge>
      ) : null}
      {!showProbationWatch && !showContractWatch ? (
        <Badge variant={bubbleVariant}>
          {inProbation
            ? `Probation · ${formatProbationDays(contract.daysUntilProbationEnd)}`
            : contract.probationCategory === "ENDED" || contract.probationCategory === "CONFIRMED"
              ? `After probation · ${formatExpiryDays(contract.daysUntilExpiry)}`
              : contract.daysUntilExpiry != null
                ? `Contract · ${formatExpiryDays(contract.daysUntilExpiry)}`
                : "No upcoming end"}
        </Badge>
      ) : null}
    </div>
  );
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
          ? "border-warning/40 bg-warning/15 font-medium text-warning-foreground"
          : "border-warning/40 bg-background/60 text-warning-foreground hover:bg-warning/10",
      )}
    >
      <span>{label}</span>
      <span className="tabular-nums opacity-80">{count}</span>
    </Link>
  );
}

function registerTableColumn(column: ResolvedRegisterColumn, sortKey: string) {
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
          <>
            <span className="font-medium">{row.employeeName}</span>
            <p className="mt-1 font-mono text-xs text-muted-foreground">
              {row.employeeNumber}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {row.positionTitle}
            </p>
          </>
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
            {row.contract?.probationEndDate ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Probation {formatDisplayDate(row.contract.probationEndDate)}
              </p>
            ) : null}
          </>
        ),
      };
    case "nearing_end":
      return {
        id: "nearing",
        header,
        card: "badges" as const,
        cell: (row: RegisterRow) =>
          row.contract ? (
            <NearingEndBadges contract={row.contract} />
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
  const [capabilities, params, dashboard] = await Promise.all([
    requireContractViewAccess(),
    searchParams,
    getContractMonitoringDashboard(),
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
  } as const;

  const categoryContracts = categoryFilter
    ? allContracts.filter(
        (contract) => contract.workforceCategory === categoryFilter,
      )
    : allContracts;

  const activeContracts = categoryContracts.filter(isActiveMonitoringContract);
  const expiredContracts = categoryContracts.filter(isExpiredMonitoringContract);
  const workflowSummary = summarizeScopedContracts(categoryContracts);
  const summary = summarizeScopedContracts(
    isExpiredView ? expiredContracts : activeContracts,
  );

  const activeEmployeeCount = allContracts.filter(
    (contract) =>
      contract.workforceCategory === WorkforceCategory.EMPLOYEE &&
      isActiveMonitoringContract(contract),
  ).length;
  const activeBoardCount = allContracts.filter(
    (contract) =>
      contract.workforceCategory === WorkforceCategory.BOARD &&
      isActiveMonitoringContract(contract),
  ).length;
  const expiredEmployeeCount = allContracts.filter(
    (contract) =>
      contract.workforceCategory === WorkforceCategory.EMPLOYEE &&
      isExpiredMonitoringContract(contract),
  ).length;
  const expiredBoardCount = allContracts.filter(
    (contract) =>
      contract.workforceCategory === WorkforceCategory.BOARD &&
      isExpiredMonitoringContract(contract),
  ).length;
  const employeeCount = isExpiredView
    ? expiredEmployeeCount
    : activeEmployeeCount;
  const boardCount = isExpiredView ? expiredBoardCount : activeBoardCount;
  const allTabCount = isExpiredView
    ? allContracts.filter(isExpiredMonitoringContract).length
    : allContracts.filter(isActiveMonitoringContract).length;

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
      sort: sortField,
      order: sortField ? sortOrder : undefined,
      page: params.page,
    },
  };

  const watch90Count =
    summary.expiringWithin30Days +
    summary.expiringWithin60Days +
    summary.expiringWithin90Days;

  const attentionChips = !isExpiredView
    ? (
        [
          summary.expiringWithin30Days > 0
            ? {
                key: "due30",
                href: contractsHref({ ...hrefBase, expiring: "30" }),
                label: "Due in 30 days",
                count: summary.expiringWithin30Days,
                active: expiringFilter === "30",
              }
            : null,
          watch90Count > 0
            ? {
                key: "watch90",
                href: contractsHref({ ...hrefBase, within: 90 }),
                label: "Watch · 90 days",
                count: watch90Count,
                active: withinDays === 90,
              }
            : null,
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
    ? `Showing expired contracts${categoryLabel ? ` for ${categoryLabel}` : ""}.`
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
        description="Monitor current employment contracts, upcoming expirations and estimated gratuity exposure."
        actions={
          <div className={CONTRACTS_HEADER_ACTIONS_SLOT_CLASS}>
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

      {signing && signing.contracts.length ? (
        <section aria-labelledby="contracts-to-sign" className="space-y-3" data-testid="contracts-to-sign">
          <h2 id="contracts-to-sign" className="text-[0.9375rem] font-semibold text-heading">
            Waiting for a signature · {signing.contracts.length}
          </h2>
          <ContractsToSign contracts={signing.contracts} signerName={signing.signerName} />
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <div
          role="tablist"
          aria-label="List or board layout"
          className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-border/70 bg-muted/30 p-1"
        >
          {(
            [
              { value: "list" as const, label: "List" },
              { value: "board" as const, label: "Board" },
            ] as const
          ).map((segment) => {
            const active = layoutFilter === segment.value;
            return (
              <Link
                key={segment.value}
                href={contractsHref({
                  ...hrefBase,
                  layout: segment.value === "board" ? "board" : null,
                })}
                role="tab"
                aria-selected={active}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm",
                  active
                    ? "bg-background font-medium text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {segment.label}
              </Link>
            );
          })}
        </div>
        <div
          role="tablist"
          aria-label="Filter by active or expired contracts"
          className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-border/70 bg-muted/30 p-1"
        >
          {(
            [
              {
                value: "active" as const,
                label: "Active",
                count: categoryFilter
                  ? activeContracts.length
                  : allContracts.filter(isActiveMonitoringContract)
                      .length,
              },
              {
                value: "expired" as const,
                label: "Expired",
                count: categoryFilter
                  ? expiredContracts.length
                  : allContracts.filter(isExpiredMonitoringContract)
                      .length,
              },
            ] as const
          ).map((segment) => {
            const active = viewFilter === segment.value;

            return (
              <Link
                key={segment.label}
                href={contractsHref({
                  rv: viewParam,
                  category: categoryFilter,
                  view: segment.value,
                })}
                role="tab"
                aria-selected={active}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors",
                  active
                    ? segment.value === "expired"
                      ? "bg-destructive text-destructive-foreground shadow-xs"
                      : "bg-background font-medium text-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-background/70 hover:text-foreground",
                )}
              >
                <span>{segment.label}</span>
                <span
                  className={cn(
                    "tabular-nums text-xs",
                    active
                      ? segment.value === "expired"
                        ? "text-destructive-foreground/80"
                        : "text-muted-foreground"
                      : "text-muted-foreground/80",
                  )}
                >
                  {segment.count}
                </span>
              </Link>
            );
          })}
        </div>

        <div
          role="tablist"
          aria-label="Filter by employees or board members"
          className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-border/70 bg-muted/30 p-1"
        >
          {(
            [
              {
                value: null,
                label: "All",
                count: allTabCount,
              },
              {
                value: "EMPLOYEE" as const,
                label: "Employees",
                count: employeeCount,
              },
              {
                value: "BOARD" as const,
                label: "Board members",
                count: boardCount,
              },
            ] as const
          ).map((segment) => {
            const active = categoryFilter === segment.value;
            const isBoard = segment.value === "BOARD";

            return (
              <Link
                key={segment.label}
                href={contractsHref({
                  rv: viewParam,
                  category: segment.value,
                  view: viewFilter,
                  expiring: expiringFilter,
                  within: withinDays,
                  status: statusFilter,
                })}
                role="tab"
                aria-selected={active}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors",
                  active
                    ? isBoard
                      ? cn(BOARD_MEMBER_UI.button, "shadow-none")
                      : "bg-background font-medium text-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-background/70 hover:text-foreground",
                )}
              >
                <span>{segment.label}</span>
                <span
                  className={cn(
                    "tabular-nums text-xs",
                    active
                      ? isBoard
                        ? "text-white/80"
                        : "text-muted-foreground"
                      : "text-muted-foreground/80",
                  )}
                >
                  {segment.count}
                </span>
              </Link>
            );
          })}
        </div>
      </div>

      {!isExpiredView && !isBoardLayout ? (
        <RegisterViewSwitcher
          views={registerViews.map((view) => ({
            key: view.key,
            id: view.id,
            name: view.name,
            scope: view.scope,
            active: view.key === registerView.key,
            href: contractsHref({
              category: categoryFilter,
              view: viewFilter,
              expiring: expiringFilter,
              within: withinDays,
              status: statusFilter,
              rv:
                view.key === defaultRegisterViewKey(registerViews, register.defaultViewId)
                  ? null
                  : view.key,
            }),
          }))}
          columns={registerColumnOptions(configuration.catalog)
            .filter((option) => canReadField(option, fieldAccess))
            .map((option) => ({ key: option.key, label: option.label, group: option.group }))}
          currentColumns={registerColumns.map((column) => column.field)}
          allowPersonal={register.allowPersonalViews}
        />
      ) : null}

      {!isExpiredView && attentionChips.length > 0 ? (
        <HubAttentionStrip className="flex flex-wrap items-center gap-2">
          <span className="mr-1 font-medium">Needs attention</span>
          {attentionChips.map((chip) => (
            <AttentionChip
              key={chip.key}
              href={chip.href}
              label={chip.label}
              count={chip.count}
              active={chip.active}
            />
          ))}
        </HubAttentionStrip>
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
                ? "Expired contracts"
                : isBoardLayout
                  ? "Contract pipeline"
                  : "Active contracts"}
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
                    hasListFilter || categoryFilter
                      ? "No contracts match this filter."
                      : "No active contracts are available for monitoring."
                  }
                />
              }
              columns={registerColumns.map((column) =>
                registerTableColumn(column, sortKeyOf(column)),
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
