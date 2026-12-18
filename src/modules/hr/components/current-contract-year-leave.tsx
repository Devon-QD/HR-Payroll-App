import { CalendarDays } from "lucide-react";

import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatDisplayDate } from "@/src/lib/format";
import {
  isCurrentContractLeaveYearPeriod,
  personalLeaveModeLabel,
} from "@/src/modules/hr/components/contract-leave-year-display";
import {
  LeaveBalanceCard,
  LeaveBalanceMeters,
} from "@/src/modules/hr/components/leave-balance-card";
import type {
  ContractLeaveBalanceRecord,
  CurrentContractLeaveEntitlementData,
} from "@/src/modules/hr/data/get-contract-leave-balances";
import type { LeaveYouCanTake } from "@/src/modules/hr/data/get-leave-you-can-take";
import { computeContractYearLeaveDisplay } from "@/src/modules/hr/lib/contract-year-leave-display";

type YearUsage = Parameters<typeof computeContractYearLeaveDisplay>[0]["usage"];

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
export function selectCurrentYearBalances(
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
      // earliest later one (never a later year opened for leave booked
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

/**
 * Current contract year: one fill bar per leave type, with what can be
 * taken now and what is not open yet (locked, with the day it opens).
 * The same section on My Leave and the employee profile.
 */
export function CurrentContractYearLeave({
  balances,
  leaveYears,
  yearUsage,
  leaveYouCanTake,
  highlightVacation = false,
  forSomeoneElse = false,
}: {
  balances: ContractLeaveBalanceRecord[];
  leaveYears: NonNullable<CurrentContractLeaveEntitlementData>["leaveYears"];
  yearUsage: YearUsage;
  leaveYouCanTake: LeaveYouCanTake | null;
  highlightVacation?: boolean;
  forSomeoneElse?: boolean;
}) {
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
  <section data-testid="current-contract-year-leave">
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
      <HubEmptyState
        message={
          forSomeoneElse
            ? "No leave balances on the current employment contract yet."
            : "No leave balances on your current employment contract yet."
        }
      />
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
            highlightVacation && vacation && availableDisplay > 0;
          const personalMode = personal
            ? personalLeaveModeLabel(currentYear?.personalDays)
            : null;
          const canTake = leaveYouCanTake?.items.find(
            (item) => item.leaveTypeName === balance.leaveTypeName,
          );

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
              canTake={canTake}
              forSomeoneElse={forSomeoneElse}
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
                  ? leaveYouCanTake
                    ? leaveYouCanTake.personalRuleText
                    : personalSlicesVacation
                    ? forSomeoneElse ? "Draws from the vacation balance when used." : "Draws from your vacation balance when used."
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
  );
}
