/**
 * Statutory settings replay — recompute payroll figures with the CURRENT code
 * against a database copy and write them to a JSON file for comparison with
 * another build (e.g. the release branch vs a change branch).
 *
 * READ-ONLY: never writes to the database. Intended for a restored backup in
 * a throwaway container — refuses to run unless REPLAY_EXPECT_DB_HOST matches
 * the DATABASE_URL host. Prints counts only (no names or amounts); the output
 * file holds amounts and must stay in a private temp dir.
 *
 * Usage:
 *   DATABASE_URL=postgres://…@<container-ip>:5432/db REPLAY_EXPECT_DB_HOST=<container-ip> \
 *     npx tsx scripts/replay-statutory-settings.ts --out /private/tmp/replay.json
 *
 * Covers:
 *   - every POSTED payslip on REGULAR / OFF_CYCLE runs, recomputed exactly as a
 *     draft pay-run recalculation would (pay-run lines included)
 *   - live previews for Dec 2026 and Jan 2027 for active payroll employees
 *   - contract gratuity estimates with the policy/fallback resolution
 *   - when available (change branch): the statutory what-if with the draft
 *     equal to current settings, which must match the live figures exactly
 */
import { writeFileSync } from "node:fs";

import { prisma } from "../lib/prisma";
import { buildEmployeePayRunSnapshot } from "../src/modules/payroll/lib/build-pay-run-snapshots";
import { getEmployeePayslipPreviews } from "../src/modules/payroll/data/get-employee-payslip-preview";
import { resolveStatutoryConfigBundle } from "../src/modules/payroll/data/get-statutory-bundle";
import * as gratuityPolicyModule from "../src/modules/payroll/data/get-gratuity-policy";
import { calculateContractGratuity } from "../src/modules/payroll/lib/calculate-gratuity";
import { buildPayslipSnapshot } from "../src/modules/payroll/lib/payslip-snapshot";
import { extractStatutoryRemittanceRow } from "../src/modules/payroll/lib/statutory-remittance";

type Figures = {
  grossPay: number;
  totalDeductions: number;
  netPay: number;
  paye: number;
  nisEmployee: number;
  nisEmployer: number;
  health: number;
};

function argValue(flag: string): string | null {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? (process.argv[index + 1] ?? null) : null;
}

function assertThrowawayDatabase() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const expected = process.env.REPLAY_EXPECT_DB_HOST;
  if (!expected || url.hostname !== expected) {
    throw new Error(
      "Refusing to run: set REPLAY_EXPECT_DB_HOST to the throwaway database host.",
    );
  }
}

function figuresFromSnapshot(
  snapshot: unknown,
  currency: string,
  totals: { grossPay: number; totalDeductions: number; netPay: number },
): Figures {
  const statutory = extractStatutoryRemittanceRow(snapshot, currency);
  return {
    grossPay: Number(totals.grossPay),
    totalDeductions: Number(totals.totalDeductions),
    netPay: Number(totals.netPay),
    paye: statutory.paye,
    nisEmployee: statutory.nisEmployee,
    nisEmployer: statutory.nisEmployer,
    health: statutory.health,
  };
}

function sameFigures(a: Figures, b: Figures): boolean {
  return (Object.keys(a) as Array<keyof Figures>).every(
    (key) => Math.round(a[key] * 100) === Math.round(b[key] * 100),
  );
}

function monthBounds(year: number, month: number) {
  return {
    periodStart: new Date(Date.UTC(year, month - 1, 1, 12)),
    periodEnd: new Date(Date.UTC(year, month, 0, 12)),
  };
}

