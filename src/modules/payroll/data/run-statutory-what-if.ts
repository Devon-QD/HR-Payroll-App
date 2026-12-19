/**
 * Statutory what-if runner (server). Read-only: computes payslips in memory
 * with the live payslip assembly under the period's current statutory bundle
 * and a draft bundle, and returns the differences. Never writes.
 */
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  getEmployeePayslipPreviewsForBundles,
  type EmployeePayslipPreviewResult,
} from "@/src/modules/payroll/data/get-employee-payslip-preview";
import { getHealthSurchargeConfig } from "@/src/modules/payroll/data/get-health-surcharge-config";
import { getNisClassZRatesForVersion } from "@/src/modules/payroll/data/get-nis-class-z-rates";
import { getNisClassesForVersion } from "@/src/modules/payroll/data/get-nis-classes";
import { getPayrollReadiness } from "@/src/modules/payroll/data/get-payroll-readiness";
import {
  resolveStatutoryConfigBundle,
  type StatutoryConfigBundle,
} from "@/src/modules/payroll/data/get-statutory-bundle";
import { payRunLineItemsToVariableLines } from "@/src/modules/payroll/lib/build-pay-run-snapshots";
import { buildPayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import { extractStatutoryRemittanceRow } from "@/src/modules/payroll/lib/statutory-remittance";
import {
  buildWhatIfStatutoryBundle,
  compareWhatIf,
  validateWhatIfPayeDraft,
  type WhatIfEmployeeInput,
  type WhatIfFigures,
  type WhatIfPayeDraft,
  type WhatIfResult,
  type WhatIfScheduleOverrides,
} from "@/src/modules/payroll/lib/statutory-what-if";

export type StatutoryWhatIfRequest = {
  payrollPeriodId: string;
  /** Draft PAYE configuration; null keeps the period's PAYE config. */
  paye: WhatIfPayeDraft | null;
  /** NIS schedule version (effectiveFrom YYYY-MM-DD); null keeps current. */
  nisVersionEffectiveFrom: string | null;
  /** Health Surcharge config id; null keeps current. */
  healthConfigId: string | null;
};

export type StatutoryWhatIfOutcome =
  | {
      ok: true;
      period: { id: string; name: string; periodStart: string; periodEnd: string };
      /** Where the employee list came from. */
      population: "PAY_RUN" | "READY_EMPLOYEES";
      currentLabels: { paye: string; nis: string; health: string };
      draftLabels: { paye: string; nis: string; health: string };
      result: WhatIfResult;
      /** Employees whose payslip could not be calculated. */
      skippedCount: number;
    }
  | { ok: false; message: string };

function dateKey(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** Figures exactly as a posted payslip would carry them (snapshot lines). */
export function whatIfFiguresFromPreview(
  preview: EmployeePayslipPreviewResult,
): WhatIfFigures {
  const snapshot = buildPayslipSnapshot(
    preview.payslip,
    preview.meta,
    preview.statutory,
  );
  const statutory = extractStatutoryRemittanceRow(
    snapshot,
    preview.payslip.currency,
  );
  return {
    grossPay: preview.payslip.grossPay,
    paye: statutory.paye,
    nisEmployee: statutory.nisEmployee,
    nisEmployer: statutory.nisEmployer,
    healthSurcharge: statutory.health,
    netPay: preview.payslip.netPay,
  };
}

function overrideNotes(preview: EmployeePayslipPreviewResult): string[] {
  const pinned = preview.payslip.deductions
    .filter((line) => line.detail?.startsWith("Override"))
    .map((line) => line.label);
  return pinned.length > 0
    ? [`Approved override pins ${pinned.join(", ")} for this period.`]
    : [];
}

function bundleLabels(bundle: StatutoryConfigBundle) {
  return {
    paye: bundle.paye
      ? (bundle.paye.versionLabel ?? `From ${bundle.paye.effectiveFrom}`)
      : "None",
    nis: bundle.nisClasses[0]
      ? (bundle.nisClasses[0].versionLabel ??
        `From ${bundle.nisClasses[0].effectiveFrom}`)
      : "None",
    health: bundle.health
      ? (bundle.health.versionLabel ?? `From ${bundle.health.effectiveFrom}`)
      : "None",
  };
}

/**
 * Employees for the period: those on its REGULAR pay run(s) (not excluded),
 * with their pay-run lines; otherwise everyone payroll-ready today.
 */
async function resolvePopulation(
  organizationId: string,
  payrollPeriodId: string,
) {
  const slips = await prisma.payslip.findMany({
    where: {
      organizationId,
      payrollPeriodId,
      status: { in: ["DRAFT", "POSTED"] },
      payRun: { runKind: "REGULAR" },
    },
    select: {
      employeeId: true,
      employeeNumber: true,
      employeeName: true,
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

  if (slips.length > 0) {
    const unique = [
      ...new Map(slips.map((slip) => [slip.employeeId, slip])).values(),
    ];
    return {
      population: "PAY_RUN" as const,
      employees: unique.map((slip) => ({
        employeeId: slip.employeeId,
        employeeNumber: slip.employeeNumber,
        employeeName: slip.employeeName,
        lines: payRunLineItemsToVariableLines(slip.lineItems),
      })),
    };
  }

  const readiness = await getPayrollReadiness({
    includeFileCompleteness: false,
    taxYearAsOf: false,
  });
  return {
    population: "READY_EMPLOYEES" as const,
    employees: readiness.rows
      .filter((row) => row.isReady)
      .map((row) => ({
        employeeId: row.employeeId,
        employeeNumber: row.employeeNumber,
        employeeName: row.displayName,
        lines: undefined,
      })),
  };
}

export async function runStatutoryWhatIf(
  request: StatutoryWhatIfRequest,
  options?: {
    organizationName?: string | null;
    /** Scripts / replays: explicit organisation instead of the session's. */
    organizationId?: string;
  },
): Promise<StatutoryWhatIfOutcome> {
  const organizationId =
    options?.organizationId ?? (await getSessionOrganizationId());
  if (!organizationId) {
    return { ok: false, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  if (request.paye) {
    const errors = validateWhatIfPayeDraft(request.paye);
    if (errors.length > 0) {
      return { ok: false, message: errors.join(" ") };
    }
  }

  const period = await prisma.payrollPeriod.findFirst({
    where: { id: request.payrollPeriodId, organizationId },
    select: {
      id: true,
      name: true,
      periodStart: true,
      periodEnd: true,
    },
  });
  if (!period) {
    return { ok: false, message: "We couldn't find this pay period. It may have been deleted — refresh the page." };
  }

  const overrides: WhatIfScheduleOverrides = { paye: request.paye };

  if (request.nisVersionEffectiveFrom) {
    const [classes, classZRates] = await Promise.all([
      getNisClassesForVersion(request.nisVersionEffectiveFrom),
      getNisClassZRatesForVersion(request.nisVersionEffectiveFrom),
    ]);
    if (classes.length === 0) {
      return { ok: false, message: "Selected NIS schedule has no classes." };
    }
    overrides.nis = { classes, classZRates };
  }

  if (request.healthConfigId) {
    const health = await getHealthSurchargeConfig(request.healthConfigId);
    if (!health) {
      return { ok: false, message: "We couldn't find the Health Surcharge schedule you chose. It may have been removed — refresh the page and choose again." };
    }
    overrides.health = health;
  }

  const currentBundle = await resolveStatutoryConfigBundle(period.periodEnd);
  // Class Z: a picked NIS version without Class Z rows keeps the current ones.
  if (overrides.nis && overrides.nis.classZRates.length === 0) {
    overrides.nis.classZRates = currentBundle.classZRates;
  }
  const draftBundle = buildWhatIfStatutoryBundle(currentBundle, overrides);

  const { population, employees } = await resolvePopulation(
    organizationId,
    period.id,
  );

  const [currentPreviews, draftPreviews] =
    await getEmployeePayslipPreviewsForBundles(
      employees.map((employee) => employee.employeeId),
      {
        asOf: period.periodEnd,
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
        organizationName: options?.organizationName ?? "Organization",
        statutoryBundles: [currentBundle, draftBundle],
        variableLinesByEmployee: new Map(
          employees
            .filter((employee) => employee.lines)
            .map((employee) => [employee.employeeId, employee.lines!]),
        ),
      },
    );

  // board-allowed: payroll pays Board members (PAYE only)
  const workforce = await prisma.employee.findMany({
    where: { id: { in: employees.map((employee) => employee.employeeId) } },
    select: { id: true, workforceCategory: true },
  });
  const categoryById = new Map(
    workforce.map((row) => [row.id, row.workforceCategory as string]),
  );

  const inputs: WhatIfEmployeeInput[] = [];
  let skippedCount = 0;
  for (const employee of employees) {
    const current = currentPreviews?.get(employee.employeeId);
    const draft = draftPreviews?.get(employee.employeeId);
    if (!current || !draft) {
      skippedCount += 1;
      continue;
    }
    inputs.push({
      employeeId: employee.employeeId,
      employeeNumber: employee.employeeNumber,
      employeeName: employee.employeeName,
      workforceCategory: categoryById.get(employee.employeeId) ?? "EMPLOYEE",
      current: whatIfFiguresFromPreview(current),
      draft: whatIfFiguresFromPreview(draft),
      notes: overrideNotes(draft),
    });
  }

  return {
    ok: true,
    period: {
      id: period.id,
      name: period.name,
      periodStart: dateKey(period.periodStart),
      periodEnd: dateKey(period.periodEnd),
    },
    population,
    currentLabels: bundleLabels(currentBundle),
    draftLabels: bundleLabels(draftBundle),
    result: compareWhatIf(inputs),
    skippedCount,
  };
}

/** Options for the what-if form: periods, NIS versions, Health schedules, current PAYE. */
export async function getStatutoryWhatIfOptions() {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return null;
  }
  const [periods, nisVersions, healthConfigs] = await Promise.all([
    prisma.payrollPeriod.findMany({
      where: { organizationId },
      orderBy: { periodEnd: "desc" },
      take: 36,
      select: { id: true, name: true, periodEnd: true, status: true },
    }),
    prisma.nisEarningsClass.groupBy({
      by: ["effectiveFrom", "versionLabel"],
      orderBy: { effectiveFrom: "desc" },
    }),
    prisma.healthSurchargeConfig.findMany({
      orderBy: { effectiveFrom: "desc" },
      select: { id: true, effectiveFrom: true, versionLabel: true },
    }),
  ]);
  return {
    periods: periods.map((period) => ({
      id: period.id,
      name: period.name,
      periodEnd: dateKey(period.periodEnd),
      status: period.status,
    })),
    nisVersions: nisVersions.map((version) => ({
      effectiveFrom: dateKey(version.effectiveFrom),
      versionLabel: version.versionLabel,
    })),
    healthConfigs: healthConfigs.map((config) => ({
      id: config.id,
      effectiveFrom: dateKey(config.effectiveFrom),
      versionLabel: config.versionLabel,
    })),
  };
}
