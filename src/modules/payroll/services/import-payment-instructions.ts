import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import {
  previewPaymentInstructionImport,
  rowsFromDelimitedMatrix,
  type PaymentInstructionImportMode,
  type PaymentInstructionImportPreview,
} from "@/src/modules/payroll/lib/payment-instruction-import";
import { accountNumberLastFour } from "@/src/modules/payroll/lib/employee-bank-account-adapter";
import {
  announcePayrollBankChanges,
  NOBODY_TO_APPROVE,
  otherBankChangeApprovers,
  requestPayrollBankChange,
  type RequestedBankChange,
} from "@/src/modules/payroll/services/payroll-bank-change";
import { decryptAccountNumber } from "@/src/modules/payroll/lib/bank-account-crypto";

export type PaymentInstructionImportCommitSummary = {
  /** Rows waiting for another payroll person: first accounts, and changes. */
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  errors: string[];
};

function parseDelimited(text: string): string[][] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  return lines.map((line) => {
    const cells: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]!;
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
        continue;
      }
      if (ch === "," && !inQuotes) {
        cells.push(current);
        current = "";
        continue;
      }
      current += ch;
    }
    cells.push(current);
    return cells;
  });
}

export function previewPaymentInstructionsFromCsv(input: {
  csvText: string;
  mode: PaymentInstructionImportMode;
  knownEmployeeNumbers: ReadonlySet<string>;
  existingActiveKeys: ReadonlySet<string>;
}):
  | { ok: true; preview: PaymentInstructionImportPreview }
  | { ok: false; error: string } {
  const matrix = parseDelimited(input.csvText);
  const mapped = rowsFromDelimitedMatrix(matrix);
  if (!mapped.headersOk) {
    return {
      ok: false,
      error: `Missing required columns: ${mapped.missing.join(", ")}`,
    };
  }
  const preview = previewPaymentInstructionImport({
    rows: mapped.rows,
    mode: input.mode,
    knownEmployeeNumbers: input.knownEmployeeNumbers,
    existingActiveKeys: input.existingActiveKeys,
  });
  return { ok: true, preview };
}

export async function loadPaymentInstructionImportContext(
  organizationId: string,
): Promise<{
  knownEmployeeNumbers: Set<string>;
  existingActiveKeys: Set<string>;
  employeesByNumber: Map<
    string,
    { id: string; employeeNumber: string; firstName: string; lastName: string }
  >;
}> {
  const employees = await prisma.employee.findMany({
    where: { organizationId },
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      bankAccounts: {
        where: { isActive: true },
        select: { accountNumber: true, accountNumberLastFour: true },
      },
    },
  });

  const knownEmployeeNumbers = new Set(employees.map((row) => row.employeeNumber));
  const employeesByNumber = new Map(
    employees.map((row) => [row.employeeNumber, row]),
  );
  const existingActiveKeys = new Set<string>();

  for (const employee of employees) {
    for (const account of employee.bankAccounts) {
      const plain = decryptAccountNumber(account.accountNumber);
      const digits = (plain ?? account.accountNumberLastFour ?? "").replace(
        /\D/g,
        "",
      );
      existingActiveKeys.add(`${employee.employeeNumber}|${digits}`);
    }
  }

  return { knownEmployeeNumbers, existingActiveKeys, employeesByNumber };
}

/**
 * Commit an import. The server parses and validates the CSV again here, so
 * nothing the browser sends back after the preview is trusted. Nothing on file
 * changes here: each person's accounts wait in Bank changes until another
 * payroll person approves them. UPDATE_EXPLICIT may replace accounts on file.
 */
