import { createHash } from "node:crypto";
import { humanizeEnum } from "@/src/lib/format";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  ConcurrentChangeError,
  concurrencyAwareErrorMessage,
  isUniqueConstraintError,
  lockAdvisoryXact,
} from "@/src/lib/db-concurrency";
import {
  deleteStoredFile,
  resolveStoredFileAbsolutePath,
  safeStoredFileName,
  UPLOADS_ROOT,
} from "@/src/lib/stored-file";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { resolveActorOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  resolveBankExportAdapter,
  type BankExportDetailLine,
} from "@/src/modules/payroll/lib/bank-export-adapter";
import {
  BANK_ACCOUNT_DECRYPT_ERROR,
  decryptAccountNumber,
  isEncryptedAccountNumber,
} from "@/src/modules/payroll/lib/bank-account-crypto";
import { isPaidOutsideBank, paidOutsideBankBlocker } from "@/src/modules/payroll/lib/payment-method";
import { sumMoney } from "@/src/modules/payroll/lib/money";
import { isPaidByHand } from "@/src/modules/payroll/lib/pay-run-disburse-flow";
import { isPayRunPosted } from "@/src/modules/payroll/lib/pay-run-lifecycle";
import {
  isPayrollBankingFeatureEnabled,
  PAYROLL_BANKING_FEATURE_FLAGS,
  requiresVerifiedBankAccounts,
} from "@/src/modules/payroll/lib/payroll-banking-flags";

const ACH_STORAGE_PREFIX = "ach-exports";

export type AchBatchServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

function money(value: { toString(): string }): number {
  return Number(value.toString());
}


async function nextBatchNumber(
  client: Prisma.TransactionClient,
  organizationId: string,
  payRunId: string,
): Promise<string> {
  const count = await client.achPaymentBatch.count({
    where: { organizationId, payRunId },
  });
  const run = await client.payRun.findUnique({
    where: { id: payRunId },
    select: { runNumber: true },
  });
  const seq = String(count + 1).padStart(3, "0");
  return `ACH-${run?.runNumber ?? payRunId.slice(0, 8)}-${seq}`;
}

/** A batch by id, only in the organisation of the person acting. */
async function ownBatch(input: { batchId: string; actorUserId: string }) {
  const organizationId = await resolveActorOrganizationId({ actorUserId: input.actorUserId });
  return { id: input.batchId, organizationId: organizationId ?? "" };
}

function batchChangedMessage(batchNumber: string): string {
  return `Batch ${batchNumber} was just updated by someone else. Refresh to see its current status.`;
}

async function storeAchExportFile(input: {
  batchId: string;
  fileName: string;
  content: string;
}): Promise<{ storageKey: string; contentHash: string }> {
  const safeName = safeStoredFileName(input.fileName);
  const storageKey = path.posix.join(
    ACH_STORAGE_PREFIX,
    input.batchId,
    `${Date.now()}-${safeName}`,
  );
  const absolutePath = resolveStoredFileAbsolutePath(
    storageKey,
    ACH_STORAGE_PREFIX,
  );
  await mkdir(path.dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, input.content, "utf8");
  const contentHash = createHash("sha256")
    .update(input.content, "utf8")
    .digest("hex");
  return { storageKey, contentHash };
}

export function resolveAchExportAbsolutePath(storageKey: string): string {
  return resolveStoredFileAbsolutePath(storageKey, ACH_STORAGE_PREFIX);
}

export async function deleteAchExportFile(storageKey: string): Promise<void> {
  return deleteStoredFile(storageKey, resolveAchExportAbsolutePath);
}

/** Everyone is paid in cash or by cheque, or every payment is in a batch already. */
export const NO_BANK_PAYMENTS_READY =
  "No bank payments are ready. People paid in cash or by cheque are not sent to the bank.";
/** Nothing is left to put in a new batch. */
export const ALL_PAYMENTS_IN_A_BATCH = "All ready payments are already in a payment batch.";

export async function createAchPaymentBatch(input: {
  payRunId: string;
  actorUserId: string;
  bankExportProfileId?: string | null;
  /** When ACH is disabled, create a MANUAL_REGISTER batch instead. */
  preferManualRegister?: boolean;
  audit?: AuditRequestMetadata;
}): Promise<
  AchBatchServiceResult<{
    batchId: string;
    batchNumber: string;
    status: string;
    detailCount: number;
    controlTotalAmount: number;
    adapterKind: string;
  }>
