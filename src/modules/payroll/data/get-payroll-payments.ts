import { userNames } from "@/src/lib/user-names";
import { roundToCents } from "@/src/modules/payroll/lib/money";
import { didSteps, type DidStep } from "@/src/lib/who-did-what";
import { countsAsBankWorksheet, isUncertainBankExport } from "@/src/lib/uncertain-export";
import { prisma } from "@/lib/prisma";
import { formatMoney } from "@/src/lib/format";
import { describeBankChecks, type BankCheckResults } from "@/src/modules/payroll/lib/bank-check-results";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import type { PayRunLifecycleStatus } from "@/src/modules/payroll/lib/pay-run-lifecycle";
import {
  batchStatusCountsAsBankWorksheet,
  batchStatusCountsAsMarkedSent,
} from "@/src/modules/payroll/lib/pay-run-disburse-flow";
import {
  isPayrollBankingFeatureEnabled,
  PAYROLL_BANKING_FEATURE_FLAGS,
} from "@/src/modules/payroll/lib/payroll-banking-flags";

function money(value: { toString(): string }): number {
  return Number(value.toString());
}

export type PayRunPaymentSummary = {
  prepared: boolean;
  paymentCount: number;
  readyCount: number;
  setupRequiredCount: number;
  notConfiguredCount: number;
  errorCount: number;
  includedInBatchCount: number;
  totalAllocatedLabel: string;
  /** Taken from pay and sent on, e.g. to a credit union; null when there is none. */
  sentOnLabel: string | null;
  statuses: Array<{ status: string; count: number }>;
};

export type PayRunPaymentBatchListItem = {
  id: string;
  batchNumber: string;
  status: string;
  adapterKind: string;
  profileName: string;
  isPlaceholder: boolean;
  detailCount: number;
  controlTotalLabel: string;
  fileName: string | null;
  hasDownload: boolean;
  preparedAt: string | null;
  approvedAt: string | null;
  generatedAt: string | null;
  people: DidStep[];
  viewHref: string;
  downloadHref: string | null;
  fcbWorksheetHref: string;
};

export type PayRunDisburseProgress = {
  hasBankWorksheet: boolean;
  hasMarkedSent: boolean;
  hasReconciled: boolean;
  /** Preferred batch for Mark sent / Reconcile deep links. */
  activeBatchId: string | null;
};

export type PayRunPaymentsPageData = {
  payRunId: string;
  runNumber: string;
  currency: string;
  status: PayRunLifecycleStatus;
  paymentSummary: PayRunPaymentSummary;
  disburse: PayRunDisburseProgress;
  batches: PayRunPaymentBatchListItem[];
  payments: Array<{
    id: string;
    employeeNumber: string;
    employeeName: string;
    paymentMethod: string;
    paymentStatus: string;
    netPayLabel: string;
    allocatedLabel: string;
    allocationCount: number;
    setupErrorMessage: string | null;
  }>;
  flags: {
    bankingEnabled: boolean;
    achExportEnabled: boolean;
    manualPaymentEnabled: boolean;
    paymentBatchApprovalRequired: boolean;
    achFileApprovalRequired: boolean;
    allowBatchSelfApproval: boolean;
  };
  exportProfiles: Array<{
    id: string;
    code: string;
    name: string;
    adapterKind: string;
    isDefault: boolean;
    isPlaceholder: boolean;
  }>;
};

export type AchPaymentBatchDetailData = {
  id: string;
  batchNumber: string;
  status: string;
  currencyCode: string;
  controlTotalLabel: string;
  payrollNetTotalLabel: string | null;
  detailCount: number;
  fileName: string | null;
  fileContentHash: string | null;
  hasDownload: boolean;
  downloadHref: string | null;
  fcbWorksheetHref: string;
  /** What the checks found, in plain words. The saved checks hold full account numbers, so they never leave the server. */
  checks: BankCheckResults | null;
  preparedByUserId: string | null;
  approvedByUserId: string | null;
  people: DidStep[];
  preparedAt: string | null;
  approvedAt: string | null;
  generatedAt: string | null;
  exportedAt: string | null;
  releasedAt: string | null;
  reconciledAt: string | null;
  profile: {
    id: string;
    code: string;
    name: string;
    adapterKind: string;
    isPlaceholder: boolean;
  };
  payRun: {
    id: string;
    runNumber: string;
  };
  details: Array<{
    id: string;
    sequence: number;
    employeeNumber: string;
    employeeName: string;
    bankName: string;
    accountNumberMasked: string;
    allocationKind: string;
    amountLabel: string;
    allocationId: string;
    allocationStatus: string;
    returnCode: string | null;
    returnReason: string | null;
    returnedAmountLabel: string | null;
    settledAt: string | null;
    resolutionNote: string | null;
    /** Set once it was resolved or replaced: nothing more to do. */
    isResolved: boolean;
  }>;
  canApprove: boolean;
  canGenerate: boolean;
  canCancel: boolean;
  canRelease: boolean;
  canReconcile: boolean;
  approvalBlockedReason: string | null;
  importFileDisabled: boolean;
  importDisabledReason: string | null;
};