export async function commitPaymentInstructionImport(input: {
  organizationId: string;
  actorUserId: string;
  mode: PaymentInstructionImportMode;
  csvText: string;
  audit?: AuditRequestMetadata;
}): Promise<PaymentInstructionImportCommitSummary> {
  const summary: PaymentInstructionImportCommitSummary = {
    created: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    errors: [],
  };

  const context = await loadPaymentInstructionImportContext(input.organizationId);
  const checked = previewPaymentInstructionsFromCsv({
    csvText: input.csvText,
    mode: input.mode,
    knownEmployeeNumbers: context.knownEmployeeNumbers,
    existingActiveKeys: context.existingActiveKeys,
  });
  if (!checked.ok) {
    return { ...summary, failed: 1, errors: [checked.error] };
  }
  const preview = checked.preview;
  if (!preview.ok) {
    return {
      ...summary,
      failed: preview.summary.errorRows,
      errors: ["Import has blocking errors — fix them and preview again."],
    };
  }

  const institutions = await prisma.financialInstitution.findMany({
    where: { isActive: true, isSelectableForEmployees: true },
    select: { id: true, displayName: true, shortName: true, legalName: true },
  });
  const requests: RequestedBankChange[] = [];

  // Group valid rows by employee — each employee gets a replace of their import rows.
  const byEmployee = new Map<
    string,
    NonNullable<(typeof preview.parsed)[number]>[]
  >();
  for (const row of preview.parsed) {
    if (!row) {
      summary.failed += 1;
      continue;
    }
    const list = byEmployee.get(row.employeeNumber) ?? [];
    list.push(row);
    byEmployee.set(row.employeeNumber, list);
  }

  for (const [employeeNumber, rows] of byEmployee) {
    const employee = context.employeesByNumber.get(employeeNumber);
    if (!employee) {
      summary.failed += rows.length;
      summary.errors.push(`Employee ${employeeNumber} not found at commit.`);
      continue;
    }

    const hadActive = [...context.existingActiveKeys].some((key) =>
      key.startsWith(`${employeeNumber}|`),
    );
    if (hadActive && input.mode === "CREATE_ONLY") {
      summary.skipped += rows.length;
      summary.errors.push(
        `Skipped ${employeeNumber}: active instructions exist (CREATE_ONLY).`,
      );
      continue;
    }

    const resolveFi = (name: string) => {
      const normalized = name.trim().toLowerCase();
      return (
        institutions.find(
          (fi) =>
            fi.displayName.toLowerCase() === normalized ||
            fi.shortName.toLowerCase() === normalized ||
            fi.legalName.toLowerCase() === normalized,
        ) ?? null
      );
    };

    try {
      if (!(await otherBankChangeApprovers(input.organizationId, input.actorUserId, employee.id)).length) {
        throw new Error(NOBODY_TO_APPROVE);
      }
      const request = await prisma.$transaction((tx) =>
        requestPayrollBankChange(tx, {
          organizationId: input.organizationId,
          employee,
          actorUserId: input.actorUserId,
          source: "IMPORT",
          note: "From an import file",
          audit: input.audit,
          accounts: rows.map((row, index) => {
            const fi = resolveFi(row.financialInstitution);
            const isPrimary =
              row.allocationMethod === "REMAINING" ||
              rows.length === 1 ||
              (rows.filter((r) => r.allocationMethod === "REMAINING").length === 0 &&
                index === 0);
            return {
              financialInstitutionId: fi?.id ?? null,
              bankName: fi?.displayName ?? row.financialInstitution,
              branchName: row.branchTransit,
              branchCode: row.branchTransit,
              routingNumber: row.routingNumber,
              accountNumber: row.accountNumber,
              accountName: row.accountHolderName,
              accountType: row.accountType,
              amount:
                row.allocationMethod === "FIXED" ? row.allocationValue : null,
              percentage:
                row.allocationMethod === "PERCENTAGE"
                  ? row.allocationValue
                  : null,
              isPrimary,
              effectiveFrom: row.effectiveFrom,
              effectiveTo: row.effectiveTo,
            };
          }),
        }),
      );
      requests.push(request);

      if (hadActive) {
        summary.updated += rows.length;
      } else {
        summary.created += rows.length;
      }
    } catch (error) {
      summary.failed += rows.length;
      summary.errors.push(
        `Employee ${employeeNumber}: ${
          error instanceof Error ? error.message : "Import failed"
        }`,
      );
    }
  }

  await announcePayrollBankChanges({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    requests,
  });

  await recordAuditEvent(prisma, {
    userId: input.actorUserId,
    organizationId: input.organizationId,
    moduleKey: "payroll",
    action: "IMPORT_PAYMENT_INSTRUCTIONS",
    entityType: "EmployeeBankAccount",
    entityId: input.organizationId,
    description: `Sent imported payment instructions for approval (${input.mode}): new ${summary.created}, changed ${summary.updated}, skipped ${summary.skipped}, failed ${summary.failed}.`,
    newValues: {
      mode: input.mode,
      created: summary.created,
      updated: summary.updated,
      skipped: summary.skipped,
      failed: summary.failed,
      // Never include account numbers in audit payloads.
      sampleLastFours: preview.parsed
        .filter(Boolean)
        .slice(0, 5)
        .map((row) => accountNumberLastFour(row!.accountNumber)),
    },
    ipAddress: input.audit?.ipAddress,
    userAgent: input.audit?.userAgent,
    clientHostName: input.audit?.clientHostName,
  });

  return summary;
}