> {
  const achEnabled = await isPayrollBankingFeatureEnabled(
    PAYROLL_BANKING_FEATURE_FLAGS.ACH_EXPORT_ENABLED,
  );
  const approvalRequired = await isPayrollBankingFeatureEnabled(
    PAYROLL_BANKING_FEATURE_FLAGS.PAYMENT_BATCH_APPROVAL_REQUIRED,
  );

  if (!achEnabled && !input.preferManualRegister) {
    return {
      ok: false,
      error:
        "The bank salary file is switched off. Pay with the Excel file instead, or switch the file on in Payroll settings.",
    };
  }

  const organizationId = await resolveActorOrganizationId({
    actorUserId: input.actorUserId,
  });
  if (!organizationId) {
    return { ok: false, error: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const run = await prisma.payRun.findFirst({
    where: { id: input.payRunId, organizationId },
    include: {
      payrollPeriod: { select: { periodEnd: true, periodKey: true, name: true } },
      payrollPayments: {
        where: { paymentStatus: { in: ["READY", "INCLUDED_IN_BATCH"] } },
        include: {
          allocations: {
            where: { status: { in: ["READY", "PENDING"] } },
            orderBy: [{ sequence: "asc" }],
            include: {
              employeeBankAccount: {
                select: {
                  routingNumber: true,
                  accountType: true,
                  bankName: true,
                  accountHolderName: true,
                  settlementMethod: true,
                  financialInstitution: {
                    select: { displayName: true, routingCode: true },
                  },
                },
              },
            },
          },
          payslip: {
            select: { employeeNumber: true, employeeName: true, paymentMethod: true },
          },
        },
      },
    },
  });

  if (!run || !isPayRunPosted(run.status)) {
    return { ok: false, error: "We couldn't find this pay run, or it hasn't been posted yet. Refresh the page and try again." };
  }

  if (run.payrollPayments.length === 0) {
    return {
      ok: false,
      error: "Prepare payments before creating a payment batch.",
    };
  }

  const [allowZeroNet, allowNegativeNet, requireVerified] = await Promise.all([
    isPayrollBankingFeatureEnabled(
      PAYROLL_BANKING_FEATURE_FLAGS.ALLOW_ZERO_NET_PAY_EXPORT,
    ),
    isPayrollBankingFeatureEnabled(
      PAYROLL_BANKING_FEATURE_FLAGS.ALLOW_NEGATIVE_NET_PAY_EXPORT,
    ),
    requiresVerifiedBankAccounts(),
  ]);

  const eligiblePayments = run.payrollPayments.filter((payment) => {
    // Also covers payments prepared before cash and cheque were told apart.
    if (isPaidOutsideBank(payment.payslip.paymentMethod)) {
      return false;
    }
    const net = Number(payment.netPay.toString());
    if (net < 0) {
      return allowNegativeNet;
    }
    if (net === 0) {
      return allowZeroNet;
    }
    return true;
  });

  if (requireVerified) {
    const accountIds = [
      ...new Set(
        eligiblePayments.flatMap((payment) =>
          payment.allocations
            .filter(
              (row) => row.employeeBankAccount?.settlementMethod !== "MANUAL",
            )
            .map((row) => row.employeeBankAccountId)
            .filter((id): id is string => id != null),
        ),
      ),
    ];
    if (accountIds.length > 0) {
      const unverifiedCount = await prisma.employeeBankAccount.count({
        where: {
          id: { in: accountIds },
          isVerified: false,
          settlementMethod: { not: "MANUAL" },
        },
      });
      if (unverifiedCount > 0) {
        return {
          ok: false,
          error:
            "Some of these payments go to bank accounts nobody has checked yet. Check those accounts first, then try again.",
        };
      }
    }
  }

  const manualBanks = await prisma.employeeBankAccount.findMany({
    where: {
      organizationId: run.organizationId,
      employeeId: {
        in: [...new Set(eligiblePayments.map((payment) => payment.employeeId))],
      },
      isActive: true,
      archivedAt: null,
      settlementMethod: "MANUAL",
    },
    select: { employeeId: true, bankName: true },
  });
  const manualBanksByEmployee = new Map<string, Set<string>>();
  for (const account of manualBanks) {
    const set = manualBanksByEmployee.get(account.employeeId) ?? new Set();
    set.add(account.bankName.trim().toLowerCase());
    manualBanksByEmployee.set(account.employeeId, set);
  }
  const { isOutsideAchSettlement } = await import(
    "@/src/modules/payroll/lib/ach-employee-fields"
  );

  const readyAllocations = eligiblePayments.flatMap((payment) =>
    payment.allocations
      .filter((row) => {
        if (Number(row.amount.toString()) <= 0) {
          return false;
        }
        // Keep MANUAL / outside-ACH lines out of the bank file even when the
        // payment snapshot failed to link employeeBankAccountId.
        return !isOutsideAchSettlement({
          linkedSettlementMethod:
            row.employeeBankAccount?.settlementMethod ?? null,
          bankName: row.bankName,
          manualBankNames: manualBanksByEmployee.get(payment.employeeId),
        });
      })
      .map((allocation) => ({
        payment,
        allocation,
      })),
  );

  if (readyAllocations.length === 0) {
    return {
      ok: false,
      error: NO_BANK_PAYMENTS_READY,
    };
  }

  const alreadyBatched = await prisma.achPaymentBatchDetail.findMany({
    where: {
      payrollPaymentAllocationId: {
        in: readyAllocations.map(({ allocation }) => allocation.id),
      },
      achPaymentBatch: { status: { not: "CANCELLED" } },
    },
    select: { payrollPaymentAllocationId: true },
  });
  const batchedIds = new Set(
    alreadyBatched.map((row) => row.payrollPaymentAllocationId),
  );
  const available = readyAllocations.filter(
    ({ allocation }) => !batchedIds.has(allocation.id),
  );

  if (available.length === 0) {
    return {
      ok: false,
      error: ALL_PAYMENTS_IN_A_BATCH,
    };
  }

  const preferManual = input.preferManualRegister === true || !achEnabled;
  const profile =
    input.bankExportProfileId != null
      ? await prisma.bankExportProfile.findFirst({
          where: {
            id: input.bankExportProfileId,
            organizationId: run.organizationId,
            isActive: true,
          },
        })
      : preferManual
        ? await prisma.bankExportProfile.findFirst({
            where: {
              organizationId: run.organizationId,
              isActive: true,
              adapterKind: {
                in: ["MANUAL_REGISTER", "FIRST_CITIZENS_MANUAL_WORKSHEET"],
              },
            },
            orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
          })
        : // Prefer NACHA type-6 import file, then worksheet / generic CSV.
          ((await prisma.bankExportProfile.findFirst({
            where: {
              organizationId: run.organizationId,
              isActive: true,
              OR: [
                { code: "FCB_IMPORT" },
                { adapterKind: "FIRST_CITIZENS_IMPORT" },
              ],
            },
            orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
          })) ??
            (await prisma.bankExportProfile.findFirst({
              where: {
                organizationId: run.organizationId,
                isActive: true,
                adapterKind: {
                  in: [
                    "FIRST_CITIZENS_MANUAL_WORKSHEET",
                    "GENERIC_CSV",
                  ],
                },
              },
              orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
            })));

  if (!profile) {
    return {
      ok: false,
      error:
        "No bank file layout is set up. Add one in Payroll settings, under export profiles.",
    };
  }

  const manualSafeKinds = new Set([
    "MANUAL_REGISTER",
    "FIRST_CITIZENS_MANUAL_WORKSHEET",
  ]);
  if (!achEnabled && !manualSafeKinds.has(profile.adapterKind)) {
    return {
      ok: false,
      error:
        "ACH export is disabled — only MANUAL_REGISTER or First Citizens manual worksheet profiles can be used.",
    };
  }

  // ACH batch total = ACH allocation lines only (MANUAL settlement is paid outside
  // the bank file and must not create a TOTAL_MISMATCH).
  const controlTotalAmount = sumMoney(
    ...available.map((row) => money(row.allocation.amount)),
  );
  const payrollDisbursementTotal = controlTotalAmount;
  // Full prepared allocations for payments in this batch (incl. MANUAL) — used
  // only to advise when FIXED secondaries sit outside Phase-1 netPay.
  const fullPreparedAllocationTotal = sumMoney(
    ...[
      ...new Map(
        available.map(({ payment }) => [
          payment.id,
          money(payment.allocatedAmount),
        ]),
      ).values(),
    ],
  );
  const payslipNetTotal = sumMoney(
    ...[
      ...new Map(
        available.map(({ payment }) => [payment.id, money(payment.netPay)]),
      ).values(),
    ],
  );
  const fcbModule = await import(
    "@/src/modules/payroll/lib/first-citizens-export"
  );
  const fcbConfig =
    profile.adapterKind === "FIRST_CITIZENS_MANUAL_WORKSHEET" ||
    profile.adapterKind === "FIRST_CITIZENS_IMPORT"
      ? fcbModule.parseFirstCitizensConfiguration(profile.configurationJson)
      : null;
  const fcbHeader = fcbConfig
    ? fcbModule.resolveFirstCitizensBatchHeader(fcbConfig, {
        periodName: run.payrollPeriod.name,
        periodKey: run.payrollPeriod.periodKey,
        periodEnd: run.payrollPeriod.periodEnd,
      })
    : null;
  const { resolveFirstCitizensAbaNumber, resolveFirstCitizensPaymentType } =
    await import("@/src/modules/payroll/lib/payment-instructions");
  const { buildPaymentReadinessSummary } = await import(
    "@/src/modules/payroll/lib/payment-readiness"
  );

  const fcbIssues: Array<{
    severity: "blocking" | "warning";
    code: string;
    message: string;
    employeeNumber?: string | null;
  }> = [];
  let invalidBankOrAccountTypeCount = 0;

  if (fcbConfig) {
    const isNachaImport = profile.adapterKind === "FIRST_CITIZENS_IMPORT";
    if (isNachaImport) {
      // FCB_TT_LEGACY_NACHA_NO_HEADER_V1 uses FCB_ACH_SALARY_YYYYMMDD.txt —
      // Company ACH ID is optional (legacy FCB_Payroll_{id}_* filenames only).
      // importFileDisabled was the old "Default Transactions unconfirmed" kill
      // switch; legacy no-header export is gated by ACH feature settings instead.
    } else if (!fcbConfig.balanceAccountMasked?.trim()) {
      fcbIssues.push({
        severity: "blocking",
        code: "FCB_BALANCE_ACCOUNT",
        message:
          "First Citizens export profile is missing Balance Account (masked label, e.g. xxx5620 - TTD).",
      });
    }
    if (
      !fcbHeader?.globalAddenda?.trim() ||
      !fcbHeader.entryDescription?.trim()
    ) {
      fcbIssues.push({
        severity: "blocking",
        code: "FCB_HEADER",
        message:
          "First Citizens Global Addenda and Entry Description are required on the export profile.",
      });
    }

    for (const { payment, allocation } of available) {
      const bank = allocation.employeeBankAccount;
      const individualName =
        allocation.beneficiaryName?.trim() ||
        bank?.accountHolderName?.trim() ||
        payment.payslip.employeeName;
      const aba = resolveFirstCitizensAbaNumber({
        routingNumber: bank?.routingNumber,
        routingCode: bank?.financialInstitution?.routingCode,
        institutionDisplayName: bank?.financialInstitution?.displayName,
        bankName: allocation.bankName,
      });
      const paymentType = resolveFirstCitizensPaymentType({
        accountType: bank?.accountType ?? allocation.accountType,
      });
      const abaOk = isNachaImport
        ? Boolean(fcbModule.normalizeNachaAbaNumber(aba))
        : Boolean(aba);
      if (!individualName.trim() || !abaOk || !paymentType) {
        invalidBankOrAccountTypeCount += 1;
        fcbIssues.push({
          severity: "blocking",
          code: "FCB_ROW",
          employeeNumber: payment.payslip.employeeNumber,
          message: isNachaImport
            ? `Employee ${payment.payslip.employeeNumber} needs Individual Name, a 9-digit ABA/routing number, and Savings/Chequing type.`
            : `Employee ${payment.payslip.employeeNumber} is missing ACH fields (Individual Name, ABA/institution, or Savings/Chequing type).`,
        });
      }
    }
  }

  const readiness = buildPaymentReadinessSummary({
    payRunReference: run.runNumber,
    effectivePaymentDate: run.payrollPeriod.periodEnd
      .toISOString()
      .slice(0, 10),
    periodEnd: run.payrollPeriod.periodEnd.toISOString().slice(0, 10),
    employeeCount: new Set(available.map(({ payment }) => payment.employeeId))
      .size,
    paymentEntryCount: available.length,
    payrollNetTotal: payrollDisbursementTotal,
    achBatchTotal: controlTotalAmount,
    invalidBankOrAccountTypeCount,
    issues: [
      ...(Math.abs(fullPreparedAllocationTotal - payslipNetTotal) > 0.009
        ? [
            {
              severity: "warning" as const,
              code: "PHASE1_NET_VS_DISBURSEMENT",
              message: `Payslip net total ${payslipNetTotal.toFixed(2)} differs from disbursement allocation total ${fullPreparedAllocationTotal.toFixed(2)} (expected when FIXED bank lines are Phase-1 deductions).`,
            },
          ]
        : []),
      ...(Math.abs(fullPreparedAllocationTotal - controlTotalAmount) > 0.009
        ? [
            {
              severity: "warning" as const,
              code: "MANUAL_OUTSIDE_ACH",
              message: `Manual settlement lines totaling ${(
                fullPreparedAllocationTotal - controlTotalAmount
              ).toFixed(
                2,
              )} are paid outside ACH and are left out of this bank file.`,
            },
          ]
        : []),
      ...fcbIssues,
    ],
  });

  if (fcbConfig && !readiness.readyForApproval) {
    return {
      ok: false,
      error: readiness.issues
        .filter((issue) => issue.severity === "blocking")
        .map((issue) => issue.message)
        .join(" "),
    };
  }

  // Legacy no-header V1 is the production export path. Profile.importFileDisabled
  // remains available as an emergency kill switch for Default Transactions only —
  // it must not block FCB_ACH_SALARY_* generation once ACH export is enabled.

  const initialStatus = !readiness.readyForApproval
    ? "VALIDATION_FAILED"
    : approvalRequired &&
        profile.adapterKind !== "MANUAL_REGISTER" &&
        profile.adapterKind !== "FIRST_CITIZENS_MANUAL_WORKSHEET"
      ? "PENDING_APPROVAL"
      : "READY_FOR_APPROVAL";
  const now = new Date();

  let batch;
  try {
    batch = await prisma.$transaction(async (tx) => {
      // One batch creation per run at a time: re-check allocations under the
      // lock so two officers cannot put the same payments in two bank files.
      await lockAdvisoryXact(tx, "ach-batch-create", run.id);
      const raced = await tx.achPaymentBatchDetail.count({
        where: {
          payrollPaymentAllocationId: {
            in: available.map(({ allocation }) => allocation.id),
          },
          achPaymentBatch: { status: { not: "CANCELLED" } },
        },
      });
      if (raced > 0) {
        throw new ConcurrentChangeError(
          "Someone else just created a payment batch for these allocations. Refresh to see it.",
        );
      }
      const batchNumber = await nextBatchNumber(tx, run.organizationId, run.id);

      const created = await tx.achPaymentBatch.create({
        data: {
          organizationId: run.organizationId,
          payRunId: run.id,
          bankExportProfileId: profile.id,
          batchNumber,
          status: initialStatus,
          currencyCode: run.currency,
          controlTotalAmount: new Prisma.Decimal(controlTotalAmount.toFixed(2)),
          payrollNetTotal: new Prisma.Decimal(payrollDisbursementTotal.toFixed(2)),
          detailCount: available.length,
          effectivePaymentDate: run.payrollPeriod.periodEnd,
          exportFormat:
            profile.adapterKind === "FIRST_CITIZENS_IMPORT"
              ? "FCB_TT_LEGACY_NACHA_NO_HEADER_V1"
              : null,
          achType: fcbConfig?.achType ?? "PPD",
          purposeCode: fcbHeader?.purposeCode ?? null,
          entryDescription: fcbHeader?.entryDescription ?? null,
          globalAddenda: fcbHeader?.globalAddenda ?? null,
          discretionaryData: fcbHeader?.discretionaryData ?? null,
          transactionType: fcbHeader?.transactionType ?? "Credit",
          validationSummaryJson: readiness,
          preparedByUserId: input.actorUserId,
          preparedAt: now,
          details: {
            create: available.map(({ payment, allocation }, index) => {
              const bank = allocation.employeeBankAccount;
              const aba = resolveFirstCitizensAbaNumber({
                routingNumber: bank?.routingNumber,
                routingCode: bank?.financialInstitution?.routingCode,
                institutionDisplayName: bank?.financialInstitution?.displayName,
                bankName: allocation.bankName,
              });
              const paymentType =
                resolveFirstCitizensPaymentType({
                  accountType: bank?.accountType ?? allocation.accountType,
                }) ?? "";
              return {
                payrollPaymentAllocationId: allocation.id,
                sequence: index + 1,
                amount: allocation.amount,
                currencyCode: allocation.currencyCode,
                employeeNumber: payment.payslip.employeeNumber,
                employeeName: payment.payslip.employeeName,
                individualId: payment.payslip.employeeNumber,
                bankName: allocation.bankName,
                abaNumber: aba,
                accountNumberMasked: allocation.accountNumberMasked,
                paymentType,
                purposeCode: fcbHeader?.purposeCode ?? null,
                addenda: fcbHeader?.globalAddenda ?? null,
                allocationKind: allocation.allocationKind,
              };
            }),
          },
        },
      });

      await tx.payrollPaymentAllocation.updateMany({
        where: { id: { in: available.map(({ allocation }) => allocation.id) } },
        data: { status: "INCLUDED_IN_BATCH" },
      });

      await tx.payrollPayment.updateMany({
        where: {
          id: { in: [...new Set(available.map(({ payment }) => payment.id))] },
        },
        data: { paymentStatus: "INCLUDED_IN_BATCH" },
      });

      return created;
    });
  } catch (error) {
    if (error instanceof ConcurrentChangeError || isUniqueConstraintError(error)) {
      return {
        ok: false,
        error: concurrencyAwareErrorMessage(
          error,
          "Could not create the payment batch.",
        ),
      };
    }
    throw error;
  }

  await recordAuditEvent(prisma, {
    userId: input.actorUserId,
    organizationId: run.organizationId,
    moduleKey: "payroll",
    action: "CREATE_PAYMENT_BATCH",
    entityType: "AchPaymentBatch",
    entityId: batch.id,
    description: `Created payment batch ${batch.batchNumber} (${available.length} details, ${controlTotalAmount.toFixed(2)} ${run.currency}).`,
    newValues: {
      batchNumber: batch.batchNumber,
      status: batch.status,
      adapterKind: profile.adapterKind,
      detailCount: available.length,
      controlTotalAmount,
    },
    ipAddress: input.audit?.ipAddress,
    userAgent: input.audit?.userAgent,
    clientHostName: input.audit?.clientHostName,
  });

  return {
    ok: true,
    data: {
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      status: batch.status,
      detailCount: available.length,
      controlTotalAmount,
      adapterKind: profile.adapterKind,
    },
  };
}

export async function approveAchPaymentBatch(input: {
  batchId: string;
  actorUserId: string;
  audit?: AuditRequestMetadata;
}): Promise<AchBatchServiceResult<{ batchId: string; status: string }>> {
  const approvalRequired =
    (await isPayrollBankingFeatureEnabled(
      PAYROLL_BANKING_FEATURE_FLAGS.PAYMENT_BATCH_APPROVAL_REQUIRED,
    )) ||
    (await isPayrollBankingFeatureEnabled(
      PAYROLL_BANKING_FEATURE_FLAGS.ACH_FILE_APPROVAL_REQUIRED,
    ));

  const batch = await prisma.achPaymentBatch.findFirst({
    where: await ownBatch(input),
  });

  if (!batch) {
    return { ok: false, error: "We couldn't find this payment batch. It may have been deleted — refresh the page." };
  }

  if (batch.status === "VALIDATION_FAILED") {
    return {
      ok: false,
      error:
        "Batch failed validation and cannot be approved. Cancel and regenerate after fixing payment instructions.",
    };
  }

  if (batch.status !== "PENDING_APPROVAL" && batch.status !== "DRAFT" && batch.status !== "READY_FOR_APPROVAL") {
    return {
      ok: false,
      error: `Payment batch ${batch.batchNumber} is ${humanizeEnum(batch.status).toLowerCase()}, so it can't be approved now. Refresh the page to see its latest status.`,
    };
  }

  if (approvalRequired && batch.preparedByUserId === input.actorUserId) {
    const allowSelf = await isPayrollBankingFeatureEnabled(
      PAYROLL_BANKING_FEATURE_FLAGS.ALLOW_BATCH_SELF_APPROVAL,
    );
    if (!allowSelf) {
      return {
        ok: false,
        error:
          "You prepared this payment batch, so someone else must approve it.",
      };
    }
  }

  const claimed = await prisma.achPaymentBatch.updateMany({
    where: { id: batch.id, status: batch.status },
    data: {
      status: "APPROVED",
      approvedByUserId: input.actorUserId,
      approvedAt: new Date(),
    },
  });
  if (claimed.count === 0) {
    return { ok: false, error: batchChangedMessage(batch.batchNumber) };
  }
  const updated = { id: batch.id, status: "APPROVED" as const };

  await recordAuditEvent(prisma, {
    userId: input.actorUserId,
    organizationId: batch.organizationId,
    moduleKey: "payroll",
    action: "APPROVE_PAYMENT_BATCH",
    entityType: "AchPaymentBatch",
    entityId: batch.id,
    description: `Approved payment batch ${batch.batchNumber}.`,
    oldValues: { status: batch.status },
    newValues: { status: updated.status },
    ipAddress: input.audit?.ipAddress,
    userAgent: input.audit?.userAgent,
    clientHostName: input.audit?.clientHostName,
  });

  return { ok: true, data: { batchId: updated.id, status: updated.status } };
}

export async function generateAchPaymentBatchFile(input: {
  batchId: string;
  actorUserId: string;
  runNumber: string;
  audit?: AuditRequestMetadata;
}): Promise<
  AchBatchServiceResult<{
    batchId: string;
    fileName: string;
    contentHash: string;
    controlTotalAmount: number;
    maskedPreview: string;
    status: string;
  }>
> {
  const achFileApprovalRequired = await isPayrollBankingFeatureEnabled(
    PAYROLL_BANKING_FEATURE_FLAGS.ACH_FILE_APPROVAL_REQUIRED,
  );
  const batchApprovalRequired = await isPayrollBankingFeatureEnabled(
    PAYROLL_BANKING_FEATURE_FLAGS.PAYMENT_BATCH_APPROVAL_REQUIRED,
  );

  const batch = await prisma.achPaymentBatch.findFirst({
    where: await ownBatch(input),
    include: {
      bankExportProfile: true,
      payRun: {
        select: {
          payrollPeriod: {
            select: { name: true, periodKey: true, periodEnd: true },
          },
        },
      },
      details: {
        orderBy: [{ sequence: "asc" }],
        include: {
          payrollPaymentAllocation: {
            select: {
              accountNumberEncrypted: true,
              accountType: true,
              beneficiaryName: true,
              branchCode: true,
              branchName: true,
              payrollPayment: { select: { payslip: { select: { paymentMethod: true } } } },
            },
          },
        },
      },
    },
  });

  if (!batch) {
    return { ok: false, error: "We couldn't find this payment batch. It may have been deleted — refresh the page." };
  }

  const isManual =
    batch.bankExportProfile.adapterKind === "MANUAL_REGISTER" ||
    batch.bankExportProfile.adapterKind === "FIRST_CITIZENS_MANUAL_WORKSHEET";
  const needsApproval = !isManual && (batchApprovalRequired || achFileApprovalRequired);

  if (needsApproval && batch.status !== "APPROVED") {
    return {
      ok: false,
      error:
        "This batch requires approval before generating an export file.",
    };
  }

  if (
    batch.status !== "DRAFT" &&
    batch.status !== "READY_FOR_APPROVAL" &&
    batch.status !== "APPROVED" &&
    batch.status !== "GENERATED" &&
    !(isManual && batch.status === "PENDING_APPROVAL")
  ) {
    return {
      ok: false,
      error: `The bank file can't be made while this batch is ${humanizeEnum(batch.status).toLowerCase()}. Approve the batch first.`,
    };
  }

  const outsideBank = paidOutsideBankBlocker(
    batch.details.map((detail) => ({
      employeeName: detail.employeeName,
      paymentMethod: detail.payrollPaymentAllocation.payrollPayment.payslip.paymentMethod,
    })),
  );
  if (outsideBank) {
    return { ok: false, error: outsideBank };
  }

  const {
    parseFirstCitizensConfiguration,
    normalizeFirstCitizensStoredHeader,
  } = await import("@/src/modules/payroll/lib/first-citizens-export");

  const fcbConfig = parseFirstCitizensConfiguration(
    batch.bankExportProfile.configurationJson,
  );
  const period = batch.payRun.payrollPeriod;
  const fcbHeader = normalizeFirstCitizensStoredHeader({
    globalAddenda: batch.globalAddenda,
    entryDescription: batch.entryDescription,
    discretionaryData: batch.discretionaryData,
    purposeCode: batch.purposeCode,
    transactionType: batch.transactionType,
    period: {
      periodName: period.name,
      periodKey: period.periodKey,
      periodEnd: period.periodEnd,
    },
  });
  const resolvedConfig = {
    ...fcbConfig,
    globalAddenda: fcbHeader.globalAddenda,
    entryDescription: fcbHeader.entryDescription,
    discretionaryData: fcbHeader.discretionaryData,
    defaultPurposeCode: fcbHeader.purposeCode,
    transactionType: fcbHeader.transactionType,
  };

  for (const detail of batch.details) {
    const stored = detail.payrollPaymentAllocation.accountNumberEncrypted;
    if (isEncryptedAccountNumber(stored) && !decryptAccountNumber(stored)) {
      return { ok: false, error: BANK_ACCOUNT_DECRYPT_ERROR };
    }
  }

  const details: BankExportDetailLine[] = batch.details.map((detail) => {
    const accountNumber = decryptAccountNumber(
      detail.payrollPaymentAllocation.accountNumberEncrypted,
    );
    return {
      sequence: detail.sequence,
      employeeNumber: detail.employeeNumber,
      employeeName: detail.employeeName,
      bankName: detail.bankName,
      accountNumber,
      accountNumberMasked: detail.accountNumberMasked,
      amount: money(detail.amount),
      currencyCode: detail.currencyCode,
      allocationKind: detail.allocationKind,
      beneficiaryName: detail.payrollPaymentAllocation.beneficiaryName,
      branchCode: detail.payrollPaymentAllocation.branchCode,
      branchName: detail.payrollPaymentAllocation.branchName,
      abaNumber: detail.abaNumber,
      accountType: detail.payrollPaymentAllocation.accountType,
      paymentType: detail.paymentType,
      purposeCode: detail.purposeCode ?? resolvedConfig.defaultPurposeCode,
      addenda: detail.addenda ?? resolvedConfig.globalAddenda,
    };
  });

  const adapter = resolveBankExportAdapter(batch.bankExportProfile.adapterKind);
  const validation = adapter.validate({
    batchNumber: batch.batchNumber,
    runNumber: input.runNumber,
    currencyCode: batch.currencyCode,
    details,
    configurationJson: resolvedConfig,
    effectivePaymentDate:
      batch.effectivePaymentDate ?? period.periodEnd ?? null,
  });

  if (!validation.ok) {
    return { ok: false, error: validation.errors.join(" ") };
  }

  const generated = adapter.generate({
    batchNumber: batch.batchNumber,
    runNumber: input.runNumber,
    currencyCode: batch.currencyCode,
    details,
    configurationJson: resolvedConfig,
    effectivePaymentDate:
      batch.effectivePaymentDate ?? period.periodEnd ?? null,
  });

  if (
    Math.abs(generated.controlTotalAmount - money(batch.controlTotalAmount)) >
    0.001
  ) {
    return {
      ok: false,
      error: `Control total mismatch: file ${generated.controlTotalAmount.toFixed(2)} vs batch ${money(batch.controlTotalAmount).toFixed(2)}.`,
    };
  }

  const previousStorageKey = batch.fileStorageKey;

  const stored = await storeAchExportFile({
    batchId: batch.id,
    fileName: generated.fileName,
    content: generated.content,
  });

  const updated = await prisma.$transaction(async (tx) => {
    // Somebody may have sent, cancelled or remade it since it was read.
    const claimed = await tx.achPaymentBatch.updateMany({
      where: { id: batch.id, status: batch.status, fileStorageKey: previousStorageKey },
      data: {
        status: "GENERATED",
        fileName: generated.fileName,
        fileStorageKey: stored.storageKey,
        fileContentHash: stored.contentHash,
        fileMimeType: generated.mimeType,
        generatedAt: new Date(),
        controlTotalAmount: new Prisma.Decimal(
          generated.controlTotalAmount.toFixed(2),
        ),
        detailCount: generated.detailCount,
      },
    });
    if (claimed.count === 0) {
      return null;
    }

    await tx.payrollPaymentAllocation.updateMany({
      where: {
        id: {
          in: batch.details.map((detail) => detail.payrollPaymentAllocationId),
        },
      },
      data: { status: "EXPORTED" },
    });

    return { id: batch.id, status: "GENERATED" as const };
  });
  if (!updated) {
    await deleteAchExportFile(stored.storageKey);
    return { ok: false, error: batchChangedMessage(batch.batchNumber) };
  }

  if (previousStorageKey && previousStorageKey !== stored.storageKey) {
    await deleteAchExportFile(previousStorageKey);
  }

  await recordAuditEvent(prisma, {
    userId: input.actorUserId,
    organizationId: batch.organizationId,
    moduleKey: "payroll",
    action: "GENERATE_PAYMENT_BATCH_FILE",
    entityType: "AchPaymentBatch",
    entityId: batch.id,
    description: `Generated export file for batch ${batch.batchNumber} (${generated.fileName}).`,
    newValues: {
      fileName: generated.fileName,
      contentHash: stored.contentHash,
      controlTotalAmount: generated.controlTotalAmount,
      detailCount: generated.detailCount,
    },
    ipAddress: input.audit?.ipAddress,
    userAgent: input.audit?.userAgent,
    clientHostName: input.audit?.clientHostName,
  });

  return {
    ok: true,
    data: {
      batchId: updated.id,
      fileName: generated.fileName,
      contentHash: stored.contentHash,
      controlTotalAmount: generated.controlTotalAmount,
      maskedPreview: generated.maskedPreview,
      status: updated.status,
    },
  };
}

/** Mark a generated batch as exported (download occurred). */
export async function markAchPaymentBatchExported(input: {
  batchId: string;
  actorUserId: string;
  audit?: AuditRequestMetadata;
}): Promise<void> {
  const batch = await prisma.achPaymentBatch.findFirst({
    where: await ownBatch(input),
  });
  if (!batch || batch.status !== "GENERATED") {
    return;
  }

  const claimed = await prisma.achPaymentBatch.updateMany({
    where: { id: batch.id, status: "GENERATED" },
    data: { status: "EXPORTED", exportedAt: new Date() },
  });
  if (claimed.count === 0) {
    return;
  }

  await recordAuditEvent(prisma, {
    userId: input.actorUserId,
    organizationId: batch.organizationId,
    moduleKey: "payroll",
    action: "EXPORT",
    entityType: "AchPaymentBatch",
    entityId: batch.id,
    description: `Downloaded payment batch file ${batch.batchNumber}.`,
    newValues: { exportKind: "ACH", fileName: batch.fileName },
    ipAddress: input.audit?.ipAddress,
    userAgent: input.audit?.userAgent,
    clientHostName: input.audit?.clientHostName,
  });
}

export async function cancelAchPaymentBatch(input: {
  batchId: string;
  actorUserId: string;
  reason?: string | null;
  audit?: AuditRequestMetadata;
}): Promise<AchBatchServiceResult<{ batchId: string; status: string }>> {
  const batch = await prisma.achPaymentBatch.findFirst({
    where: await ownBatch(input),
    include: { details: { select: { payrollPaymentAllocationId: true } } },
  });
  if (!batch) {
    return { ok: false, error: "We couldn't find this payment batch. It may have been deleted — refresh the page." };
  }
  if (
    batch.status === "CANCELLED" ||
    batch.status === "RELEASED" ||
    batch.status === "RECONCILED"
  ) {
    return {
      ok: false,
      error: `Payment batch ${batch.batchNumber} is ${humanizeEnum(batch.status).toLowerCase()}, so it can't be cancelled.`,
    };
  }

  const allocationIds = batch.details.map((d) => d.payrollPaymentAllocationId);
  const cancelled = await prisma.$transaction(async (tx) => {
    // Never over the top of "sent": those payments are already with the bank.
    const claimed = await tx.achPaymentBatch.updateMany({
      where: { id: batch.id, status: batch.status },
      data: {
        status: "CANCELLED",
        notes: input.reason
          ? [batch.notes, input.reason].filter(Boolean).join("\n")
          : batch.notes,
      },
    });
    if (claimed.count === 0) {
      return false;
    }
    if (allocationIds.length > 0) {
      await tx.payrollPaymentAllocation.updateMany({
        where: {
          id: { in: allocationIds },
          status: { in: ["INCLUDED_IN_BATCH", "EXPORTED"] },
        },
        data: { status: "READY" },
      });
    }
    return true;
  });
  if (!cancelled) {
    return { ok: false, error: batchChangedMessage(batch.batchNumber) };
  }

  await recordAuditEvent(prisma, {
    userId: input.actorUserId,
    organizationId: batch.organizationId,
    moduleKey: "payroll",
    action: "CANCEL_PAYMENT_BATCH",
    entityType: "AchPaymentBatch",
    entityId: batch.id,
    description: `Cancelled payment batch ${batch.batchNumber}.`,
    oldValues: { status: batch.status },
    newValues: { status: "CANCELLED", reason: input.reason ?? null },
    ipAddress: input.audit?.ipAddress,
    userAgent: input.audit?.userAgent,
    clientHostName: input.audit?.clientHostName,
  });

  return { ok: true, data: { batchId: batch.id, status: "CANCELLED" } };
}

/** Statuses that may advance to RELEASED ("mark sent"). */
function canMarkBatchSent(
  status: string,
  adapterKind: string,
): boolean {
  if (status === "EXPORTED" || status === "GENERATED") {
    return true;
  }
  // Worksheet / Excel path: operators confirm bank-portal entry without a
  // generated ACH/NACHA file.
  if (
    isPaidByHand(adapterKind) &&
    (status === "DRAFT" ||
      status === "APPROVED" ||
      status === "READY_FOR_APPROVAL" ||
      status === "PENDING_APPROVAL")
  ) {
    return true;
  }
  return false;
}

export async function markAchPaymentBatchReleased(input: {
  batchId: string;
  actorUserId: string;
  audit?: AuditRequestMetadata;
}): Promise<AchBatchServiceResult<{ batchId: string; status: string }>> {
  const batch = await prisma.achPaymentBatch.findFirst({
    where: await ownBatch(input),
    include: {
      bankExportProfile: { select: { adapterKind: true } },
    },
  });
  if (!batch) {
    return { ok: false, error: "We couldn't find this payment batch. It may have been deleted — refresh the page." };
  }
  if (
    !canMarkBatchSent(batch.status, batch.bankExportProfile.adapterKind)
  ) {
    return {
      ok: false,
      error: `Batch must be ready to mark sent (current: ${batch.status}). For ACH files, generate/export first; for worksheets, open the tracking batch after Excel entry.`,
    };
  }

  const claimed = await prisma.achPaymentBatch.updateMany({
    where: { id: batch.id, status: batch.status },
    data: {
      status: "RELEASED",
      releasedAt: new Date(),
      releasedByUserId: input.actorUserId,
    },
  });
  if (claimed.count === 0) {
    return { ok: false, error: batchChangedMessage(batch.batchNumber) };
  }
  const updated = { id: batch.id, status: "RELEASED" as const };

  await recordAuditEvent(prisma, {
    userId: input.actorUserId,
    organizationId: batch.organizationId,
    moduleKey: "payroll",
    action: "RELEASE_PAYMENT_BATCH",
    entityType: "AchPaymentBatch",
    entityId: batch.id,
    description: `Marked payment batch ${batch.batchNumber} as sent (bank portal confirmation).`,
    oldValues: { status: batch.status },
    newValues: { status: updated.status },
    ipAddress: input.audit?.ipAddress,
    userAgent: input.audit?.userAgent,
    clientHostName: input.audit?.clientHostName,
  });

  return { ok: true, data: { batchId: updated.id, status: updated.status } };
}

export async function markAchPaymentBatchReconciled(input: {
  batchId: string;
  actorUserId: string;
  audit?: AuditRequestMetadata;
}): Promise<AchBatchServiceResult<{ batchId: string; status: string }>> {
  const batch = await prisma.achPaymentBatch.findFirst({
    where: await ownBatch(input),
  });
  if (!batch) {
    return { ok: false, error: "We couldn't find this payment batch. It may have been deleted — refresh the page." };
  }
  if (batch.status !== "RELEASED" && batch.status !== "EXPORTED") {
    return {
      ok: false,
      error: `Batch must be released (or exported) before reconcile (current: ${batch.status}).`,
    };
  }

  const claimed = await prisma.achPaymentBatch.updateMany({
    where: { id: batch.id, status: batch.status },
    data: {
      status: "RECONCILED",
      reconciledAt: new Date(),
      reconciledByUserId: input.actorUserId,
    },
  });
  if (claimed.count === 0) {
    return { ok: false, error: batchChangedMessage(batch.batchNumber) };
  }
  const updated = { id: batch.id, status: "RECONCILED" as const };

  await recordAuditEvent(prisma, {
    userId: input.actorUserId,
    organizationId: batch.organizationId,
    moduleKey: "payroll",
    action: "RECONCILE_PAYMENT_BATCH",
    entityType: "AchPaymentBatch",
    entityId: batch.id,
    description: `Reconciled payment batch ${batch.batchNumber}.`,
    oldValues: { status: batch.status },
    newValues: { status: updated.status },
    ipAddress: input.audit?.ipAddress,
    userAgent: input.audit?.userAgent,
    clientHostName: input.audit?.clientHostName,
  });

  return { ok: true, data: { batchId: updated.id, status: updated.status } };
}

export { UPLOADS_ROOT };