export async function getPayRunPaymentFlags() {
  const [
    bankingEnabled,
    achExportEnabled,
    manualPaymentEnabled,
    paymentBatchApprovalRequired,
    achFileApprovalRequired,
    allowBatchSelfApproval,
  ] = await Promise.all([
    isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.PAYROLL_BANKING_ENABLED),
    isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.ACH_EXPORT_ENABLED),
    isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.MANUAL_PAYMENT_ENABLED),
    isPayrollBankingFeatureEnabled(
      PAYROLL_BANKING_FEATURE_FLAGS.PAYMENT_BATCH_APPROVAL_REQUIRED,
    ),
    isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.ACH_FILE_APPROVAL_REQUIRED),
    isPayrollBankingFeatureEnabled(
      PAYROLL_BANKING_FEATURE_FLAGS.ALLOW_BATCH_SELF_APPROVAL,
    ),
  ]);

  return {
    bankingEnabled,
    achExportEnabled,
    manualPaymentEnabled,
    paymentBatchApprovalRequired,
    achFileApprovalRequired,
    allowBatchSelfApproval,
  };
}

type BatchActors = {
  preparedByUserId: string | null;
  preparedAt: Date | null;
  approvedByUserId: string | null;
  approvedAt: Date | null;
  releasedByUserId: string | null;
  releasedAt: Date | null;
  reconciledByUserId: string | null;
  reconciledAt: Date | null;
};

function batchUserIds(batch: BatchActors) {
  return [batch.preparedByUserId, batch.approvedByUserId, batch.releasedByUserId, batch.reconciledByUserId];
}

function batchPeople(batch: BatchActors, names: ReadonlyMap<string, string>): DidStep[] {
  return didSteps(names, [
    { action: "Prepared", userId: batch.preparedByUserId, at: batch.preparedAt },
    { action: "Approved", userId: batch.approvedByUserId, at: batch.approvedAt },
    { action: "Marked sent", userId: batch.releasedByUserId, at: batch.releasedAt },
    { action: "Reconciled", userId: batch.reconciledByUserId, at: batch.reconciledAt },
  ]);
}