async function main() {
  assertThrowawayDatabase();
  const outPath = argValue("--out");
  if (!outPath) throw new Error("--out <file> is required");

  const out: Record<string, unknown> = {};
  const summary: Record<string, number | string> = {};

  // 1. Posted payslips — recompute as a draft recalculation would.
  const posted = await prisma.payslip.findMany({
    where: { status: "POSTED" },
    select: {
      id: true,
      employeeId: true,
      currency: true,
      grossPay: true,
      totalDeductions: true,
      netPay: true,
      snapshot: true,
      payRun: { select: { runKind: true, organization: { select: { name: true } } } },
      payrollPeriod: { select: { periodStart: true, periodEnd: true } },
      lineItems: {
        select: {
          lineType: true,
          code: true,
          label: true,
          amount: true,
          isTaxable: true,
          notes: true,
        },
      },
    },
  });
  summary.postedPayslips = posted.length;
  const payslipFigures: Record<string, Figures | null> = {};
  let matchesPosted = 0;
  let skippedCorrection = 0;
  for (const slip of posted) {
    if (slip.payRun.runKind === "CORRECTION") {
      skippedCorrection += 1;
      continue;
    }
    const rebuilt = await buildEmployeePayRunSnapshot(
      slip.employeeId,
      slip.payrollPeriod.periodEnd,
      {
        periodStart: slip.payrollPeriod.periodStart,
        periodEnd: slip.payrollPeriod.periodEnd,
        organizationName: slip.payRun.organization.name,
        lineItems: slip.lineItems,
      },
    );
    if (!rebuilt) {
      payslipFigures[slip.id] = null;
      continue;
    }
    const figures = figuresFromSnapshot(rebuilt.snapshot, rebuilt.currency, rebuilt);
    payslipFigures[slip.id] = figures;
    const stored = figuresFromSnapshot(slip.snapshot, slip.currency, {
      grossPay: Number(slip.grossPay),
      totalDeductions: Number(slip.totalDeductions),
      netPay: Number(slip.netPay),
    });
    if (sameFigures(figures, stored)) matchesPosted += 1;
  }
  out.payslips = payslipFigures;
  summary.recomputedPayslips = Object.values(payslipFigures).filter(Boolean).length;
  summary.recomputedEqualToPostedSnapshot = matchesPosted;
  summary.correctionSlipsSkipped = skippedCorrection;

  // 2. Live previews for Dec 2026 and Jan 2027.
  const employees = await prisma.employee.findMany({
    where: {
      isArchived: false,
      employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] },
      payrollProfile: { isNot: null },
    },
    select: { id: true, organization: { select: { name: true } } },
  });
  const employeeIds = employees.map((row) => row.id);
  const organizationName = employees[0]?.organization.name ?? "Organization";
  const previews: Record<string, Record<string, Figures>> = {};
  for (const [label, year, month] of [
    ["2026-12", 2026, 12],
    ["2027-01", 2027, 1],
  ] as const) {
    const bounds = monthBounds(year, month);
    const bundle = await resolveStatutoryConfigBundle(bounds.periodEnd);
    const results = await getEmployeePayslipPreviews(employeeIds, {
      asOf: bounds.periodEnd,
      ...bounds,
      organizationName,
      statutoryBundle: bundle,
    });
    const byEmployee: Record<string, Figures> = {};
    for (const [employeeId, result] of results) {
      const snapshot = buildPayslipSnapshot(result.payslip, result.meta, result.statutory);
      byEmployee[employeeId] = figuresFromSnapshot(snapshot, result.payslip.currency, result.payslip);
    }
    previews[label] = byEmployee;
    summary[`preview${label}`] = Object.keys(byEmployee).length;
  }
  out.previews = previews;

  // 3. Gratuity estimates (dated policy, else the fallback).
  const mod = gratuityPolicyModule as Record<string, unknown>;
  const fallback = async () =>
    typeof mod.getGratuityFallbackPolicyInput === "function"
      ? await (mod.getGratuityFallbackPolicyInput as () => Promise<unknown>)()
      : (mod.defaultTtGratuityPolicyInput as () => unknown)();
  const contracts = await prisma.employmentContract.findMany({
    where: { gratuityEligible: true, endDate: { not: null }, baseSalary: { not: null } },
    select: { id: true, startDate: true, endDate: true, baseSalary: true, gratuityRate: true },
  });
  const gratuity: Record<string, unknown> = {};
  let usedFallback = 0;
  for (const contract of contracts) {
    const policy = await gratuityPolicyModule.getGratuityPolicyAsOf(contract.endDate!);
    if (!policy) usedFallback += 1;
    const input = policy
      ? gratuityPolicyModule.toGratuityPolicyInput(policy)
      : ((await fallback()) as Parameters<typeof calculateContractGratuity>[0]["policy"]);
    gratuity[contract.id] = {
      input,
      estimate: calculateContractGratuity({
        startDate: contract.startDate,
        endDate: contract.endDate!,
        baseSalary: contract.baseSalary!.toString(),
        ratePercent: contract.gratuityRate?.toString() ?? null,
        policy: input,
      }),
    };
  }
  out.gratuity = gratuity;
  summary.gratuityContracts = contracts.length;
  summary.gratuityContractsUsingFallback = usedFallback;

  // 4. What-if with draft = current (change branch only).
  const whatIf = await import("../src/modules/payroll/data/run-statutory-what-if").catch(() => null);
  const whatIfLib = await import("../src/modules/payroll/lib/statutory-what-if").catch(() => null);
  if (whatIf && whatIfLib) {
    const periods = await prisma.payrollPeriod.findMany({
      where: { payslips: { some: { status: "POSTED" } } },
      select: { id: true, organizationId: true, periodEnd: true },
    });
    let rows = 0;
    let identical = 0;
    let liveMatches = 0;
    let liveCompared = 0;
    for (const period of periods) {
      const bundle = await resolveStatutoryConfigBundle(period.periodEnd);
      if (!bundle.paye) continue;
      const outcome = await whatIf.runStatutoryWhatIf(
        {
          payrollPeriodId: period.id,
          paye: whatIfLib.payeDraftFromRecord(bundle.paye),
          nisVersionEffectiveFrom: bundle.nisClasses[0]?.effectiveFrom ?? null,
          healthConfigId: bundle.health?.id ?? null,
        },
        { organizationId: period.organizationId, organizationName },
      );
      if (!outcome.ok) throw new Error(`what-if failed for a period: ${outcome.message}`);
      for (const row of outcome.result.rows) {
        rows += 1;
        const same = whatIfLib.WHAT_IF_FIGURE_KEYS.every(
          (key) => row.current[key] === row.draft[key],
        );
        if (same) identical += 1;
        // Current side must equal the live recompute of the posted slip.
        const slip = posted.find(
          (candidate) =>
            candidate.employeeId === row.employeeId &&
            candidate.payRun.runKind === "REGULAR" &&
            candidate.payrollPeriod.periodEnd.getTime() === period.periodEnd.getTime(),
        );
        const live = slip ? payslipFigures[slip.id] : null;
        if (live) {
          liveCompared += 1;
          if (
            Math.round(live.paye * 100) === Math.round(row.current.paye * 100) &&
            Math.round(live.nisEmployee * 100) === Math.round(row.current.nisEmployee * 100) &&
            Math.round(live.nisEmployer * 100) === Math.round(row.current.nisEmployer * 100) &&
            Math.round(live.health * 100) === Math.round(row.current.healthSurcharge * 100) &&
            Math.round(live.netPay * 100) === Math.round(row.current.netPay * 100) &&
            Math.round(live.grossPay * 100) === Math.round(row.current.grossPay * 100)
          ) {
            liveMatches += 1;
          }
        }
      }
    }
    summary.whatIfPeriods = periods.length;
    summary.whatIfRows = rows;
    summary.whatIfDraftEqualsCurrent = identical;
    summary.whatIfCurrentComparedToLive = liveCompared;
    summary.whatIfCurrentEqualsLive = liveMatches;
  }

  writeFileSync(outPath, JSON.stringify(out), { mode: 0o600 });
  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "replay failed");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
