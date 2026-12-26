import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { Prisma as PrismaNamespace } from "@/generated/prisma/client";

import {
  applyRecurringItemsForPeriod,
  computeBalanceAfterPost,
  type RecurringItemInput,
} from "@/src/modules/payroll/lib/recurring-payroll-items";

import { parseLoanChoices } from "@/src/modules/payroll/lib/final-pay";

type DecimalLike = { toString(): string };

function toNumber(value: DecimalLike | number | null | undefined): number | null {
  if (value == null) {
    return null;
  }
  return Number(value.toString());
}

type DbClient = PrismaClient | Prisma.TransactionClient;

/**
 * Load employee recurring assignments for payslip assembly / post decrement.
 */
export async function loadEmployeeRecurringItems(
  client: DbClient,
  employeeId: string,
): Promise<RecurringItemInput[]> {
  const byEmployee = await loadEmployeesRecurringItems(client, [employeeId]);
  return byEmployee.get(employeeId) ?? [];
}

/** Batch of {@link loadEmployeeRecurringItems}: one query, keyed by employeeId. */
export async function loadEmployeesRecurringItems(
  client: DbClient,
  employeeIds: string[],
): Promise<Map<string, RecurringItemInput[]>> {
  const result = new Map<string, RecurringItemInput[]>();
  for (const employeeId of employeeIds) {
    result.set(employeeId, []);
  }
  if (employeeIds.length === 0) {
    return result;
  }

  const rows = await client.employeePayrollRecurringItem.findMany({
    where: { employeeId: { in: employeeIds } },
    select: {
      employeeId: true,
      id: true,
      amount: true,
      remainingBalance: true,
      startDate: true,
      endDate: true,
      isActive: true,
      // An approved final pay may take all of a loan, or none of it.
      employee: {
        select: {
          finalPays: {
            where: { status: "APPROVED", offboardingCase: { status: { not: "CANCELLED" }, lastWorkingDate: { not: null } } },
            select: { loanChoices: true, offboardingCase: { select: { lastWorkingDate: true } } },
          },
        },
      },
      definition: {
        select: {
          id: true,
          code: true,
          name: true,
          kind: true,
          category: true,
          isTaxable: true,
          isActive: true,
        },
      },
    },
    orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
  });

  for (const row of rows) {
    const finalPay = row.employee?.finalPays?.[0];
    const loan = finalPay ? parseLoanChoices(finalPay.loanChoices).find((choice) => choice.itemId === row.id) : undefined;
    result.get(row.employeeId)?.push({
      ...(loan ? { finalPay: { choice: loan.choice, lastDay: finalPay!.offboardingCase.lastWorkingDate!.toISOString().slice(0, 10) } } : {}),
      id: row.id,
      amount: Number(row.amount.toString()),
      remainingBalance: toNumber(row.remainingBalance),
      startDate: row.startDate,
      endDate: row.endDate,
      isActive: row.isActive,
      definition: {
        id: row.definition.id,
        code: row.definition.code,
        name: row.definition.name,
        kind: row.definition.kind,
        category: row.definition.category,
        isTaxable: row.definition.isTaxable,
        isActive: row.definition.isActive,
      },
    });
  }
  return result;
}

/**
 * Decrement remainingBalance for balance-tracked recurring items that applied
 * to these employees in a posted pay run. Deactivates when balance hits zero.
 * The caller passes each person once per period, to avoid double-decrement.
 */
export async function decrementRecurringBalancesForPayRun(
  transaction: Prisma.TransactionClient,
  input: {
    employeeIds: string[];
    periodStart: Date;
    periodEnd: Date;
    /**
     * What each recurring item actually took, by person, when Pay rules
     * limited deductions on their payslip. Items absent here take the
     * planned amount.
     */
    takenByEmployee?: Map<string, Record<string, number>>;
  },
): Promise<{ updatedCount: number; taken: Array<{ itemId: string; amount: number }> }> {
  if (input.employeeIds.length === 0) {
    return { updatedCount: 0, taken: [] };
  }

  let updatedCount = 0;
  const recorded: Array<{ itemId: string; amount: number }> = [];

  const itemsByEmployee = await loadEmployeesRecurringItems(transaction, input.employeeIds);
  for (const employeeId of input.employeeIds) {
    const items = itemsByEmployee.get(employeeId) ?? [];
    const applied = applyRecurringItemsForPeriod(
      items,
      input.periodStart,
      input.periodEnd,
    );

    const taken = input.takenByEmployee?.get(employeeId);
    for (const line of applied) {
      const source = items.find((item) => item.id === line.recurringItemId);
      if (!source || source.remainingBalance == null) {
        continue;
      }

      const amount =
        line.kind === "DEDUCTION" && taken != null && Object.hasOwn(taken, line.recurringItemId)
          ? taken[line.recurringItemId]!
          : line.amount;
      if (amount <= 0) {
        continue;
      }
      const next = computeBalanceAfterPost(source.remainingBalance, amount);
      if (!next) {
        continue;
      }

      await transaction.employeePayrollRecurringItem.update({
        where: { id: line.recurringItemId },
        data: {
          remainingBalance: new PrismaNamespace.Decimal(next.remainingBalance),
          isActive: next.isActive,
        },
      });
      updatedCount += 1;
      recorded.push({ itemId: line.recurringItemId, amount: next.appliedAmount });
    }
  }

  return { updatedCount, taken: recorded };
}