export async function getPayRunPaymentsPage(
  payRunId: string,
): Promise<PayRunPaymentsPageData | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return null;
  }

  const run = await prisma.payRun.findFirst({
    where: { id: payRunId, organizationId },
    include: {
      payrollPayments: {
        include: {
          allocations: { select: { id: true } },
          payslip: {
            select: { employeeNumber: true, employeeName: true },
          },
        },
        orderBy: [{ createdAt: "asc" }],
      },
      achPaymentBatches: {
        include: {
          bankExportProfile: {
            select: {
              name: true,
              adapterKind: true,
              isPlaceholder: true,
            },
          },
        },
        orderBy: [{ createdAt: "desc" }],
      },
    },
  });

  if (!run) {
    return null;
  }

  const [flags, exportProfiles, exportEvents] = await Promise.all([
    getPayRunPaymentFlags(),
    prisma.bankExportProfile.findMany({
      where: { organizationId: run.organizationId, isActive: true },
      orderBy: [{ isDefault: "desc" }, { code: "asc" }],
      select: {
        id: true,
        code: true,
        name: true,
        adapterKind: true,
        isDefault: true,
        isPlaceholder: true,
      },
    }),
    prisma.auditEvent.findMany({
      where: {
        moduleKey: "payroll",
        entityType: "PayRun",
        entityId: run.id,
        action: "EXPORT",
      },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: { newValues: true, createdAt: true },
    }),
  ]);

  const batchNames = await userNames(run.achPaymentBatches.flatMap(batchUserIds));

  const statusCounts = new Map<string, number>();
  for (const payment of run.payrollPayments) {
    statusCounts.set(
      payment.paymentStatus,
      (statusCounts.get(payment.paymentStatus) ?? 0) + 1,
    );
  }

  const totalAllocated = run.payrollPayments.reduce(
    (sum, row) => sum + money(row.allocatedAmount),
    0,
  );

  const sentOn = roundToCents(totalAllocated - run.payrollPayments.reduce((sum, row) => sum + money(row.netPay), 0));

  const hasBankExportAudit = exportEvents.some((event) => {
    if (
      !event.newValues ||
      typeof event.newValues !== "object" ||
      Array.isArray(event.newValues)
    ) {
      return false;
    }
    return (
      (event.newValues as Record<string, unknown>).exportKind === "BANK" &&
      countsAsBankWorksheet(
        isUncertainBankExport({ ...event, action: "EXPORT", entityType: "PayRun" }),
        run.status,
      )
    );
  });
  const hasWorksheetFromBatch = run.achPaymentBatches.some((batch) =>
    batchStatusCountsAsBankWorksheet(batch.status),
  );
  const hasMarkedSent = run.achPaymentBatches.some((batch) =>
    batchStatusCountsAsMarkedSent(batch.status),
  );
  const hasReconciled = run.achPaymentBatches.some(
    (batch) => batch.status === "RECONCILED",
  );
  // Prefer a batch that still needs mark-sent / reconcile; else latest.
  const activeBatch =
    run.achPaymentBatches.find(
      (batch) =>
        batch.status !== "CANCELLED" &&
        batch.status !== "RECONCILED" &&
        batch.status !== "INVALIDATED",
    ) ??
    run.achPaymentBatches.find((batch) => batch.status !== "CANCELLED") ??
    null;

  return {
    payRunId: run.id,
    runNumber: run.runNumber,
    currency: run.currency,
    status: run.status,
    paymentSummary: {
      prepared: run.payrollPayments.length > 0,
      paymentCount: run.payrollPayments.length,
      readyCount: statusCounts.get("READY") ?? 0,
      setupRequiredCount: statusCounts.get("PAYMENT_SETUP_REQUIRED") ?? 0,
      notConfiguredCount: statusCounts.get("NOT_CONFIGURED") ?? 0,
      errorCount: statusCounts.get("PAYMENT_SETUP_ERROR") ?? 0,
      includedInBatchCount: statusCounts.get("INCLUDED_IN_BATCH") ?? 0,
      totalAllocatedLabel: formatMoney(totalAllocated, {
        currency: run.currency,
      }),
      sentOnLabel: sentOn > 0 ? formatMoney(sentOn, { currency: run.currency }) : null,
      statuses: [...statusCounts.entries()].map(([status, count]) => ({
        status,
        count,
      })),
    },
    disburse: {
      hasBankWorksheet: hasBankExportAudit || hasWorksheetFromBatch,
      hasMarkedSent,
      hasReconciled,
      activeBatchId: activeBatch?.id ?? null,
    },
    batches: run.achPaymentBatches.map((batch) => ({
      id: batch.id,
      batchNumber: batch.batchNumber,
      status: batch.status,
      adapterKind: batch.bankExportProfile.adapterKind,
      profileName: batch.bankExportProfile.name,
      isPlaceholder: batch.bankExportProfile.isPlaceholder,
      detailCount: batch.detailCount,
      controlTotalLabel: formatMoney(money(batch.controlTotalAmount), {
        currency: batch.currencyCode,
      }),
      fileName: batch.fileName,
      hasDownload: canDownloadFile(batch),
      preparedAt: batch.preparedAt?.toISOString() ?? null,
      approvedAt: batch.approvedAt?.toISOString() ?? null,
      generatedAt: batch.generatedAt?.toISOString() ?? null,
      people: batchPeople(batch, batchNames),
      viewHref: `/payroll/runs/${run.id}/payments/${batch.id}`,
      downloadHref: canDownloadFile(batch)
        ? `/payroll/runs/${run.id}/payments/${batch.id}/download`
        : null,
      fcbWorksheetHref: `/payroll/runs/${run.id}/payments/${batch.id}/fcb-worksheet`,
    })),
    payments: run.payrollPayments.map((payment) => ({
      id: payment.id,
      employeeNumber: payment.payslip.employeeNumber,
      employeeName: payment.payslip.employeeName,
      paymentMethod: payment.paymentMethod,
      paymentStatus: payment.paymentStatus,
      netPayLabel: formatMoney(money(payment.netPay), {
        currency: payment.currencyCode,
      }),
      allocatedLabel: formatMoney(money(payment.allocatedAmount), {
        currency: payment.currencyCode,
      }),
      allocationCount: payment.allocations.length,
      setupErrorMessage: payment.setupErrorMessage,
    })),
    flags,
    exportProfiles,
  };
}

