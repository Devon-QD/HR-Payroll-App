import { DataTable } from "@/src/components/app/collection";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AlertTriangle,
  CalendarRange,
  CircleDollarSign,
  Clock3,
  UserRound,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  HubEmptyState,
  HubMetricGrid,
  HubMetricTile,
  HubPanel,
} from "@/src/components/layout/hub-ui";
import { activeStateBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDate } from "@/src/lib/format";
import {
  isCurrentContractLeaveYearPeriod,
} from "@/src/modules/hr/components/contract-leave-year-display";
import { LeaveBalancesSearch } from "@/src/modules/hr/components/leave-balances-search";
import { CurrentContractLeaveEntitlementForm } from "@/src/modules/hr/components/current-contract-leave-entitlement-form";
import { ContractLeaveYearSummary } from "@/src/modules/hr/components/contract-leave-year-summary";
import { LeaveOpeningBalanceForm } from "@/src/modules/hr/components/leave-opening-balance-form";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import {
  getContractLeaveBalances,
  getCurrentContractLeaveEntitlementData,
  getLeaveBalanceEmployee,
  LEAVE_BALANCE_EMPLOYEE_SEARCH_LIMIT,
  searchEmployeesForLeaveBalances,
  type ContractLeaveBalanceRecord,
  type CurrentContractLeaveEntitlementData,
  type LeaveBalanceEmployeeMatch,
} from "@/src/modules/hr/data/get-contract-leave-balances";
import { getEmployeeLeaveYearUsage } from "@/src/modules/hr/data/get-employee-leave-year-usage";
import {
  getCarriedOverExpiryWarningsForEmployee,
  getVacationForfeitureWarningForEmployee,
  type CarriedOverExpiryWarning,
} from "@/src/modules/hr/data/get-vacation-forfeiture-warning";
import { getLeaveOverridePanelData, type LeaveOverridePanelData } from "@/src/modules/hr/data/get-leave-overrides";
import { RecognisedServicePanel } from "@/src/modules/hr/components/recognised-service-panel";
import { getRecognisedServicePanelData, type RecognisedServicePanelData } from "@/src/modules/hr/data/get-recognised-service";
import { LeaveOverridePanel } from "@/src/modules/hr/components/leave-override-panel";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getLeaveBalanceViewerScope } from "@/src/modules/hr/data/leave-balance-viewer-scope";
import { requireLeaveBalancesAccess } from "@/src/modules/hr/data/require-people-access";
import { buildLeaveBalancesUrl } from "@/src/modules/hr/lib/leave-balances-url";
import {
  resolveYearScopedBalanceAmounts,
  type ContractYearLeaveUsageEvent,
} from "@/src/modules/hr/lib/contract-year-leave-display";

export const metadata: Metadata = {
  title: "Leave balances",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  query?: string;
  employeeId?: string;
  focus?: string;
}>;

function formatDate(value: string): string {
  return formatDisplayDate(value);
}

function formatQuantity(value: string): string {
  const number = Number(value);

  return new Intl.NumberFormat("en-TT", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(number);
}

function LeaveSummaryChips({
  summary,
}: {
  summary: NonNullable<LeaveBalanceEmployeeMatch["leaveSummary"]>;
}) {
  if (summary.leaveTypeCount === 0) {
    return (
      <p className="text-xs text-muted-foreground">No current-contract leave</p>
    );
  }

  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums text-muted-foreground">
      <span>
        VAC this year{" "}
        <span className="font-medium text-foreground">
          {formatQuantity(summary.vacationAvailable)}
        </span>
      </span>
      <span>
        SICK this year{" "}
        <span className="font-medium text-foreground">
          {formatQuantity(summary.sickAvailable)}
        </span>
      </span>
      <span>
        Taken{" "}
        <span className="font-medium text-foreground">
          {formatQuantity(summary.totalTaken)}
        </span>
      </span>
      <span>
        Reserved{" "}
        <span className="font-medium text-foreground">
          {formatQuantity(summary.totalApproved)}
        </span>
      </span>
    </div>
  );
}

type DisplayBalance = ContractLeaveBalanceRecord & {
  displayEntitlement: string;
  displayReserved: string;
  displayTaken: string;
  displayAvailable: string;
  yearScoped: boolean;
  yearIndex: number | null;
  rolledOverFromPriorYears: string | null;
};

