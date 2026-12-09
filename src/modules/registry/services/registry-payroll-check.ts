import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { APPROVED_STATUSES } from "@/src/modules/registry/lib/registry-rules";

type Db = Prisma.TransactionClient | typeof prisma;

export type RegistryApprovalGap = {
  employeeId: string;
  employeeName: string;
  componentName: string;
  recurringItemId: string;
};

/** Reference statuses that no longer authorise anything. */
const DEAD_STATUSES = ["CANCELLED", "VOIDED", "SUPERSEDED", "LAPSED", "DRAFT", "RESERVED"];

/**
 * Optional payroll check (Settings → Payroll → pay items: "Needs an approved
 * Registry reference"). For every included employee on the run, each active
 * recurring item of such a pay item during the period needs an approved,
 * live reference linked to that recurring item or to the pay run itself.
 *
 * Returns the gaps; empty when nothing is flagged (the usual case), so runs
 * without flagged pay items are not affected at all.
 */
export async function findRegistryApprovalGaps(
  db: Db,
  input: { organizationId: string; payRunId: string; employeeIds: string[]; periodStart: Date; periodEnd: Date },
): Promise<RegistryApprovalGap[]> {
  if (input.employeeIds.length === 0) return [];
  const flagged = await db.payrollComponentDefinition.findMany({
    where: { organizationId: input.organizationId, requiresRegistryApproval: true },
    select: { id: true },
  });
  if (flagged.length === 0) return [];
  const items = await db.employeePayrollRecurringItem.findMany({
    where: {
      organizationId: input.organizationId,
      employeeId: { in: input.employeeIds },
      definitionId: { in: flagged.map((row) => row.id) },
      isActive: true,
      startDate: { lte: input.periodEnd },
      OR: [{ endDate: null }, { endDate: { gte: input.periodStart } }],
    },
    select: {
      id: true,
      employeeId: true,
      definition: { select: { name: true } },
      employee: { select: { firstName: true, lastName: true, preferredName: true } },
    },
  });
  if (items.length === 0) return [];
  const approvedLinks = await db.registryLink.findMany({
    where: {
      organizationId: input.organizationId,
      removedAt: null,
      OR: [
        { targetType: "PAY_RUN", targetId: input.payRunId },
        { targetType: "PAYROLL_RECURRING_ITEM", targetId: { in: items.map((item) => item.id) } },
      ],
      record: {
        deletedAt: null,
        approvalStatus: { in: [...APPROVED_STATUSES] },
        issuanceStatus: { notIn: DEAD_STATUSES },
      },
    },
    select: { targetType: true, targetId: true },
  });
  const runApproved = approvedLinks.some((link) => link.targetType === "PAY_RUN");
  if (runApproved) return [];
  const approvedItems = new Set(approvedLinks.map((link) => link.targetId));
  return items
    .filter((item) => !approvedItems.has(item.id))
    .map((item) => ({
      employeeId: item.employeeId,
      employeeName: `${item.employee.preferredName?.trim() || item.employee.firstName} ${item.employee.lastName}`.trim(),
      componentName: item.definition.name,
      recurringItemId: item.id,
    }));
}

/** One readable line for the approval error. */
export function describeRegistryApprovalGaps(gaps: RegistryApprovalGap[]): string {
  const shown = gaps.slice(0, 5).map((gap) => `${gap.employeeName} (${gap.componentName})`);
  const more = gaps.length > shown.length ? ` and ${gaps.length - shown.length} more` : "";
  return `These pay items need an approved Registry reference before the run can be approved: ${shown.join(", ")}${more}. Link an approved reference to the recurring pay item, or one covering the whole run to this pay run.`;
}