/** A cancelled file must not reach the bank, so it is no longer offered. */
function canDownloadFile(batch: { fileStorageKey: string | null; status: string }): boolean {
  return Boolean(batch.fileStorageKey) && batch.status !== "CANCELLED";
}

export async function getAchPaymentBatchDetail(
  payRunId: string,
  batchId: string,
  actorUserId: string | null,
): Promise<AchPaymentBatchDetailData | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return null;
  }
  const batch = await prisma.achPaymentBatch.findFirst({
    where: { id: batchId, payRunId, payRun: { organizationId } },
    include: {
      bankExportProfile: true,
      payRun: { select: { id: true, runNumber: true } },
      details: {
        orderBy: [{ sequence: "asc" }],
        include: {
          payrollPaymentAllocation: {
            select: {
              id: true,
              status: true,
              returnCode: true,
              returnReason: true,
              returnedAmount: true,
              settledAt: true,
              resolutionNote: true,
              resolvedAt: true,
            },
          },
        },
      },
    },
  });

  if (!batch) {
    return null;
  }

  const flags = await getPayRunPaymentFlags();
  const isManual =
    batch.bankExportProfile.adapterKind === "MANUAL_REGISTER" ||
    batch.bankExportProfile.adapterKind === "FIRST_CITIZENS_MANUAL_WORKSHEET";
  const approvalRequired =
    !isManual &&
    (flags.paymentBatchApprovalRequired || flags.achFileApprovalRequired);
  const selfApprovalBlocked =
    approvalRequired &&
    Boolean(actorUserId) &&
    batch.preparedByUserId === actorUserId &&
    !flags.allowBatchSelfApproval;

  const canApprove =
    Boolean(actorUserId) &&
    (batch.status === "PENDING_APPROVAL" ||
      batch.status === "READY_FOR_APPROVAL" ||
      (batch.status === "DRAFT" && approvalRequired)) &&
    !selfApprovalBlocked;

  const canGenerate =
    batch.status === "APPROVED" ||
    batch.status === "GENERATED" ||
    batch.status === "READY_FOR_APPROVAL" ||
    (batch.status === "DRAFT" && (!approvalRequired || isManual));

  const canCancel = !["CANCELLED", "RELEASED", "RECONCILED"].includes(
    batch.status,
  );
  const canRelease =
    batch.status === "EXPORTED" ||
    batch.status === "GENERATED" ||
    (isManual &&
      (batch.status === "DRAFT" ||
        batch.status === "APPROVED" ||
        batch.status === "READY_FOR_APPROVAL" ||
        batch.status === "PENDING_APPROVAL"));
  const canReconcile =
    batch.status === "RELEASED" || batch.status === "EXPORTED";

  return {
    id: batch.id,
    batchNumber: batch.batchNumber,
    status: batch.status,
    currencyCode: batch.currencyCode,
    controlTotalLabel: formatMoney(money(batch.controlTotalAmount), {
      currency: batch.currencyCode,
    }),
    payrollNetTotalLabel:
      batch.payrollNetTotal != null
        ? formatMoney(money(batch.payrollNetTotal), {
            currency: batch.currencyCode,
          })
        : null,
    detailCount: batch.detailCount,
    fileName: batch.fileName,
    fileContentHash: batch.fileContentHash,
    hasDownload: canDownloadFile(batch),
    downloadHref: canDownloadFile(batch)
      ? `/payroll/runs/${payRunId}/payments/${batch.id}/download`
      : null,
    fcbWorksheetHref: `/payroll/runs/${payRunId}/payments/${batch.id}/fcb-worksheet`,
    checks: describeBankChecks(batch.validationSummaryJson, (amount) => formatMoney(amount, { currency: batch.currencyCode })),
    preparedByUserId: batch.preparedByUserId,
    approvedByUserId: batch.approvedByUserId,
    people: batchPeople(batch, await userNames(batchUserIds(batch))),
    preparedAt: batch.preparedAt?.toISOString() ?? null,
    approvedAt: batch.approvedAt?.toISOString() ?? null,
    generatedAt: batch.generatedAt?.toISOString() ?? null,
    exportedAt: batch.exportedAt?.toISOString() ?? null,
    releasedAt: batch.releasedAt?.toISOString() ?? null,
    reconciledAt: batch.reconciledAt?.toISOString() ?? null,
    profile: {
      id: batch.bankExportProfile.id,
      code: batch.bankExportProfile.code,
      name: batch.bankExportProfile.name,
      adapterKind: batch.bankExportProfile.adapterKind,
      isPlaceholder: batch.bankExportProfile.isPlaceholder,
    },
    payRun: {
      id: batch.payRun.id,
      runNumber: batch.payRun.runNumber,
    },
    details: batch.details.map((detail) => ({
      id: detail.id,
      sequence: detail.sequence,
      employeeNumber: detail.employeeNumber,
      employeeName: detail.employeeName,
      bankName: detail.bankName,
      accountNumberMasked: detail.accountNumberMasked,
      allocationKind: detail.allocationKind,
      amountLabel: formatMoney(money(detail.amount), {
        currency: detail.currencyCode,
      }),
      allocationId: detail.payrollPaymentAllocation.id,
      allocationStatus: detail.payrollPaymentAllocation.status,
      returnCode: detail.payrollPaymentAllocation.returnCode,
      returnReason: detail.payrollPaymentAllocation.returnReason,
      returnedAmountLabel:
        detail.payrollPaymentAllocation.returnedAmount != null
          ? formatMoney(money(detail.payrollPaymentAllocation.returnedAmount), {
              currency: detail.currencyCode,
            })
          : null,
      settledAt:
        detail.payrollPaymentAllocation.settledAt?.toISOString() ?? null,
      resolutionNote: detail.payrollPaymentAllocation.resolutionNote,
      isResolved: detail.payrollPaymentAllocation.resolvedAt != null,
    })),
    canApprove,
    canGenerate,
    canCancel,
    canRelease,
    canReconcile,
    approvalBlockedReason: selfApprovalBlocked
      ? "You prepared this payment batch, so someone else must approve it."
      : null,
    importFileDisabled: false,
    importDisabledReason: null,
  };
}