function toDisplayBalances(
  balances: ContractLeaveBalanceRecord[],
  entitlementEditor: CurrentContractLeaveEntitlementData | null,
  yearUsage: ContractYearLeaveUsageEvent[],
): DisplayBalance[] {
  const leaveYears = entitlementEditor?.leaveYears ?? [];
  const currentYear =
    leaveYears.find((year) =>
      isCurrentContractLeaveYearPeriod(year.periodStart, year.periodEnd),
    ) ?? null;

  return balances.map((balance) => {
    const yearScoped = resolveYearScopedBalanceAmounts({
      leaveTypeCategory: balance.leaveTypeCategory,
      leaveTypeCode: balance.leaveTypeCode,
      leaveYears,
      // A leave-year / contract-year row is already that year: its own ledger.
      currentYearIndex: balance.leaveYearLabel
        ? null
        : (currentYear?.yearIndex ?? null),
      usage: yearUsage,
      ledger: {
        entitlement: balance.entitlement,
        reserved: balance.approved,
        taken: balance.taken,
        availableBalance: balance.availableBalance,
      },
    });

    return {
      ...balance,
      displayEntitlement: yearScoped.entitlement,
      displayReserved: yearScoped.reserved,
      displayTaken: yearScoped.taken,
      displayAvailable: yearScoped.availableBalance,
      yearScoped: yearScoped.yearScoped,
      yearIndex: yearScoped.yearIndex,
      rolledOverFromPriorYears: yearScoped.rolledOverFromPriorYears,
    };
  });
}

