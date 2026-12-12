import { prisma } from "@/lib/prisma";
import { getOrganizationProfile } from "@/src/modules/admin/data/get-organization-profile";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  getPayslipYtdBreakdown,
  getPayslipYtdBreakdownBatch,
  getPostedPayslipYtd,
  getPostedPayslipYtdBatch,
  getPreviewPayslipYtd,
  payslipPreviewToYtdContribution,
} from "@/src/modules/payroll/data/get-payslip-ytd";
import type { PayslipDocumentMeta } from "@/src/modules/payroll/data/get-employee-payslip-preview";
import { getSessionPayslipPresentation } from "@/src/modules/payroll/data/get-payslip-appearance";
import type { PayslipLineDetailVisibility } from "@/src/modules/payroll/lib/payslip-appearance";
import { isPayRunPosted } from "@/src/modules/payroll/lib/pay-run-lifecycle";
import { isPayslipIncludedInRun } from "@/src/modules/payroll/lib/pay-run-membership";
import {
  payslipReferenceFromSnapshot,
  type PayslipPreview,
} from "@/src/modules/payroll/lib/payslip-preview";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import type {
  PayslipYtdBreakdown,
  PayslipYtdTotals,
} from "@/src/modules/payroll/lib/payslip-ytd";
import type { ProjectedTaxYearPosition } from "@/src/modules/payroll/lib/projected-tax-year-position";
import { getApprovedProjectedTaxYearPosition } from "@/src/modules/payroll/data/get-annual-paye-projections";

export type StoredPayslipResult = {
  id: string;
  payRunId: string;
  runNumber: string;
  periodName: string;
  periodKey: string;
  status: "DRAFT" | "EXCLUDED" | "POSTED";
  isPosted: boolean;
  /** True once payroll has released the slip for employee self-service. */
  isReleased: boolean;
  payslip: PayslipPreview;
  meta: PayslipDocumentMeta;
  /** Always assembled for the document (posted history + this slip/snapshot). */
  ytd: PayslipYtdTotals;
  ytdBreakdown: PayslipYtdBreakdown;
  projectedTaxYearPosition: ProjectedTaxYearPosition | null;
};

export type PayRunBatchPrintDocument = {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  payslip: PayslipPreview;
  meta: PayslipDocumentMeta;
  ytd: PayslipYtdTotals | null;
  ytdBreakdown: PayslipYtdBreakdown | null;
  projectedTaxYearPosition: ProjectedTaxYearPosition | null;
  isOfficial: boolean;
};

export type PayRunBatchPrintResult = {
  id: string;
  runNumber: string;
  periodName: string;
  periodKey: string;
  documents: PayRunBatchPrintDocument[];
};

function isoDateOnly(value: Date | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const iso = value.toISOString().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : null;
}

/**
 * ACH effective payment date for a payslip, when one batch date is stored.
 * Period end is not used as a stand-in.
 */
async function paymentDatesByPayslipId(
  payslipIds: string[],
): Promise<Map<string, string>> {
  const datesByPayslipId = new Map<string, string>();
  if (payslipIds.length === 0) {
    return datesByPayslipId;
  }

  const payments = await prisma.payrollPayment.findMany({
    where: { payslipId: { in: payslipIds } },
    select: {
      payslipId: true,
      allocations: {
        select: {
          batchDetails: {
            select: {
              achPaymentBatch: {
                select: { status: true, effectivePaymentDate: true },
              },
            },
          },
        },
      },
    },
  });

  for (const payment of payments) {
    const dates = new Set<string>();
    for (const allocation of payment.allocations) {
      for (const detail of allocation.batchDetails) {
        if (detail.achPaymentBatch.status === "CANCELLED") {
          continue;
        }
        const iso = isoDateOnly(detail.achPaymentBatch.effectivePaymentDate);
        if (iso) {
          dates.add(iso);
        }
      }
    }
    if (dates.size === 1) {
      const [paymentDate] = dates;
      if (paymentDate) {
        datesByPayslipId.set(payment.payslipId, paymentDate);
      }
    }
  }

  return datesByPayslipId;
}

function payslipMetaForDisplay(
  meta: PayslipDocumentMeta,
  input: {
    legalName: string | null;
    shortName: string | null;
    organizationCode: string | null;
    payPeriodStart: string | null;
    payPeriodEnd: string | null;
    paymentDate: string | null;
    payslipReference: string | null;
    watermarkSrc: string | null;
    logoSrc: string | null;
    showAnnualTd1Deductions: boolean;
    lineDetails: PayslipLineDetailVisibility;
    showSoftwareAttribution: boolean;
    printFormat: "standard" | "compact";
  },
): PayslipDocumentMeta {
  return {
    ...meta,
    watermarkSrc: input.watermarkSrc,
    logoSrc: input.logoSrc,
    showAnnualTd1Deductions: input.showAnnualTd1Deductions,
    lineDetails: input.lineDetails,
    showSoftwareAttribution: input.showSoftwareAttribution,
    printFormat: input.printFormat,
    legalName: input.legalName,
    shortName: input.shortName,
    organizationCode: input.organizationCode,
    payPeriodStart: input.payPeriodStart,
    payPeriodEnd: input.payPeriodEnd,
    paymentDate: input.paymentDate,
    payslipReference: input.payslipReference,
  };
}

