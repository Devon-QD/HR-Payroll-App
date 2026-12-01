import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, ClipboardList, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageAlert } from "@/src/components/ui/page-alert";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { UI_ELEVATION } from "@/src/config/ui-elevation";
import { leaveStatusBadgeVariant } from "@/src/config/ui-colors";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import {
  isCurrentContractLeaveYearPeriod,
  personalLeaveModeLabel,
} from "@/src/modules/hr/components/contract-leave-year-display";
import {
  getContractLeaveBalances,
  getCurrentContractLeaveEntitlementData,
  type ContractLeaveBalanceRecord,
} from "@/src/modules/hr/data/get-contract-leave-balances";
import { getMyLeaveRequests } from "@/src/modules/hr/data/get-leave-requests";
import { getMyLeaveYearUsage } from "@/src/modules/hr/data/get-my-leave-year-usage";
import { getVacationForfeitureWarningForEmployee } from "@/src/modules/hr/data/get-vacation-forfeiture-warning";
import { computeContractYearLeaveDisplay } from "@/src/modules/hr/lib/contract-year-leave-display";
import { requiresEmployeeFile } from "@/src/modules/hr/lib/workforce-category";
import { formatDisplayDate } from "@/src/lib/format";

export const metadata: Metadata = {
  title: "My Leave Requests",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  focus?: string;
}>;

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatDate(value: string): string {
  return formatDisplayDate(value);
}

function formatQuantity(value: string | number): string {
  return new Intl.NumberFormat("en-TT", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(value));
}

function isVacationLeave(balance: ContractLeaveBalanceRecord): boolean {
  return (
    balance.leaveTypeCategory.toUpperCase() === "VACATION" ||
    balance.leaveTypeCode.toUpperCase() === "VAC"
  );
}

function isSickLeave(balance: ContractLeaveBalanceRecord): boolean {
  return (
    balance.leaveTypeCategory.toUpperCase() === "SICK" ||
    balance.leaveTypeCode.toUpperCase() === "SICK"
  );
}

function isPersonalLeave(balance: ContractLeaveBalanceRecord): boolean {
  const code = balance.leaveTypeCode.toUpperCase();
  return (
    balance.leaveTypeCategory.toUpperCase() === "PERSONAL" ||
    code === "PERSONAL" ||
    code === "PERS"
  );
}

/**
 * Prefer the active cycle row per leave type; fall back to the newest row.
 */
function selectCurrentYearBalances(
  balances: ContractLeaveBalanceRecord[],
): ContractLeaveBalanceRecord[] {
  const byType = new Map<string, ContractLeaveBalanceRecord>();

  for (const balance of balances) {
    const key = balance.leaveTypeCode;
    const existing = byType.get(key);

    if (!existing) {
      byType.set(key, balance);
      continue;
    }

    if (balance.isCurrentCycle && !existing.isCurrentCycle) {
      byType.set(key, balance);
      continue;
    }

    if (balance.isCurrentCycle === existing.isCurrentCycle) {
      if (balance.cycleStart > existing.cycleStart) {
        byType.set(key, balance);
      }
    }
  }

  return [...byType.values()].sort((a, b) =>
    a.leaveTypeName.localeCompare(b.leaveTypeName),
  );
}