function LeaveBreakdownPanel({
  balances,
  focusForfeiture,
  yearLabel,
}: {
  balances: DisplayBalance[];
  focusForfeiture: boolean;
  yearLabel: string | null;
}) {
  if (balances.length === 0) {
    return null;
  }

  return (
    <section
      id="leave-breakdown"
      className="space-y-3 rounded-lg border border-border bg-muted/15 px-4 py-4"
    >
      <div>
        <h2 className="text-[0.9375rem] font-semibold text-heading">
          Leave breakdown
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Contract-year entitlement, taken, reserved, and available
          {yearLabel ? ` (${yearLabel})` : ""}. Vacation may include rollover
          from earlier years; sick does not roll over.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {balances.map((balance) => {
          const highlight =
            focusForfeiture &&
            balance.leaveTypeCode === "VAC" &&
            Number(balance.displayAvailable) > 0;

          return (
            <div
              key={balance.id}
              className={cn(
                "rounded-md border border-border/80 bg-background px-3 py-3",
                highlight && "border-warning/40 bg-warning/10",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">{balance.leaveTypeName}</p>
                <Badge variant="outline">{balance.leaveTypeCode}</Badge>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">
                    {balance.yearScoped
                      ? "Year entitlement"
                      : "Entitlement"}
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {formatQuantity(balance.displayEntitlement)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Taken</dt>
                  <dd className="font-medium tabular-nums">
                    {formatQuantity(balance.displayTaken)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">
                    Approved / reserved
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {formatQuantity(balance.displayReserved)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">
                    {balance.yearScoped
                      ? "Available this year"
                      : "Available"}
                  </dt>
                  <dd
                    className={cn(
                      "font-semibold tabular-nums",
                      highlight && "text-warning-ink",
                    )}
                  >
                    {formatQuantity(balance.displayAvailable)}
                  </dd>
                </div>
              </dl>
              {balance.rolledOverFromPriorYears ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Includes {formatQuantity(balance.rolledOverFromPriorYears)}{" "}
                  rolled over from earlier years
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function EmployeeMatchList({
  matches,
  query,
  focusForfeiture,
}: {
  matches: LeaveBalanceEmployeeMatch[];
  query: string;
  focusForfeiture: boolean;
}) {
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <UserRound className="size-4 text-muted-foreground" />
          <h2 className="text-[0.9375rem] font-semibold text-heading">
            Matching employees
          </h2>
        </div>

        <span className="text-xs text-muted-foreground">
          {matches.length} result{matches.length === 1 ? "" : "s"}
        </span>
      </div>

      <DataTable
        caption="Matching employees"
        rows={matches}
        getRowId={(employee) => employee.id}
        rowHref={(employee) =>
          buildLeaveBalancesUrl({
            employeeId: employee.id,
            focus: focusForfeiture ? "forfeiture" : null,
          })
        }
        rowLabel={(employee) => `Open leave breakdown for ${employee.name}`}
        carryFrom={false}
        columns={[
          {
            id: "employee",
            header: "Employee",
            cell: (employee) => (
              <>
                <p className="font-medium">{employee.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {employee.employeeNumber}
                  {employee.workEmail ? ` · ${employee.workEmail}` : ""}
                  {employee.departmentName
                    ? ` · ${employee.departmentName}`
                    : ""}
                </p>
                {employee.leaveSummary ? (
                  <div className="mt-2">
                    <LeaveSummaryChips summary={employee.leaveSummary} />
                  </div>
                ) : null}
              </>
            ),
          },
          {
            id: "open",
            header: <span className="sr-only">Open</span>,
            label: "Open",
            align: "end",
            card: "hidden",
            nowrap: true,
            cell: () => (
              <span className="text-sm font-medium text-primary">
                Open breakdown
              </span>
            ),
          },
        ]}
      />

      {matches.length >= LEAVE_BALANCE_EMPLOYEE_SEARCH_LIMIT ? (
        <p className="mt-3 text-xs text-muted-foreground">
          Showing the first {LEAVE_BALANCE_EMPLOYEE_SEARCH_LIMIT} matches for “
          {query}”. Refine the search to narrow results.
        </p>
      ) : null}
    </section>
  );
}

function LeaveBalancesDetail({
  employee,
  balances,
  entitlementEditor,
  yearUsage,
  canEditEntitlements,
  canEditOpeningBalances,
  forfeitureWarning,
  focusForfeiture,
  carriedOverWarnings,
  overrides,
  service,
}: {
  employee: LeaveBalanceEmployeeMatch;
  balances: ContractLeaveBalanceRecord[];
  entitlementEditor: CurrentContractLeaveEntitlementData | null;
  yearUsage: ContractYearLeaveUsageEvent[];
  canEditEntitlements: boolean;
  canEditOpeningBalances: boolean;
  forfeitureWarning: Awaited<
    ReturnType<typeof getVacationForfeitureWarningForEmployee>
  >;
  focusForfeiture: boolean;
  carriedOverWarnings: CarriedOverExpiryWarning[];
  overrides: LeaveOverridePanelData | null;
  service: RecognisedServicePanelData | null;
}) {
  const displayBalances = toDisplayBalances(
    balances,
    entitlementEditor,
    yearUsage,
  );
  const isForfeitureHighlight = (
    balance: (typeof displayBalances)[number],
  ): boolean =>
    focusForfeiture &&
    balance.leaveTypeCode === "VAC" &&
    Number(balance.displayAvailable) > 0;
  const totalAvailable = displayBalances.reduce(
    (total, balance) => total + Number(balance.displayAvailable),
    0,
  );
  const currentYear =
    entitlementEditor?.leaveYears.find((year) =>
      isCurrentContractLeaveYearPeriod(year.periodStart, year.periodEnd),
    ) ?? null;
  const yearLabel = currentYear
    ? `Year ${currentYear.yearIndex}: ${formatDate(currentYear.periodStart)}${
        currentYear.periodEnd
          ? ` – ${formatDate(currentYear.periodEnd)}`
          : " – open-ended"
      }`
    : null;

  const showForfeitureBanner = Boolean(forfeitureWarning || focusForfeiture);

  return (
    <div className="space-y-8">
      {carriedOverWarnings.map((warning) => (
        <section
          key={`${warning.leaveTypeName}-${warning.expiresOnIso}`}
          className={cn(
            "rounded-lg border px-4 py-3",
            warning.isUrgent ? "border-destructive/40 bg-destructive/5" : "border-warning/40 bg-warning/10",
          )}
          data-testid="carried-over-warning"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className={cn("mt-0.5 size-4 shrink-0", warning.isUrgent ? "text-destructive" : "text-warning-ink")}
            />
            <div className="space-y-1 text-sm">
              <p className="font-medium">Carried-over leave must be taken or it will be lost</p>
              <p className="text-muted-foreground">{warning.message}</p>
            </div>
          </div>
        </section>
      ))}
      {showForfeitureBanner ? (
        <section
          className={cn(
            "rounded-lg border px-4 py-3",
            forfeitureWarning?.isUrgent
              ? "border-destructive/40 bg-destructive/5"
              : "border-warning/40 bg-warning/10",
          )}
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className={cn(
                "mt-0.5 size-4 shrink-0",
                forfeitureWarning?.isUrgent
                  ? "text-destructive"
                  : "text-warning-ink",
              )}
            />
            <div className="space-y-2 text-sm">
              <p className="font-medium">
                Vacation use-or-lose
                {focusForfeiture ? " — opened from alert" : ""}
              </p>
              {forfeitureWarning ? (
                <p className="text-muted-foreground">
                  {forfeitureWarning.message}
                </p>
              ) : (
                <p className="text-muted-foreground">
                  Review vacation available below and schedule leave so it
                  finishes on or before the contract end date. Vacation cannot
                  roll over past contract end.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  nativeButton={false}
                  size="sm"
                  variant="outline"
                  render={
                    <Link href="#leave-breakdown" />
                  }
                >
                  Jump to breakdown
                </Button>
                <Button
                  nativeButton={false}
                  size="sm"
                  variant="outline"
                  render={
                    <Link
                      href={`/people/leave/new?employeeId=${employee.id}`}
                    />
                  }
                >
                  Request leave for employee
                </Button>
                <Button
                  nativeButton={false}
                  size="sm"
                  variant="outline"
                  render={
                    <Link href={`/reports/people/leave-register?employee=${employee.id}`} />
                  }
                >
                  Leave report
                </Button>
                <Button
                  nativeButton={false}
                  size="sm"
                  variant="ghost"
                  render={
                    <Link href={`/people/employees/${employee.id}`} />
                  }
                >
                  Employee profile
                </Button>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <HubMetricGrid columns={3}>
        <HubPanel>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <UserRound className="size-4" />
            Employee
          </div>
          <p className="mt-2 text-lg font-semibold">
            <Link
              href={`/people/employees/${employee.id}`}
              className="hover:underline"
            >
              {employee.name}
            </Link>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {employee.employeeNumber}
            {employee.workEmail ? ` · ${employee.workEmail}` : ""}
          </p>
        </HubPanel>
        <HubMetricTile
          label="Leave types"
          value={balances.length}
          hint={
            balances.length > 0
              ? yearLabel ?? "Current employment contract"
              : undefined
          }
          icon={CalendarRange}
        />
        <HubMetricTile
          label="Available this year"
          value={formatQuantity(String(totalAvailable))}
          icon={CircleDollarSign}
        />
      </HubMetricGrid>

      <LeaveBreakdownPanel
        balances={displayBalances}
        focusForfeiture={focusForfeiture}
        yearLabel={yearLabel}
      />

      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock3 className="size-4 text-muted-foreground" />

            <h2 className="text-[0.9375rem] font-semibold text-heading">
              Current contract year detail
            </h2>
          </div>

          {yearLabel ? (
            <p className="text-xs text-muted-foreground">{yearLabel}</p>
          ) : balances.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              Active cycle period highlighted
            </p>
          ) : null}
        </div>

        {balances.length === 0 ? (
          <div className="space-y-4">
            <HubEmptyState message="No leave balances found. There is no current employment contract with leave balances for this employee. If you followed an older alert, the contract may already have ended or been replaced." />
            <div className="text-center">
              <Button
                nativeButton={false}
                variant="outline"
                render={<Link href={`/people/employees/${employee.id}`} />}
              >
                Open employee profile
              </Button>
            </div>
          </div>
        ) : (
          <DataTable
            caption="Current contract year leave balances"
            rows={displayBalances}
            getRowId={(balance) => balance.id}
            stickyHeader={false}
            minWidthClassName="md:min-w-[960px]"
            rowClassName={(balance) =>
              cn(
                balance.isCurrentCycle && "bg-success/8",
                isForfeitureHighlight(balance) && "bg-warning/10",
              )
            }
            columns={[
              {
                id: "period",
                header: "Contract period",
                cell: (balance) => (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <p
                        className={cn(
                          "font-medium",
                          balance.isCurrentCycle && "text-success",
                        )}
                      >
                        {formatDate(balance.cycleStart)}
                        {" — "}
                        {formatDate(balance.cycleEnd)}
                      </p>
                      <Badge variant={activeStateBadgeVariant(true)}>
                        Current contract
                      </Badge>
                      {balance.yearScoped && balance.yearIndex != null ? (
                        <Badge
                          variant="outline"
                          className="border-success/30 text-success"
                        >
                          Year {balance.yearIndex}
                        </Badge>
                      ) : balance.isCurrentCycle ? (
                        <Badge
                          variant="outline"
                          className="border-success/30 text-success"
                        >
                          Current period
                        </Badge>
                      ) : null}
                    </div>
                    {balance.contractNumber ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {balance.contractNumber}
                      </p>
                    ) : null}
                    {balance.rolledOverFromPriorYears ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        +{formatQuantity(balance.rolledOverFromPriorYears)}{" "}
                        rolled over
                      </p>
                    ) : null}
                  </>
                ),
              },
              {
                id: "type",
                header: "Leave type",
                card: "subtitle",
                cell: (balance) => (
                  <div className="flex items-center gap-2">
                    <span>{balance.leaveTypeName}</span>
                    <Badge variant="outline">{balance.leaveTypeCode}</Badge>
                  </div>
                ),
              },
              {
                id: "entitlement",
                header: "Year entitlement",
                align: "end",
                cellClassName: "tabular-nums",
                cell: (balance) => formatQuantity(balance.displayEntitlement),
              },
              {
                id: "approved",
                header: "Approved",
                align: "end",
                cellClassName: "tabular-nums",
                cell: (balance) => formatQuantity(balance.displayReserved),
              },
              {
                id: "taken",
                header: "Taken",
                align: "end",
                cellClassName: "tabular-nums",
                cell: (balance) => formatQuantity(balance.displayTaken),
              },
              {
                id: "available",
                header: "Available this year",
                align: "end",
                cellClassName: "font-semibold tabular-nums",
                cell: (balance) => (
                  <span
                    className={cn(
                      balance.isCurrentCycle && "text-success",
                      isForfeitureHighlight(balance) &&
                        "text-warning-ink",
                    )}
                  >
                    {formatQuantity(balance.displayAvailable)}
                  </span>
                ),
              },
            ]}
          />
        )}
      </section>

      {entitlementEditor && entitlementEditor.leaveYears.length > 0 ? (
        <ContractLeaveYearSummary
          rows={entitlementEditor.leaveYears}
          title="Configured contract years"
          compact
        />
      ) : null}

      {canEditOpeningBalances ? (
        <LeaveOpeningBalanceForm
          employeeId={employee.id}
          balances={balances.map((balance) => ({
            id: balance.id,
            leaveTypeCode: balance.leaveTypeCode,
            leaveTypeName: balance.leaveTypeName,
            openingBalance: balance.openingBalance,
            availableBalance: balance.availableBalance,
          }))}
        />
      ) : null}

      {canEditEntitlements && entitlementEditor ? (
        <CurrentContractLeaveEntitlementForm contract={entitlementEditor} />
      ) : null}

      {canEditOpeningBalances && service ? <RecognisedServicePanel key={`${employee.id}-${service.rows[0]?.id ?? "none"}`} employeeId={employee.id} data={service} /> : null}

      {canEditOpeningBalances && overrides ? (
        <LeaveOverridePanel employeeId={employee.id} data={overrides} />
      ) : null}
    </div>
  );
}

export default async function LeaveBalancesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const capabilities = await requireLeaveBalancesAccess();

  const params = await searchParams;
  const query = params.query?.trim() ?? "";
  const employeeId = params.employeeId?.trim() ?? "";
  const focusForfeiture = params.focus === "forfeiture";
  const canEditEntitlements = capabilities.canAny(
    "leave.manage",
    "people.manage",
    "contracts.manage",
  );
  const canEditOpeningBalances = capabilities.canAny(
    "leave.manage",
    "people.manage",
  );

  let selectedEmployee: LeaveBalanceEmployeeMatch | null = null;
  let balances: ContractLeaveBalanceRecord[] = [];
  let matches: LeaveBalanceEmployeeMatch[] = [];
  let entitlementEditor: CurrentContractLeaveEntitlementData | null = null;
  let yearUsage: ContractYearLeaveUsageEvent[] = [];
  let forfeitureWarning: Awaited<
    ReturnType<typeof getVacationForfeitureWarningForEmployee>
  > = null;
  let carriedOverWarnings: CarriedOverExpiryWarning[] = [];
  let overrides: LeaveOverridePanelData | null = null;
  let service: RecognisedServicePanelData | null = null;

  // Approvers see their own people only; HR sees everyone (null scope).
  const viewerScope = await getLeaveBalanceViewerScope({
    ...capabilities,
    organizationId: await requireSessionOrganizationId(),
  });

  if (employeeId) {
    selectedEmployee =
      viewerScope && !viewerScope.has(employeeId)
        ? null
        : await getLeaveBalanceEmployee(employeeId, {
            includeLeaveSummary: false,
          });

    if (selectedEmployee) {
      const [balanceRows, warning, editor, carried, overrideData, serviceData] = await Promise.all([
        getContractLeaveBalances({
          employeeId: selectedEmployee.id,
        }),
        getVacationForfeitureWarningForEmployee(selectedEmployee.id),
        getCurrentContractLeaveEntitlementData(selectedEmployee.id),
        getCarriedOverExpiryWarningsForEmployee(selectedEmployee.id, {
          employeeName: selectedEmployee.name,
        }),
        canEditOpeningBalances
          ? getLeaveOverridePanelData(selectedEmployee.id)
          : Promise.resolve(null),
        canEditOpeningBalances ? getRecognisedServicePanelData(selectedEmployee.id) : Promise.resolve(null),
      ]);
      carriedOverWarnings = carried;
      overrides = overrideData;
      service = serviceData;

      balances = balanceRows;
      forfeitureWarning = warning;
      entitlementEditor = editor;
      if (editor?.contractId) {
        yearUsage = await getEmployeeLeaveYearUsage(
          selectedEmployee.id,
          editor.contractId,
        );
      }
    }
  } else if (query) {
    matches = (await searchEmployeesForLeaveBalances(query)).filter(
      (employee) => !viewerScope || viewerScope.has(employee.id),
    );

    // Canonical deep link so notifications and search share one URL shape.
    if (matches.length === 1) {
      redirect(
        buildLeaveBalancesUrl({
          employeeId: matches[0].id,
          focus: focusForfeiture ? "forfeiture" : null,
        }),
      );
    }
  }

  const showEmptyHint = !employeeId && !query;
  const showNoEmployee = Boolean(employeeId) && selectedEmployee === null;
  const showNoMatches =
    Boolean(query) && !employeeId && matches.length === 0 && !selectedEmployee;

  return (
    <PageShell size="lg">
      <PeoplePageHeader
        title="Leave balances"
        description="Search by name for contract-year entitlement, taken, and available leave. Vacation use-or-lose alerts open this same employee breakdown."
      />

      <LeaveBalancesSearch
        selectedEmployeeId={selectedEmployee?.id ?? null}
        selectedEmployeeName={selectedEmployee?.name ?? null}
        focusForfeiture={focusForfeiture}
        initialQuery={employeeId ? "" : query}
      />

      {showEmptyHint ? (
        <HubEmptyState message="Search an employee to view leave balances. Search by full or partial name, employee number, or email. Results show vacation/sick available and taken so you can pick the right person." />
      ) : null}

      {showNoEmployee ? (
        <HubEmptyState message="Employee not found. The selected employee may have been archived or removed." />
      ) : null}

      {showNoMatches ? (
        <HubEmptyState message="No employees found. Try another name, employee number, or email." />
      ) : null}

      {matches.length > 0 ? (
        <EmployeeMatchList
          matches={matches}
          query={query}
          focusForfeiture={focusForfeiture}
        />
      ) : null}

      {selectedEmployee ? (
        <LeaveBalancesDetail
          employee={selectedEmployee}
          balances={balances}
          entitlementEditor={entitlementEditor}
          yearUsage={yearUsage}
          canEditEntitlements={canEditEntitlements}
          canEditOpeningBalances={canEditOpeningBalances}
          forfeitureWarning={forfeitureWarning}
          focusForfeiture={focusForfeiture}
          carriedOverWarnings={carriedOverWarnings}
          overrides={overrides}
          service={service}
        />
      ) : null}
    </PageShell>
  );
}
