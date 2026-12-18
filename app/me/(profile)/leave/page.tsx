import type { Metadata } from "next";
import { getLeaveYouCanTake } from "@/src/modules/hr/data/get-leave-you-can-take";
import { LeaveYouCanTakeCard } from "@/src/modules/hr/components/leave-you-can-take-card";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, ClipboardList, Hourglass, Plus, UserRoundX } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageAlert } from "@/src/components/ui/page-alert";
import { SectionHeading } from "@/src/components/ui/section-heading";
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
import {
  getCarriedOverExpiryWarningsForEmployee,
  getVacationForfeitureWarningForEmployee,
} from "@/src/modules/hr/data/get-vacation-forfeiture-warning";
import {
  getYearEndLeavePreview,
  type YearEndLeavePreviewRow,
} from "@/src/modules/hr/data/get-year-end-leave-preview";
import { computeContractYearLeaveDisplay } from "@/src/modules/hr/lib/contract-year-leave-display";
import { requiresEmployeeFile } from "@/src/modules/hr/lib/workforce-category";
import {
  LeaveBalanceCard,
  LeaveBalanceMeters,
} from "@/src/modules/hr/components/leave-balance-card";
import { formatDisplayDate } from "@/src/lib/format";
import { MyNotices } from "@/src/modules/governance/components/absence-notice-view";
import { myNotices } from "@/src/modules/governance/data/absence-notices";
import { noticesOn } from "@/src/modules/governance/services/absence-notice";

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
      // Neither is current: the latest year that has started, else the
      // earliest later one (never a later year opened for leave booked ahead
      // ahead of one already running).
      if (balance.isLaterCycle !== existing.isLaterCycle) {
        if (!balance.isLaterCycle) {
          byType.set(key, balance);
        }
      } else if (
        balance.isLaterCycle
          ? balance.cycleStart < existing.cycleStart
          : balance.cycleStart > existing.cycleStart
      ) {
        byType.set(key, balance);
      }
    }
  }

  return [...byType.values()].sort((a, b) =>
    a.leaveTypeName.localeCompare(b.leaveTypeName),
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
  const organizationId = user?.organizationId ?? null;
  const focusForfeiture = params.focus === "forfeiture";

  const [
    requests,
    balances,
    entitlementData,
    forfeitureWarning,
    yearUsage,
    yearEnd,
    canReport,
    notices,
    carriedOverWarnings,
    leaveYouCanTake,
  ] = await Promise.all([
    getMyLeaveRequests(),
    getContractLeaveBalances({ employeeId }),
    getCurrentContractLeaveEntitlementData(employeeId),
    getVacationForfeitureWarningForEmployee(employeeId),
    getMyLeaveYearUsage(employeeId),
    getYearEndLeavePreview(employeeId),
    organizationId ? noticesOn(organizationId) : false,
    organizationId ? myNotices(organizationId, employeeId) : [],
    getCarriedOverExpiryWarningsForEmployee(employeeId),
    getLeaveYouCanTake(employeeId),
  ]);

  const leaveYears = entitlementData?.leaveYears ?? [];
  const currentYear =
    leaveYears.find((year) =>
      isCurrentContractLeaveYearPeriod(year.periodStart, year.periodEnd),
    ) ?? null;

  const displayBalances = selectCurrentYearBalances(balances);
  const shownIds = new Set(displayBalances.map((balance) => balance.id));
  // Later years opened early because leave is booked in them.
  const laterYears = balances
    .filter((balance) => balance.isLaterCycle && !shownIds.has(balance.id))
    .sort(
      (a, b) =>
        a.cycleStart.localeCompare(b.cycleStart) ||
        a.leaveTypeName.localeCompare(b.leaveTypeName),
    );
  const yearLabelByBalanceId = new Map(
    balances
      .filter((balance) => balance.leaveYearLabel)
      .map((balance) => [balance.id, balance.leaveYearLabel!]),
  );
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
        {canReport ? (
          <Button nativeButton={false} variant="outline" render={<Link href="/me/leave/absent" />}>
            <UserRoundX />
            Report an absence
          </Button>
        ) : null}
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

      {leaveYouCanTake ? (
        <LeaveYouCanTakeCard data={leaveYouCanTake} requestHref="/me/leave/new" />
      ) : null}

      {carriedOverWarnings.map((warning) => (
        <PageAlert
          key={`${warning.leaveTypeName}-${warning.expiresOnIso}`}
          severity={warning.isUrgent ? "critical" : "warning"}
          title="Carried-over leave must be taken or it will be lost"
        >
          <p>{warning.message}</p>
          <p className="mt-2">
            <Link
              href="/me/leave/new"
              className="font-medium underline underline-offset-2 hover:text-foreground"
            >
              Request leave
            </Link>{" "}
            on or before {warning.takeByIso}.
          </p>
        </PageAlert>
      ))}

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

        {displayBalances.length === 0 ? (
          <HubEmptyState message="No leave balances on your current employment contract yet." />
        ) : (
          <LeaveBalanceMeters>
            {displayBalances.map((balance) => {
              const vacation = isVacationLeave(balance);
              const sick = isSickLeave(balance);
              const personal = isPersonalLeave(balance);
              // A leave-year / contract-year row is already that year: its
              // own ledger (allowance, carry, booked). Whole-contract rows:
              // this year's share from the contract's leave-year table.
              const yearDisplay =
                currentYear != null && !balance.leaveYearLabel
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
                <LeaveBalanceCard
                  key={balance.id}
                  name={balance.leaveTypeName}
                  kind={
                    vacation
                      ? "vacation"
                      : sick
                        ? "sick"
                        : personal
                          ? "personal"
                          : "other"
                  }
                  available={availableDisplay}
                  entitlement={
                    grantTotal != null && Number.isFinite(grantTotal)
                      ? grantTotal
                      : null
                  }
                  reserved={reservedDisplay}
                  taken={takenDisplay}
                  highlight={highlightVac}
                  entitlementNote={
                    useYearScoped && yearDisplay?.additionalDays != null
                      ? `Includes ${formatQuantity(yearDisplay.additionalDays)} additional`
                      : !useYearScoped && !balance.leaveYearLabel
                        ? "Whole-contract balance (no year grant set)"
                        : undefined
                  }
                  reservedNote={
                    !useYearScoped && Number(balance.approved) > 0
                      ? `${formatQuantity(balance.approved)} approved, not yet started`
                      : undefined
                  }
                  extra={
                    showYearRollover
                      ? {
                          label: "rolled over from earlier years",
                          value: rolledOver,
                          hint: "included in days left",
                        }
                      : showLedgerCarry
                        ? {
                            label: "carried forward from a prior cycle",
                            value: ledgerCarriedForward,
                          }
                        : undefined
                  }
                  footnote={
                    personal
                      ? personalSlicesVacation
                        ? "Draws from your vacation balance when used."
                        : personalMode
                          ? `Personal mode: ${personalMode.label.toLowerCase()}.`
                          : undefined
                      : vacation
                        ? "Unused vacation can roll into later years of this contract."
                        : sick
                          ? "Sick leave does not roll over between contract years."
                          : undefined
                  }
                />
              );
            })}
          </LeaveBalanceMeters>
        )}
      </section>

      {yearEnd.length > 0 ? <YearEndSection rows={yearEnd} /> : null}

      {laterYears.length > 0 ? <LaterYearsSection rows={laterYears} /> : null}

      {notices.length > 0 ? (
        <section className="mt-8">
          <div className="mb-4 flex items-center gap-2">
            <UserRoundX className="size-4 text-muted-foreground" />
            <SectionHeading>Absence notices</SectionHeading>
          </div>
          <MyNotices notices={notices} />
        </section>
      ) : null}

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
          <div className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card">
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
                  {request.leaveBalanceId &&
                  yearLabelByBalanceId.has(request.leaveBalanceId) ? (
                    <p
                      className="mt-0.5 text-xs text-muted-foreground"
                      data-testid="leave-request-year-label"
                    >
                      {yearLabelByBalanceId.get(request.leaveBalanceId)}
                    </p>
                  ) : null}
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