function BalanceStat({
  label: statLabel,
  value,
  emphasize = false,
  hint,
}: {
  label: string;
  value: string;
  emphasize?: boolean;
  hint?: string;
}) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{statLabel}</dt>
      <dd
        className={cn(
          "mt-0.5 tabular-nums",
          emphasize ? "text-base font-semibold" : "text-sm font-medium",
        )}
      >
        {value}
      </dd>
      {hint ? (
        <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export default async function MyLeavePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const capabilities = await getUserCapabilities();

  if (!capabilities?.can("leave.request")) {
    redirect("/me");
  }

  const user = await getCurrentUser();
  if (!requiresEmployeeFile(user?.employee?.workforceCategory)) {
    redirect("/me");
  }

  const employeeId = capabilities.employeeId;
  if (!employeeId) {
    redirect("/me");
  }

  const params = await searchParams;
  const focusForfeiture = params.focus === "forfeiture";

  const [requests, balances, entitlementData, forfeitureWarning, yearUsage] =
    await Promise.all([
      getMyLeaveRequests(),
      getContractLeaveBalances({ employeeId }),
      getCurrentContractLeaveEntitlementData(employeeId),
      getVacationForfeitureWarningForEmployee(employeeId),
      getMyLeaveYearUsage(employeeId),
    ]);

  const leaveYears = entitlementData?.leaveYears ?? [];
  const currentYear =
    leaveYears.find((year) =>
      isCurrentContractLeaveYearPeriod(year.periodStart, year.periodEnd),
    ) ?? null;

  const displayBalances = selectCurrentYearBalances(balances);
  const yearPeriodLabel = currentYear
    ? `${formatDate(currentYear.periodStart)}${
        currentYear.periodEnd
          ? ` – ${formatDate(currentYear.periodEnd)}`
          : " – open-ended"
      }`
    : displayBalances[0]
      ? `${formatDate(displayBalances[0].cycleStart)} – ${formatDate(displayBalances[0].cycleEnd)}`
      : null;

  const personalSlicesVacation =
    currentYear != null &&
    currentYear.personalDays != null &&
    currentYear.personalDays.trim() !== "";

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
        <Button
          nativeButton={false}
          variant="outline"
          render={<Link href="/people/leave/calendar" />}
        >
          <CalendarDays />
          Who’s Out
        </Button>
        <Button nativeButton={false} render={<Link href="/me/leave/new" />}>
          <Plus />
          Request leave
        </Button>
      </div>

      {forfeitureWarning ? (
        <PageAlert
          severity={forfeitureWarning.isUrgent ? "critical" : "warning"}
          title={
            focusForfeiture
              ? "Vacation use-or-lose — opened from alert"
              : "Mandatory vacation cannot roll over"
          }
        >
          <p>{forfeitureWarning.message}</p>
          <p className="mt-2">
            <Link
              href="/me/leave/new"
              className="font-medium underline underline-offset-2 hover:text-foreground"
            >
              Request vacation leave
            </Link>{" "}
            so it finishes on or before {forfeitureWarning.contractEndDateIso}.
          </p>
        </PageAlert>
      ) : null}

      <section>
        <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays className="size-4 text-muted-foreground" />
            <SectionHeading>Current contract year</SectionHeading>
          </div>
          {yearPeriodLabel ? (
            <p className="text-xs text-muted-foreground">
              {currentYear ? `Year ${currentYear.yearIndex}` : "Balance cycle"}
              {": "}
              {yearPeriodLabel}
            </p>
          ) : null}
        </div>
        <p className="mb-4 text-sm text-muted-foreground">
          Entitlements for this contract year, with vacation carry-forward shown
          separately when present. Sick leave does not roll over.
        </p>

        {displayBalances.length === 0 ? (
          <HubEmptyState message="No leave balances on your current employment contract yet." />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {displayBalances.map((balance) => {
              const vacation = isVacationLeave(balance);
              const sick = isSickLeave(balance);
              const personal = isPersonalLeave(balance);
              const yearDisplay =
                currentYear != null
                  ? computeContractYearLeaveDisplay({
                      leaveTypeCategory: balance.leaveTypeCategory,
                      leaveTypeCode: balance.leaveTypeCode,
                      leaveYears,
                      currentYearIndex: currentYear.yearIndex,
                      usage: yearUsage,
                    })
                  : null;

              const useYearScoped =
                yearDisplay != null &&
                !yearDisplay.usedWholeContractBalanceFallback &&
                yearDisplay.remainingInYear != null;

              const availableDisplay = useYearScoped
                ? yearDisplay.remainingInYear!
                : Number(balance.availableBalance);
              const reservedDisplay = useYearScoped
                ? yearDisplay.reservedInYear
                : Number(balance.reserved);
              const takenDisplay = useYearScoped
                ? yearDisplay.takenInYear
                : Number(balance.taken);
              const grantTotal = useYearScoped
                ? yearDisplay.yearGrant
                : Number(balance.entitlement);
              const rolledOver = useYearScoped
                ? yearDisplay.rolledOverFromPriorYears
                : 0;
              const ledgerCarriedForward = Number(balance.carriedForward);
              const showLedgerCarry =
                !useYearScoped &&
                vacation &&
                Number.isFinite(ledgerCarriedForward) &&
                ledgerCarriedForward > 0;
              const showYearRollover =
                useYearScoped && vacation && rolledOver > 0;

              const highlightVac =
                focusForfeiture && vacation && availableDisplay > 0;
              const personalMode = personal
                ? personalLeaveModeLabel(currentYear?.personalDays)
                : null;

              return (
                <article
                  key={balance.id}
                  className={cn(
                    UI_ELEVATION.surface,
                    "px-4 py-4",
                    highlightVac && "border-warning/40 bg-warning/10",
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-medium leading-tight">
                        {balance.leaveTypeName}
                      </h3>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline">{balance.leaveTypeCode}</Badge>
                        <Badge variant="secondary">
                          {label(balance.leaveTypeCategory)}
                        </Badge>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-muted-foreground">
                        Available this year
                      </p>
                      <p
                        className={cn(
                          "text-xl font-semibold tabular-nums",
                          highlightVac &&
                            "text-warning-foreground",
                        )}
                      >
                        {formatQuantity(availableDisplay)}
                      </p>
                    </div>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-3">
                    <BalanceStat
                      label="This year’s entitlement"
                      value={
                        grantTotal != null && Number.isFinite(grantTotal)
                          ? formatQuantity(grantTotal)
                          : "—"
                      }
                      hint={
                        useYearScoped && yearDisplay?.additionalDays != null
                          ? `Includes ${formatQuantity(yearDisplay.additionalDays)} additional`
                          : !useYearScoped
                            ? "Whole-contract balance (no year grant set)"
                            : undefined
                      }
                    />
                    <BalanceStat
                      label="Reserved"
                      value={formatQuantity(reservedDisplay)}
                      hint={
                        !useYearScoped && Number(balance.approved) > 0
                          ? `${formatQuantity(balance.approved)} approved, not yet started`
                          : undefined
                      }
                    />
                    <BalanceStat
                      label="Taken"
                      value={formatQuantity(takenDisplay)}
                    />
                    <BalanceStat
                      label="Remaining this year"
                      value={formatQuantity(availableDisplay)}
                      emphasize
                      hint={
                        vacation
                          ? "Unused vacation can roll into later years of this contract"
                          : sick
                            ? "Sick leave does not roll over between contract years"
                            : undefined
                      }
                    />
                  </dl>

                  {showYearRollover ? (
                    <div className="mt-3 rounded-xl border border-border/80 bg-muted/30 px-3 py-2">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Rolled over
                      </p>
                      <p className="mt-0.5 text-sm font-semibold tabular-nums">
                        {formatQuantity(rolledOver)}{" "}
                        <span className="font-normal text-muted-foreground">
                          unused from earlier years of this contract
                        </span>
                      </p>
                      <p className="mt-1 text-xs leading-snug text-muted-foreground">
                        Shown separately from this year’s entitlement — already
                        included in available this year.
                      </p>
                    </div>
                  ) : null}

                  {showLedgerCarry ? (
                    <div className="mt-3 rounded-xl border border-border/80 bg-muted/30 px-3 py-2">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Carried forward
                      </p>
                      <p className="mt-0.5 text-sm font-semibold tabular-nums">
                        {formatQuantity(ledgerCarriedForward)}{" "}
                        <span className="font-normal text-muted-foreground">
                          rolled over from a prior cycle
                        </span>
                      </p>
                    </div>
                  ) : null}

                  {personal ? (
                    <p className="mt-3 text-xs leading-snug text-muted-foreground">
                      {personalSlicesVacation
                        ? "Personal leave draws from your vacation balance when used (year personal days are set)."
                        : personalMode
                          ? `Personal mode: ${personalMode.label.toLowerCase()}.`
                          : "Personal leave on this contract."}
                    </p>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="mt-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="size-4 text-muted-foreground" />
            <SectionHeading>Your requests</SectionHeading>
          </div>
          {requests.length > 0 ? (
            <Button
              nativeButton={false}
              variant="outline"
              size="sm"
              render={<Link href="/me/leave/new" />}
            >
              <Plus />
              Request leave
            </Button>
          ) : null}
        </div>

        {requests.length === 0 ? (
          <HubEmptyState
            message="You have not submitted any leave requests yet."
            action={
              <Button
                nativeButton={false}
                render={<Link href="/me/leave/new" />}
              >
                <Plus />
                Request leave
              </Button>
            }
          />
        ) : (
          <div className="divide-y divide-border/70 rounded-xl border border-border">
            {requests.map((request) => (
              <Link
                key={request.id}
                href={`/people/leave/${request.id}`}
                className="grid gap-3 px-4 py-4 hover:bg-muted/20 md:grid-cols-[1fr_12rem_5rem]"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{request.leaveTypeName}</p>
                    <Badge variant={leaveStatusBadgeVariant(request.status)}>
                      {label(request.status)}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {request.requestNumber ?? "Leave request"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-muted-foreground">Dates</p>
                  <p className="mt-1 text-sm font-medium">
                    {formatDate(request.startDate)} –{" "}
                    {formatDate(request.endDate)}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-muted-foreground">Days</p>
                  <p className="mt-1 text-sm font-medium tabular-nums">
                    {formatQuantity(request.requestedQuantity)}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
