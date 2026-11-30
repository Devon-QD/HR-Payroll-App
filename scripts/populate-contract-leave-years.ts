/**
 * One-off: populate EmploymentContractLeaveYear from existing contract overrides.
 *
 * Rules (authorized backfill):
 * - Only contracts with vacationLeaveDaysOverride set OR an existing year with vacationDays.
 * - Create anniversary year rows; do not invent vacation when override is null and no year has vacation.
 * - Copy vacation override onto years missing vacationDays (do not overwrite filled years).
 * - Set personalDays = 5 where vacationDays is set and personalDays is null.
 * - Copy sickLeaveDaysOverride into sickDays when sick override exists and sickDays is null.
 * - additionalVacationDays stays null unless already set.
 * - Open-ended: yearIndex 1, periodEnd null; skip createContractLeaveBalances.
 * - Closed-end: after years, call createContractLeaveBalances for that contract only.
 *
 * Usage: DATABASE_URL=... npx tsx scripts/populate-contract-leave-years.ts
 */
import { Prisma } from "../generated/prisma/client";
import { prisma } from "../lib/prisma";
import { splitContractIntoLeaveYears } from "../src/modules/hr/lib/contract-leave-years";
import { createContractLeaveBalances } from "../src/modules/hr/services/create-contract-leave-balances";
import {
  summedEntitlementFromYearRows,
} from "../src/modules/hr/lib/contract-leave-years";

function dec(value: Prisma.Decimal | number | null | undefined): number | null {
  if (value == null) return null;
  return Number(value.toString());
}

async function main() {
  const contracts = await prisma.employmentContract.findMany({
    select: {
      id: true,
      startDate: true,
      endDate: true,
      vacationLeaveDaysOverride: true,
      sickLeaveDaysOverride: true,
      leaveYears: {
        select: {
          id: true,
          yearIndex: true,
          periodStart: true,
          periodEnd: true,
          vacationDays: true,
          personalDays: true,
          additionalVacationDays: true,
          sickDays: true,
        },
        orderBy: { yearIndex: "asc" },
      },
    },
    orderBy: { startDate: "asc" },
  });

  let withVacationSource = 0;
  let withoutVacation = 0;
  let contractsUpdated = 0;
  let yearsCreated = 0;
  let yearsUpdated = 0;
  let balancesRegenerated = 0;
  let openEndedSkippedBalances = 0;
  const balanceErrors: { contractId: string; error: string }[] = [];

  for (const contract of contracts) {
    const overrideVac = dec(contract.vacationLeaveDaysOverride);
    const existingYearHasVac = contract.leaveYears.some(
      (y) => y.vacationDays != null,
    );
    const hasVacationSource = overrideVac != null || existingYearHasVac;

    if (!hasVacationSource) {
      withoutVacation += 1;
      continue;
    }

    withVacationSource += 1;

    const periods = splitContractIntoLeaveYears(
      contract.startDate,
      contract.endDate,
    );
    const byIndex = new Map(
      contract.leaveYears.map((y) => [y.yearIndex, y] as const),
    );

    let touched = false;
    const resultingRows: {
      yearIndex: number;
      vacationDays: number | null;
      personalDays: number | null;
      additionalVacationDays: number | null;
      sickDays: number | null;
    }[] = [];

    for (const period of periods) {
      const existing = byIndex.get(period.yearIndex);
      let vacationDays = dec(existing?.vacationDays ?? null);
      let personalDays = dec(existing?.personalDays ?? null);
      const additionalVacationDays = dec(existing?.additionalVacationDays ?? null);
      let sickDays = dec(existing?.sickDays ?? null);

      // Put existing vacation override onto each year UNLESS already filled.
      if (vacationDays == null && overrideVac != null) {
        vacationDays = overrideVac;
      }

      // personalDays = 5 where vacationDays is set and personalDays is null.
      if (vacationDays != null && personalDays == null) {
        personalDays = 5;
      }

      // Copy sick override when sickDays is null.
      const sickOverride = dec(contract.sickLeaveDaysOverride);
      if (sickDays == null && sickOverride != null) {
        sickDays = sickOverride;
      }

      // additionalVacationDays stays null unless already set (no invent).

      resultingRows.push({
        yearIndex: period.yearIndex,
        vacationDays,
        personalDays,
        additionalVacationDays,
        sickDays,
      });

      if (!existing) {
        await prisma.employmentContractLeaveYear.create({
          data: {
            contractId: contract.id,
            yearIndex: period.yearIndex,
            periodStart: period.periodStart,
            periodEnd: period.periodEnd,
            vacationDays:
              vacationDays == null ? null : new Prisma.Decimal(vacationDays),
            personalDays:
              personalDays == null ? null : new Prisma.Decimal(personalDays),
            additionalVacationDays:
              additionalVacationDays == null
                ? null
                : new Prisma.Decimal(additionalVacationDays),
            sickDays: sickDays == null ? null : new Prisma.Decimal(sickDays),
          },
        });
        yearsCreated += 1;
        touched = true;
      } else {
        const needsUpdate =
          (existing.vacationDays == null && vacationDays != null) ||
          (existing.personalDays == null && personalDays != null) ||
          (existing.sickDays == null && sickDays != null);

        if (needsUpdate) {
          await prisma.employmentContractLeaveYear.update({
            where: { id: existing.id },
            data: {
              vacationDays:
                existing.vacationDays == null && vacationDays != null
                  ? new Prisma.Decimal(vacationDays)
                  : undefined,
              personalDays:
                existing.personalDays == null && personalDays != null
                  ? new Prisma.Decimal(personalDays)
                  : undefined,
              sickDays:
                existing.sickDays == null && sickDays != null
                  ? new Prisma.Decimal(sickDays)
                  : undefined,
              // Do not touch period bounds or additionalVacationDays.
            },
          });
          yearsUpdated += 1;
          touched = true;
        }
      }
    }

    if (touched) {
      contractsUpdated += 1;
    }

    if (!contract.endDate) {
      openEndedSkippedBalances += 1;
      continue;
    }

    // Regenerate balances for this closed-end contract only.
    const sums = summedEntitlementFromYearRows(resultingRows);
    const entitlementOverrides = [];
    if (sums.vacation != null) {
      entitlementOverrides.push({
        leaveTypeCode: "VAC",
        entitlementDays: sums.vacation,
      });
    }
    if (sums.sick != null) {
      entitlementOverrides.push({
        leaveTypeCode: "SICK",
        entitlementDays: sums.sick,
      });
    }
    if (sums.personal != null) {
      entitlementOverrides.push({
        leaveTypeCode: "PERSONAL",
        entitlementDays: sums.personal,
      });
    }

    try {
      await createContractLeaveBalances(
        contract.id,
        null,
        entitlementOverrides.length > 0
          ? { entitlementOverrides }
          : undefined,
      );
      balancesRegenerated += 1;
    } catch (error) {
      balanceErrors.push({
        contractId: contract.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const summary = {
    totalContracts: contracts.length,
    withVacationSource,
    withoutVacationUnchanged: withoutVacation,
    contractsUpdated,
    yearsCreated,
    yearsUpdated,
    balancesRegenerated,
    openEndedSkippedBalances,
    balanceErrorCount: balanceErrors.length,
    balanceErrors: balanceErrors.slice(0, 20),
  };

  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