/** Compact summary for pay-run detail header + close gates. */
export async function getPayRunPaymentStatusSummary(payRunId: string): Promise<{
  prepared: boolean;
  paymentCount: number;
  readyCount: number;
  batchCount: number;
  latestBatchStatus: string | null;
  /** True when any batch is RELEASED/RECONCILED (worksheet or ACH sent). */
  hasMarkedSent: boolean;
} | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return null;
  }

  const run = await prisma.payRun.findFirst({
    where: { id: payRunId, organizationId },
    select: {
      id: true,
      payrollPayments: { select: { paymentStatus: true } },
      achPaymentBatches: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { status: true },
      },
    },
  });

  if (!run) {
    return null;
  }

  const sentBatchCount = await prisma.achPaymentBatch.count({
    where: {
      payRunId,
      status: { in: ["RELEASED", "RECONCILED"] },
    },
  });

  return {
    prepared: run.payrollPayments.length > 0,
    paymentCount: run.payrollPayments.length,
    readyCount: run.payrollPayments.filter(
      (row) =>
        row.paymentStatus === "READY" ||
        row.paymentStatus === "INCLUDED_IN_BATCH",
    ).length,
    batchCount: await prisma.achPaymentBatch.count({ where: { payRunId } }),
    latestBatchStatus: run.achPaymentBatches[0]?.status ?? null,
    hasMarkedSent: sentBatchCount > 0,
  };
}