/** Later years opened because leave is booked in them: their own allowance. */
function LaterYearsSection({ rows }: { rows: ContractLeaveBalanceRecord[] }) {
  return (
    <section className="mt-8" data-testid="leave-later-years">
      <div className="mb-2 flex items-center gap-2">
        <CalendarDays className="size-4 text-muted-foreground" />
        <SectionHeading>Later years with leave booked</SectionHeading>
      </div>
      <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card">
        {rows.map((row) => {
          const booked = Number(row.reserved) + Number(row.approved) + Number(row.taken);
          return (
            <li
              key={row.id}
              className="grid gap-1 px-4 py-3 text-sm md:grid-cols-[12rem_1fr]"
              data-testid="leave-later-year-row"
            >
              <p className="font-medium">{row.leaveTypeName}</p>
              <p>
                {row.leaveYearLabel ?? "Leave year"} ({formatDate(row.cycleStart)}{" "}
                – {formatDate(row.cycleEnd)}): {days(Number(row.entitlement))}{" "}
                allowed
                {Number(row.carriedForward) > 0
                  ? `, plus ${days(Number(row.carriedForward))} carried in`
                  : ""}
                ; {days(booked)} booked; {days(Number(row.availableBalance))}{" "}
                left.
              </p>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">
        Each year has its own allowance. Vacation you have not used by the end
        of the current year is added to the next year when the current year
        ends.
      </p>
    </section>
  );
}

function days(value: number): string {
  return `${formatQuantity(value)} ${value === 1 ? "day" : "days"}`;
}

/** What happens to unused leave when the current leave year ends. */
function YearEndSection({ rows }: { rows: YearEndLeavePreviewRow[] }) {
  const byContractYear = rows.some((row) => row.contractYear);
  return (
    <section className="mt-8" data-testid="leave-year-end">
      <div className="mb-2 flex items-center gap-2">
        <Hourglass className="size-4 text-muted-foreground" />
        <SectionHeading>
          {byContractYear
            ? "At the end of this contract year"
            : "At the end of this leave year"}
        </SectionHeading>
      </div>
      <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card">
        {rows.map((row) => (
          <li
            key={row.balanceId}
            className="grid gap-1 px-4 py-3 text-sm md:grid-cols-[12rem_1fr]"
            data-testid="leave-year-end-row"
          >
            <p className="font-medium">{row.leaveTypeName}</p>
            {row.contractYear ? (
              <ContractYearEndText row={row} figures={row.contractYear} />
            ) : (
              <div className="space-y-0.5">
                <p>
                  {days(row.available)} left; the year ends{" "}
                  {formatDate(row.cycleEnd)}.
                </p>
                {row.lost > 0 ? (
                  <p
                    className="font-medium text-destructive"
                    data-testid="leave-year-end-lost"
                  >
                    {days(row.lost)} will be lost if not used by{" "}
                    {formatDate(row.cycleEnd)}.
                  </p>
                ) : null}
                {row.carried > 0 ? (
                  <p className="text-muted-foreground">
                    {days(row.carried)} will carry into next year
                    {row.carryUseBy
                      ? ` and must be used by ${formatDate(row.carryUseBy)}, or they are lost`
                      : ""}
                    .
                  </p>
                ) : row.lost > 0 && row.contractEnds ? (
                  <p className="text-muted-foreground">
                    Your contract ends with this leave year, so nothing carries
                    over.
                  </p>
                ) : null}
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">
        {byContractYear
          ? "Each contract year has its own allowance. Based on your balance today; leave you book and take before the year ends reduces what is lost."
          : "Based on your balance today. Leave you book and take before the year ends reduces what is lost."}
      </p>
    </section>
  );
}

/** Contract staff: this contract year's allowance, used and left, in plain words. */
function ContractYearEndText({
  row,
  figures,
}: {
  row: YearEndLeavePreviewRow;
  figures: NonNullable<YearEndLeavePreviewRow["contractYear"]>;
}) {
  const yearEnd = formatDate(figures.end);
  const contractEnd = formatDate(figures.contractEnd);
  return (
    <div className="space-y-0.5" data-testid="leave-year-end-contract-year">
      <p data-testid="leave-year-end-figures">
        Contract year {figures.index > 0 ? `${figures.index} ` : ""}(
        {formatDate(figures.start)} – {yearEnd}): {days(figures.allowance)}{" "}
        allowed
        {figures.carriedIn > 0
          ? `, plus ${days(figures.carriedIn)} rolled over`
          : ""}
        ; {days(figures.used)} used; {days(figures.left)} left.
      </p>
      {row.kind === "VACATION" && row.carried > 0 ? (
        <p data-testid="leave-year-end-carry">
          {days(row.carried)} {row.carried === 1 ? "rolls" : "roll"} into
          next contract year; anything unused by {contractEnd} is lost.
        </p>
      ) : null}
      {row.kind === "VACATION" && figures.isLast ? (
        <p
          className="font-medium text-destructive"
          data-testid="leave-year-end-lost"
        >
          {days(figures.left)} left; anything unused by {contractEnd} is lost.
        </p>
      ) : row.kind === "PERSONAL" ? (
        <p data-testid="leave-year-end-personal">
          {days(figures.left)} left this contract year. Unused personal
          days do not roll over
          {figures.left > 0 ? `; they are lost on ${yearEnd}` : ""}.
        </p>
      ) : row.lost > 0 ? (
        <p
          className="font-medium text-destructive"
          data-testid="leave-year-end-lost"
        >
          {row.kind === "VACATION" && row.carried > 0
            ? `${days(row.lost)} above the carry-over limit will be lost on ${yearEnd}.`
            : `${days(figures.left)} left, lost on ${yearEnd}.`}
        </p>
      ) : null}
    </div>
  );
}