export async function getStoredPayslip(
  payslipId: string,
): Promise<StoredPayslipResult | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return null;
  }

  const row = await prisma.payslip.findFirst({
    where: {
      id: payslipId,
      organizationId,
    },
    include: {
      payRun: {
        select: {
          id: true,
          runNumber: true,
          status: true,
          postedAt: true,
        },
      },
      payrollPeriod: {
        select: {
          name: true,
          periodKey: true,
          year: true,
          periodStart: true,
          periodEnd: true,
        },
      },
    },
  });

  if (!row) {
    return null;
  }

  const snapshot = parsePayslipSnapshot(row.snapshot);

  if (!snapshot) {
    return null;
  }

  const isPosted = row.status === "POSTED";
  const isReleased = isPosted && row.releasedAt != null;
  const current = payslipPreviewToYtdContribution(snapshot.payslip);
  // Always assemble YTD for the document: posted path includes this slip +
  // earlier posted periods; draft/ready uses prior posted + this snapshot.
  const ytd = isPosted
    ? await getPostedPayslipYtd({
        employeeId: row.employeeId,
        payslipId: row.id,
        year: row.payrollPeriod.year,
        periodEnd: row.payrollPeriod.periodEnd,
        postedAt: row.payRun.postedAt,
        createdAt: row.createdAt,
        current,
      })
    : await getPreviewPayslipYtd({
        employeeId: row.employeeId,
        periodKey: row.payrollPeriod.periodKey,
        current,
      });
  const ytdBreakdown = await getPayslipYtdBreakdown(row.employeeId, ytd);
  const [projectedTaxYearPosition, presentation, organization, paymentDates] =
    await Promise.all([
      getApprovedProjectedTaxYearPosition(
        row.employeeId,
        row.payrollPeriod.year,
      ),
      getSessionPayslipPresentation(),
      getOrganizationProfile(),
      paymentDatesByPayslipId([row.id]),
    ]);

  return {
    id: row.id,
    payRunId: row.payRun.id,
    runNumber: row.payRun.runNumber,
    periodName: row.payrollPeriod.name,
    periodKey: row.payrollPeriod.periodKey,
    status: row.status,
    isPosted,
    isReleased,
    payslip: snapshot.payslip,
    meta: payslipMetaForDisplay(snapshot.meta, {
      legalName: organization?.legalName ?? null,
      shortName: organization?.shortName ?? null,
      organizationCode: organization?.code ?? null,
      payPeriodStart: isoDateOnly(row.payrollPeriod.periodStart),
      payPeriodEnd: isoDateOnly(row.payrollPeriod.periodEnd),
      paymentDate: paymentDates.get(row.id) ?? null,
      payslipReference: payslipReferenceFromSnapshot(row.snapshot),
      watermarkSrc: presentation.watermarkSrc,
      logoSrc: presentation.logoSrc,
      showAnnualTd1Deductions: presentation.showAnnualTd1Deductions,
      lineDetails: presentation.lineDetails,
      showSoftwareAttribution: presentation.showSoftwareAttribution,
      printFormat: presentation.printFormat,
    }),
    ytd,
    ytdBreakdown,
    projectedTaxYearPosition,
  };
}

