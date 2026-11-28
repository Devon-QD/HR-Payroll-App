/**
 * Heal leave balances whose cycleEnd still matches an old 6M / day-before-
 * probation window after the employment contract endDate was extended.
 *
 * Leave seeding already uses contract.endDate (never probation). This script
 * rebuilds stale rows via createContractLeaveBalances.
 *
 * Usage:
 *   npx tsx --env-file=.env scripts/realign-leave-cycles-to-contract-period.ts
 *   npx tsx --env-file=.env scripts/realign-leave-cycles-to-contract-period.ts --dry-run
 *   npx tsx --env-file=.env scripts/realign-leave-cycles-to-contract-period.ts --employee=cmrp3u0060000i6sb8issrdei
 *
 * PAYE note (Kemba #16 / peers): Aug–Nov 2026 sheet overrides (THIS_PERIOD)
 * left December on TAX_YEAR_PROJECTION after contract/leave heal. When policy
 * is hold-sheet-until-year-end, use applyScope THROUGH_YEAR_END or
 * scripts/carry-sheet-paye-through-year-end.ts — not a general forever sticky.
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";
import { realignLeaveCyclesToContractPeriod } from "../src/modules/hr/services/realign-leave-cycles-to-contract-period";

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const employeeArg = args.find((arg) => arg.startsWith("--employee="));
  const employeeIds = employeeArg
    ? [employeeArg.slice("--employee=".length)].filter(Boolean)
    : undefined;

  const before = await realignLeaveCyclesToContractPeriod({
    employeeIds,
    dryRun: true,
  });

  console.log(
    JSON.stringify(
      {
        mode: dryRun ? "dry-run" : "heal",
        staleBefore: before.stale,
        staleCount: before.staleBalances,
      },
      null,
      2,
    ),
  );

  if (dryRun) {
    return;
  }

  if (before.staleBalances === 0) {
    console.log("No stale leave cycles to heal.");
    return;
  }

  const result = await realignLeaveCyclesToContractPeriod({
    employeeIds,
    dryRun: false,
  });

  const kembaId = "cmrp3u0060000i6sb8issrdei";
  const kembaAfter = await prisma.employeeLeaveBalance.findMany({
    where: {
      employeeId: kembaId,
      contract: { isCurrent: true },
    },
    select: {
      cycleStart: true,
      cycleEnd: true,
      entitlement: true,
      availableBalance: true,
      leaveType: { select: { code: true } },
      contract: {
        select: {
          contractNumber: true,
          startDate: true,
          endDate: true,
          probationEndDate: true,
        },
      },
    },
    orderBy: { leaveType: { code: "asc" } },
  });

  console.log(
    JSON.stringify(
      {
        healed: result.healed,
        contractsHealed: result.contractsHealed,
        balancesCreated: result.balancesCreated,
        balancesUpdated: result.balancesUpdated,
        errors: result.errors,
        kembaLeaveAfter: kembaAfter.map((row) => ({
          code: row.leaveType.code,
          cycleStart: row.cycleStart.toISOString().slice(0, 10),
          cycleEnd: row.cycleEnd.toISOString().slice(0, 10),
          contractEnd: row.contract?.endDate?.toISOString().slice(0, 10) ?? null,
          probationEnd:
            row.contract?.probationEndDate?.toISOString().slice(0, 10) ?? null,
          entitlement: row.entitlement.toString(),
          available: row.availableBalance.toString(),
        })),
        payeNote:
          "Dec PAYE has no approved override (Aug–Nov used 4311). Projection may differ; do not auto-apply sheet rate without policy.",
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
