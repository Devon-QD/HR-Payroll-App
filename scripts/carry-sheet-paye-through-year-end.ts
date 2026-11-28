/**
 * Carry approved sheet-rate PAYE overrides through tax-year end for mid-year
 * joiners whose THIS_PERIOD Aug–Nov rows stopped after contract/leave heal
 * (sticky gap — Dec otherwise falls back to TAX_YEAR_PROJECTION).
 *
 * Uses product sticky scope `THROUGH_YEAR_END` via propagateStickyPayeOverrides
 * (same path as override approval forward-fill). Does not overwrite existing
 * APPROVED months when the amount already matches; skips months with a
 * different approved amount.
 *
 * Targets (2026 sheet rates from latest approved month):
 *   #16 Kemba Melville  → 4311
 *   #17 Damien Leach    → 4289
 *   #18 Keston Peterson → 3136
 *
 * Usage:
 *   npx tsx --env-file=.env scripts/carry-sheet-paye-through-year-end.ts
 *   npx tsx --env-file=.env scripts/carry-sheet-paye-through-year-end.ts --dry-run
 *
 * Not a general forever rule — only deliberate year-end sheet carry after
 * mid-year joiner sticky gap. Prefer UI applyScope THROUGH_YEAR_END on approve
 * when requesting new overrides.
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";
import { propagateStickyPayeOverrides } from "../src/modules/payroll/services/propagate-sticky-paye-overrides";
import { recalculateAfterTaxChange } from "../src/modules/payroll/services/recalculate-after-tax-change";

const TAX_YEAR = 2026;

/** Employee numbers to carry; amount taken from latest APPROVED 2026 PAYE row. */
const EMPLOYEE_NUMBERS = ["16", "17", "18"] as const;

const REASON =
  "Sticky · Through year end · Sheet-rate PAYE carry after contract-period heal (Aug worksheet) — hold until 2026-12-31.";

function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function amountOf(value: { toString(): string } | null | undefined): number | null {
  if (value == null) return null;
  const n = Number(value.toString());
  return Number.isFinite(n) ? n : null;
}