/** Included (non-excluded) payslips for a posted run — multi-document print. */
export async function getPayRunBatchPrint(
  payRunId: string,
): Promise<PayRunBatchPrintResult | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return null;
  }

  const run = await prisma.payRun.findFirst({
    where: { id: payRunId, organizationId },
    include: {
      payrollPeriod: {
        select: {
          name: true,
          periodKey: true,
          year: true,
          periodStart: true,
          periodEnd: true,
        },
      },
      payslips: {
        where: {
          status: { not: "EXCLUDED" },
        },
        orderBy: [{ employeeName: "asc" }],
      },
    },
  });

  if (!run || !isPayRunPosted(run.status)) {
    return null;
  }

  const printable = run.payslips.filter(
    (slip) =>
      isPayslipIncludedInRun(slip.status) && parsePayslipSnapshot(slip.snapshot),
  );

  const ytdInputs = printable
    .filter((slip) => slip.status === "POSTED")
    .map((slip) => {
      const snapshot = parsePayslipSnapshot(slip.snapshot)!;
      return {
        employeeId: slip.employeeId,
        payslipId: slip.id,
        year: run.payrollPeriod.year,
        periodEnd: run.payrollPeriod.periodEnd,
        postedAt: run.postedAt,
        createdAt: slip.createdAt,
        current: payslipPreviewToYtdContribution(snapshot.payslip),
      };
    });

  const ytdByPayslipId = await getPostedPayslipYtdBatch(ytdInputs);
  const breakdownByPayslipId = await getPayslipYtdBreakdownBatch(
    ytdInputs
      .map((input) => {
        const ytd = ytdByPayslipId.get(input.payslipId);
        if (!ytd) {
          return null;
        }
        return {
          key: input.payslipId,
          employeeId: input.employeeId,
          currentEmployer: ytd,
        };
      })
      .filter(
        (row): row is {
          key: string;
          employeeId: string;
          currentEmployer: PayslipYtdTotals;
        } => row != null,
      ),
  );

  const [presentation, organization, paymentDates] = await Promise.all([
    getSessionPayslipPresentation(),
    getOrganizationProfile(),
    paymentDatesByPayslipId(printable.map((slip) => slip.id)),
  ]);
  const documents: PayRunBatchPrintDocument[] = await Promise.all(
    printable.map(async (slip) => {
      const snapshot = parsePayslipSnapshot(slip.snapshot)!;
      const projectedTaxYearPosition =
        await getApprovedProjectedTaxYearPosition(
          slip.employeeId,
          run.payrollPeriod.year,
        );
      return {
        id: slip.id,
        employeeId: slip.employeeId,
        employeeName: slip.employeeName,
        employeeNumber: slip.employeeNumber,
        payslip: snapshot.payslip,
        meta: payslipMetaForDisplay(snapshot.meta, {
          legalName: organization?.legalName ?? null,
          shortName: organization?.shortName ?? null,
          organizationCode: organization?.code ?? null,
          payPeriodStart: isoDateOnly(run.payrollPeriod.periodStart),
          payPeriodEnd: isoDateOnly(run.payrollPeriod.periodEnd),
          paymentDate: paymentDates.get(slip.id) ?? null,
          payslipReference: payslipReferenceFromSnapshot(slip.snapshot),
          watermarkSrc: presentation.watermarkSrc,
          logoSrc: presentation.logoSrc,
          showAnnualTd1Deductions: presentation.showAnnualTd1Deductions,
          lineDetails: presentation.lineDetails,
          showSoftwareAttribution: presentation.showSoftwareAttribution,
          printFormat: presentation.printFormat,
        }),
        ytd: ytdByPayslipId.get(slip.id) ?? null,
        ytdBreakdown: breakdownByPayslipId.get(slip.id) ?? null,
        projectedTaxYearPosition,
        isOfficial: slip.status === "POSTED",
      };
    }),
  );

  return {
    id: run.id,
    runNumber: run.runNumber,
    periodName: run.payrollPeriod.name,
    periodKey: run.payrollPeriod.periodKey,
    documents,
  };
}

export type SelfServicePayslipHistoryItem = {
  id: string;
  periodName: string;
  periodKey: string;
  year: number;
  runNumber: string;
  runKind: "REGULAR" | "CORRECTION" | "OFF_CYCLE";
  currency: string;
  grossPay: number;
  paye: number;
  nis: number;
  healthSurcharge: number;
  totalDeductions: number;
  netPay: number;
  postedAt: string | null;
  viewHref: string;
  printHref: string;
};

export type EmployeePayslipHistory = {
  /** Distinct years that have posted payslips, most recent first. */
  years: number[];
  /** Selected year, or null when showing the default window / all. */
  selectedYear: number | null;
  items: SelfServicePayslipHistoryItem[];
};

/**
 * Posted payslip history for one employee (self-service, own record only).
 * Defaults to the last 12 months; pass a year to filter, or `all: true` for every slip.
 */
