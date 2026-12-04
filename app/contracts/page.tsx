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

const CONTRACT_SORT_ACCESSORS: Record<
  string,
  (contract: ContractMonitoringRecord) => string | number | null
> = {
  employee: (contract) => contract.employeeName,
  contract: (contract) => contract.contractNumber,
  endDate: (contract) => contract.endDate,
  gratuity: (contract) =>
    contract.estimatedNetGratuity ? Number(contract.estimatedNetGratuity) : null,
};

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
    contract.daysUntilProbationEnd != null &&
    contract.daysUntilProbationEnd >= 0;

  if (inProbation) {
    return "warning";
  }

  return "success";
}

function isProbationNearing(
  category: "ENDED" | "WITHIN_30_DAYS" | "LATER" | "NO_PROBATION",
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
}): string {
  const query = new URLSearchParams();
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
            : contract.probationCategory === "ENDED"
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
  } as const;

  const categoryContracts = categoryFilter
    ? dashboard.contracts.filter(
        (contract) => contract.workforceCategory === categoryFilter,
      )
    : dashboard.contracts;

  const activeContracts = categoryContracts.filter(isActiveMonitoringContract);
  const expiredContracts = categoryContracts.filter(isExpiredMonitoringContract);
  const workflowSummary = summarizeScopedContracts(categoryContracts);
  const summary = summarizeScopedContracts(
    isExpiredView ? expiredContracts : activeContracts,
  );

  const activeEmployeeCount = dashboard.contracts.filter(
    (contract) =>
      contract.workforceCategory === WorkforceCategory.EMPLOYEE &&
      isActiveMonitoringContract(contract),
  ).length;
  const activeBoardCount = dashboard.contracts.filter(
    (contract) =>
      contract.workforceCategory === WorkforceCategory.BOARD &&
      isActiveMonitoringContract(contract),
  ).length;
  const expiredEmployeeCount = dashboard.contracts.filter(
    (contract) =>
      contract.workforceCategory === WorkforceCategory.EMPLOYEE &&
      isExpiredMonitoringContract(contract),
  ).length;
  const expiredBoardCount = dashboard.contracts.filter(
    (contract) =>
      contract.workforceCategory === WorkforceCategory.BOARD &&
      isExpiredMonitoringContract(contract),
  ).length;
  const employeeCount = isExpiredView
    ? expiredEmployeeCount
    : activeEmployeeCount;
  const boardCount = isExpiredView ? expiredBoardCount : activeBoardCount;
  const allTabCount = isExpiredView
    ? dashboard.contracts.filter(isExpiredMonitoringContract).length
    : dashboard.contracts.filter(isActiveMonitoringContract).length;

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

  const sortField =
    params.sort && params.sort in CONTRACT_SORT_ACCESSORS
      ? params.sort
      : undefined;
  const sortOrder = parseSortOrder(params.order);
  const contractsPage = paginateRows(
    sortField
      ? sortRows(filteredContracts, CONTRACT_SORT_ACCESSORS[sortField], sortOrder)
      : filteredContracts,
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
                  label: "Workflow settings",
                  href: "/contracts/workflow",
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
                  : dashboard.contracts.filter(isActiveMonitoringContract)
                      .length,
              },
              {
                value: "expired" as const,
                label: "Expired",
                count: categoryFilter
                  ? expiredContracts.length
                  : dashboard.contracts.filter(isExpiredMonitoringContract)
                      .length,
              },
            ] as const
          ).map((segment) => {
            const active = viewFilter === segment.value;

            return (
              <Link
                key={segment.label}
                href={contractsHref({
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
                : filteredContracts.length}
            </span>
          </div>
          {!isExpiredView ? (
            <p className="text-xs text-muted-foreground">
              Est. net gratuity ·{" "}
              <span className="font-medium tabular-nums text-foreground">
                {formatMoney(summary.estimatedNetGratuityExposure, {
                  currency: "TTD",
                })}
              </span>
            </p>
          ) : null}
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
              getRowId={(contract) => contract.id}
              rowHref={(contract) =>
                `/people/employees/${contract.employeeId}/contracts/${contract.id}`
              }
              rowLabel={(contract) => `View ${contract.employeeName}`}
              url={listUrl}
              sort={{ field: sortField, order: sortOrder }}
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
              columns={[
                {
                  id: "employee",
                  header: "Employee",
                  sortKey: "employee",
                  cell: (contract) => (
                    <>
                      <span className="font-medium">{contract.employeeName}</span>
                      <p className="mt-1 font-mono text-xs text-muted-foreground">
                        {contract.employeeNumber}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {contract.positionTitle}
                      </p>
                    </>
                  ),
                },
                {
                  id: "contract",
                  header: "Contract",
                  sortKey: "contract",
                  cell: (contract) => (
                    <>
                      <p className="font-medium">
                        {contract.contractNumber ?? "No contract number"}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {label(contract.contractType)}
                      </p>
                    </>
                  ),
                },
                {
                  id: "endDate",
                  header: "End date",
                  sortKey: "endDate",
                  cell: (contract) => (
                    <>
                      <p>
                        {contract.endDate
                          ? formatDisplayDate(contract.endDate)
                          : "No end date"}
                      </p>
                      {contract.probationEndDate ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Probation {formatDisplayDate(contract.probationEndDate)}
                        </p>
                      ) : null}
                    </>
                  ),
                },
                {
                  id: "nearing",
                  header: "Nearing end",
                  card: "badges",
                  cell: (contract) => <NearingEndBadges contract={contract} />,
                },
                {
                  id: "gratuity",
                  header: "Net gratuity",
                  sortKey: "gratuity",
                  defaultOrder: "desc",
                  cellClassName: "tabular-nums",
                  cell: (contract) =>
                    contract.estimatedNetGratuity ? (
                      formatMoney(contract.estimatedNetGratuity, {
                        currency: contract.currency,
                      })
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    ),
                },
              ]}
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