async function resolveActorUserId(): Promise<string> {
  const fromProfile = await prisma.employeeTaxProfile.findFirst({
    where: { taxYear: TAX_YEAR },
    select: { createdByUserId: true },
    orderBy: { updatedAt: "desc" },
  });
  if (fromProfile?.createdByUserId) {
    return fromProfile.createdByUserId;
  }
  const user = await prisma.user.findFirst({
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (!user) {
    throw new Error("No user found for override audit fields.");
  }
  return user.id;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const actorUserId = await resolveActorUserId();

  const employees = await prisma.employee.findMany({
    where: {
      isArchived: false,
      employeeNumber: { in: [...EMPLOYEE_NUMBERS] },
    },
    select: {
      id: true,
      organizationId: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
    },
    orderBy: { employeeNumber: "asc" },
  });

  const missing = EMPLOYEE_NUMBERS.filter(
    (num) => !employees.some((e) => e.employeeNumber === num),
  );
  if (missing.length > 0) {
    throw new Error(`Missing employees: ${missing.join(", ")}`);
  }

  console.log(
    dryRun
      ? "DRY RUN — no writes\n"
      : "Carrying sheet PAYE through year end via THROUGH_YEAR_END sticky…\n",
  );

  const summary: Array<{
    employeeNumber: string;
    name: string;
    carryAmount: number;
    fromPeriodEnd: string;
    applied: string[];
    skippedDifferent: string[];
    alreadyMatching: string[];
  }> = [];

  for (const employee of employees) {
    const overrides = await prisma.employeePayrollStatutoryOverride.findMany({
      where: {
        employeeId: employee.id,
        taxYear: TAX_YEAR,
        status: "APPROVED",
        payeAmount: { not: null },
      },
      orderBy: { periodEnd: "asc" },
      select: {
        periodEnd: true,
        payeAmount: true,
        applyScope: true,
        status: true,
      },
    });

    if (overrides.length === 0) {
      console.log(
        `#${employee.employeeNumber} ${employee.firstName} ${employee.lastName}: no approved PAYE overrides — skip`,
      );
      continue;
    }

    const latest = overrides[overrides.length - 1]!;
    const carryAmount = amountOf(latest.payeAmount);
    if (carryAmount == null || carryAmount <= 0) {
      console.log(
        `#${employee.employeeNumber} ${employee.firstName} ${employee.lastName}: invalid latest PAYE — skip`,
      );
      continue;
    }

    const fromPeriodEnd = latest.periodEnd;
    const yearEnd = new Date(Date.UTC(TAX_YEAR, 11, 31));

    // Remaining month-ends after latest approved through Dec.
    const remainingEnds: Date[] = [];
    {
      let cursor = new Date(
        Date.UTC(
          fromPeriodEnd.getUTCFullYear(),
          fromPeriodEnd.getUTCMonth() + 1,
          1,
        ),
      );
      while (cursor.getTime() <= yearEnd.getTime()) {
        remainingEnds.push(
          new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0)),
        );
        cursor = new Date(
          Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1),
        );
      }
    }

    const existingByKey = new Map(
      overrides.map((o) => [isoDate(o.periodEnd), amountOf(o.payeAmount)]),
    );

    const alreadyMatching: string[] = [];
    const skippedDifferent: string[] = [];
    const needsApply: Date[] = [];

    for (const periodEnd of remainingEnds) {
      const key = isoDate(periodEnd);
      const existing = existingByKey.get(key);
      if (existing == null) {
        needsApply.push(periodEnd);
      } else if (existing === carryAmount) {
        alreadyMatching.push(key);
      } else {
        skippedDifferent.push(`${key}=${existing}`);
      }
    }

    console.log(
      `#${employee.employeeNumber} ${employee.firstName} ${employee.lastName}`,
    );
    console.log(
      `  latest ${isoDate(fromPeriodEnd)} PAYE ${carryAmount.toFixed(2)} (scope=${latest.applyScope})`,
    );
    console.log(
      `  need: ${needsApply.map(isoDate).join(", ") || "(none)"}`,
    );
    if (alreadyMatching.length) {
      console.log(`  already matching: ${alreadyMatching.join(", ")}`);
    }
    if (skippedDifferent.length) {
      console.log(
        `  skipped different approved: ${skippedDifferent.join(", ")}`,
      );
    }

    summary.push({
      employeeNumber: employee.employeeNumber,
      name: `${employee.firstName} ${employee.lastName}`,
      carryAmount,
      fromPeriodEnd: isoDate(fromPeriodEnd),
      applied: needsApply.map(isoDate),
      skippedDifferent,
      alreadyMatching,
    });

    if (dryRun) {
      continue;
    }

    // Sticky upserts every open remaining month — refuse if any already-approved
    // amount in that window differs from the carry (do not overwrite).
    if (skippedDifferent.length > 0) {
      console.warn(
        `  SKIPPED write: divergent approved amount(s) in remaining window: ${skippedDifferent.join(", ")}`,
      );
      continue;
    }

    if (needsApply.length > 0) {
      // Product sticky path: forward-fill from latest period (exclude that month).
      const sticky = await propagateStickyPayeOverrides({
        employeeId: employee.id,
        fromPeriodEnd,
        payeAmount: carryAmount,
        reason: REASON,
        actorUserId,
        excludeFromPeriod: true,
        applyScope: "THROUGH_YEAR_END",
      });

      console.log(
        `  sticky applied: ${sticky.appliedPeriodEnds.join(", ") || "(none)"}`,
      );
      if (sticky.skippedPostedPeriodEnds.length) {
        console.log(
          `  skipped posted: ${sticky.skippedPostedPeriodEnds.join(", ")}`,
        );
      }
    }

    // Always refresh mutable Dec drafts so payslips pick up the override.
    const recalc = await recalculateAfterTaxChange({
      organizationId: employee.organizationId,
      employeeId: employee.id,
      taxYear: TAX_YEAR,
      actorUserId,
      reason: "Sheet PAYE sticky carry through year end",
      effectiveFrom: fromPeriodEnd,
      skipProjectionRefresh: true,
    });
    console.log(
      `  recalc: ${recalc.draftRunsRecalculated} run(s), failed=${recalc.draftRunsFailed}`,
    );
  }

  // Verification: overrides + Dec draft payslip PAYE
  console.log("\n=== Verification ===");
  for (const employee of employees) {
    const rows = await prisma.employeePayrollStatutoryOverride.findMany({
      where: { employeeId: employee.id, taxYear: TAX_YEAR },
      orderBy: { periodEnd: "asc" },
      select: {
        periodEnd: true,
        payeAmount: true,
        status: true,
        applyScope: true,
      },
    });
    console.log(
      `\n#${employee.employeeNumber} ${employee.firstName} overrides:`,
    );
    for (const row of rows) {
      console.log(
        `  ${isoDate(row.periodEnd)}  PAYE=${row.payeAmount?.toString()}  ${row.status}  ${row.applyScope}`,
      );
    }

    const slips = await prisma.payslip.findMany({
      where: {
        employeeId: employee.id,
        payrollPeriod: {
          periodEnd: {
            gte: new Date("2026-12-01T00:00:00.000Z"),
            lte: new Date("2026-12-31T00:00:00.000Z"),
          },
        },
      },
      select: {
        status: true,
        payeAmount: true,
        payRun: { select: { status: true, runNumber: true } },
        lineItems: {
          select: { code: true, label: true, amount: true, lineType: true },
        },
      },
    });
    if (slips.length === 0) {
      console.log("  Dec payslip: (none)");
    }
    for (const slip of slips) {
      console.log(
        `  Dec payslip: run=${slip.payRun?.runNumber}/${slip.payRun?.status} slip=${slip.status} payeAmount=${slip.payeAmount?.toString()}`,
      );
      const payeLines = slip.lineItems.filter((line) => {
        const hay = `${line.code ?? ""} ${line.label}`.toLowerCase();
        return hay.includes("paye") || hay.includes("income tax");
      });
      for (const line of payeLines) {
        console.log(
          `    ${line.lineType} ${line.code ?? ""} ${line.label}=${line.amount?.toString()}`,
        );
      }
    }
  }

  console.log("\n=== Summary (amounts applied) ===");
  for (const row of summary) {
    console.log(
      `#${row.employeeNumber} ${row.name}: carry ${row.carryAmount.toFixed(2)} from ${row.fromPeriodEnd} → ${row.applied.join(", ") || "(none new)"}`,
    );
  }

  console.log(dryRun ? "\nDry run complete." : "\nDone.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