export async function getEmployeePostedPayslipHistory(
  employeeId: string,
  options?: { year?: number | null; all?: boolean },
): Promise<EmployeePayslipHistory> {
  const slips = await prisma.payslip.findMany({
    where: {
      employeeId,
      status: "POSTED",
      releasedAt: { not: null },
    },
    orderBy: [
      { payrollPeriod: { periodEnd: "desc" } },
      { createdAt: "desc" },
    ],
    select: {
      id: true,
      currency: true,
      grossPay: true,
      payeAmount: true,
      nisEmployeeAmount: true,
      healthSurchargeAmount: true,
      totalDeductions: true,
      netPay: true,
      payRun: {
        select: { runNumber: true, runKind: true, postedAt: true },
      },
      payrollPeriod: {
        select: { name: true, periodKey: true, year: true, periodEnd: true },
      },
    },
  });

  const years = [
    ...new Set(slips.map((slip) => slip.payrollPeriod.year)),
  ].sort((a, b) => b - a);

  const requestedYear =
    options?.year != null && years.includes(options.year)
      ? options.year
      : null;

  const twelveMonthsAgo = new Date();
  twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12);

  const filtered = options?.all
    ? slips
    : slips.filter((slip) => {
        if (requestedYear != null) {
          return slip.payrollPeriod.year === requestedYear;
        }
        return (
          slip.payrollPeriod.periodEnd.getTime() >= twelveMonthsAgo.getTime()
        );
      });

  return {
    years,
    selectedYear: requestedYear,
    items: filtered.map((slip) => ({
      id: slip.id,
      periodName: slip.payrollPeriod.name,
      periodKey: slip.payrollPeriod.periodKey,
      year: slip.payrollPeriod.year,
      runNumber: slip.payRun.runNumber,
      runKind: slip.payRun.runKind,
      currency: slip.currency,
      grossPay: Number(slip.grossPay.toString()),
      paye: Number(slip.payeAmount.toString()),
      nis: Number(slip.nisEmployeeAmount.toString()),
      healthSurcharge: Number(slip.healthSurchargeAmount.toString()),
      totalDeductions: Number(slip.totalDeductions.toString()),
      netPay: Number(slip.netPay.toString()),
      postedAt: slip.payRun.postedAt?.toISOString() ?? null,
      viewHref: `/me/payslip?payslipId=${slip.id}`,
      printHref: `/me/payslip/print?payslipId=${slip.id}`,
    })),
  };
}

/** Most recent posted payslip for an employee (official history). */
export async function getMostRecentPostedPayslip(
  employeeId: string,
): Promise<StoredPayslipResult | null> {
  const row = await prisma.payslip.findFirst({
    where: {
      employeeId,
      status: "POSTED",
      releasedAt: { not: null },
    },
    orderBy: [
      { payrollPeriod: { periodEnd: "desc" } },
      { createdAt: "desc" },
    ],
    include: {
      payRun: {
        select: {
          id: true,
          runNumber: true,
          status: true,
          postedAt: true,
        },
      },
      payrollPeriod: {
        select: {
          name: true,
          periodKey: true,
          year: true,
          periodStart: true,
          periodEnd: true,
        },
      },
    },
  });

  if (!row) {
    return null;
  }

  const snapshot = parsePayslipSnapshot(row.snapshot);

  if (!snapshot) {
    return null;
  }

  const ytd = await getPostedPayslipYtd({
    employeeId: row.employeeId,
    payslipId: row.id,
    year: row.payrollPeriod.year,
    periodEnd: row.payrollPeriod.periodEnd,
    postedAt: row.payRun.postedAt,
    createdAt: row.createdAt,
    current: payslipPreviewToYtdContribution(snapshot.payslip),
  });
  const ytdBreakdown = await getPayslipYtdBreakdown(row.employeeId, ytd);
  const [projectedTaxYearPosition, presentation, organization, paymentDates] =
    await Promise.all([
      getApprovedProjectedTaxYearPosition(
        row.employeeId,
        row.payrollPeriod.year,
      ),
      getSessionPayslipPresentation(),
      getOrganizationProfile(),
      paymentDatesByPayslipId([row.id]),
    ]);

  return {
    id: row.id,
    payRunId: row.payRun.id,
    runNumber: row.payRun.runNumber,
    periodName: row.payrollPeriod.name,
    periodKey: row.payrollPeriod.periodKey,
    status: row.status,
    isPosted: true,
    isReleased: true,
    payslip: snapshot.payslip,
    meta: payslipMetaForDisplay(snapshot.meta, {
      legalName: organization?.legalName ?? null,
      shortName: organization?.shortName ?? null,
      organizationCode: organization?.code ?? null,
      payPeriodStart: isoDateOnly(row.payrollPeriod.periodStart),
      payPeriodEnd: isoDateOnly(row.payrollPeriod.periodEnd),
      paymentDate: paymentDates.get(row.id) ?? null,
      payslipReference: payslipReferenceFromSnapshot(row.snapshot),
      watermarkSrc: presentation.watermarkSrc,
      logoSrc: presentation.logoSrc,
      showAnnualTd1Deductions: presentation.showAnnualTd1Deductions,
      lineDetails: presentation.lineDetails,
      showSoftwareAttribution: presentation.showSoftwareAttribution,
      printFormat: presentation.printFormat,
    }),
    ytd,
    ytdBreakdown,
    projectedTaxYearPosition,
  };
}
