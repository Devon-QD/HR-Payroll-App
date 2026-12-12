import { userNames } from "@/src/lib/user-names";
import { decidedAction, didSteps } from "@/src/lib/who-did-what";
import { prisma } from "@/lib/prisma";
import { toStatutoryAsOfKey } from "@/src/modules/payroll/lib/statutory-as-of";

export type StatutoryOverrideAmounts = {
  id: string;
  payeAmount: number | null;
  nisEmployeeAmount: number | null;
  nisEmployerAmount: number | null;
  nisClassZAmount: number | null;
  healthSurchargeAmount: number | null;
  reason: string;
  status: string;
};

/** Approved override for an employee period (applied in payslip assembly). */
export async function getApprovedStatutoryOverrideForPeriod(input: {
  employeeId: string;
  periodEnd: Date | string;
}): Promise<StatutoryOverrideAmounts | null> {
  const map = await getApprovedStatutoryOverridesForPeriodBatch({
    employeeIds: [input.employeeId],
    periodEnd: input.periodEnd,
  });
  return map.get(input.employeeId) ?? null;
}

/** Latest approved override per employee for one period end (one query). */
export async function getApprovedStatutoryOverridesForPeriodBatch(input: {
  employeeIds: string[];
  periodEnd: Date | string;
}): Promise<Map<string, StatutoryOverrideAmounts>> {
  const result = new Map<string, StatutoryOverrideAmounts>();
  if (input.employeeIds.length === 0) {
    return result;
  }

  const periodEndKey = toStatutoryAsOfKey(input.periodEnd);
  const periodEnd = new Date(`${periodEndKey}T00:00:00.000Z`);

  const rows = await prisma.employeePayrollStatutoryOverride.findMany({
    where: {
      employeeId: { in: input.employeeIds },
      periodEnd,
      status: { in: ["APPROVED", "APPLIED"] },
    },
    orderBy: { updatedAt: "desc" },
  });

  for (const row of rows) {
    if (!result.has(row.employeeId)) {
      result.set(row.employeeId, toStatutoryOverrideAmounts(row));
    }
  }
  return result;
}

function toStatutoryOverrideAmounts(row: {
  id: string;
  payeAmount: { toString(): string } | null;
  nisEmployeeAmount: { toString(): string } | null;
  nisEmployerAmount: { toString(): string } | null;
  nisClassZAmount: { toString(): string } | null;
  healthSurchargeAmount: { toString(): string } | null;
  reason: string;
  status: string;
}): StatutoryOverrideAmounts {
  return {
    id: row.id,
    payeAmount:
      row.payeAmount != null ? Number(row.payeAmount.toString()) : null,
    nisEmployeeAmount:
      row.nisEmployeeAmount != null
        ? Number(row.nisEmployeeAmount.toString())
        : null,
    nisEmployerAmount:
      row.nisEmployerAmount != null
        ? Number(row.nisEmployerAmount.toString())
        : null,
    nisClassZAmount:
      row.nisClassZAmount != null
        ? Number(row.nisClassZAmount.toString())
        : null,
    healthSurchargeAmount:
      row.healthSurchargeAmount != null
        ? Number(row.healthSurchargeAmount.toString())
        : null,
    reason: row.reason,
    status: row.status,
  };
}

/**
 * Nobody can approve their own request, so the same person on both sides means
 * the app filled this in itself (an approved projection or a carried-forward
 * amount) after that person's change.
 */
export function overrideSteps(row: {
  status: string;
  requestedByUserId: string;
  approvedByUserId: string | null;
  approvedAt: Date | null;
}) {
  if (row.requestedByUserId === row.approvedByUserId) {
    return [{ action: "Filled in by the app after a change", userId: row.approvedByUserId, at: row.approvedAt }];
  }
  return [
    // No date on the request: a repeat request reuses the row.
    { action: "Requested", userId: row.requestedByUserId },
    { action: decidedAction(row.status), userId: row.approvedByUserId, at: row.approvedAt },
  ];
}

export async function listEmployeeStatutoryOverrides(
  employeeId: string,
  taxYear: number,
) {
  const rows = await prisma.employeePayrollStatutoryOverride.findMany({
    where: { employeeId, taxYear },
    orderBy: [{ periodEnd: "desc" }, { createdAt: "desc" }],
  });
  const names = await userNames(rows.flatMap((row) => [row.requestedByUserId, row.approvedByUserId]));

  return rows.map((row) => ({
    id: row.id,
    taxYear: row.taxYear,
    periodEnd: row.periodEnd.toISOString().slice(0, 10),
    payeAmount: row.payeAmount?.toString() ?? null,
    nisEmployeeAmount: row.nisEmployeeAmount?.toString() ?? null,
    nisEmployerAmount: row.nisEmployerAmount?.toString() ?? null,
    nisClassZAmount: row.nisClassZAmount?.toString() ?? null,
    healthSurchargeAmount: row.healthSurchargeAmount?.toString() ?? null,
    reason: row.reason,
    applyScope: row.applyScope,
    status: row.status,
    requestedByUserId: row.requestedByUserId,
    approvedByUserId: row.approvedByUserId,
    people: didSteps(names, overrideSteps(row)),
    approvedAt: row.approvedAt?.toISOString() ?? null,
    rejectedReason: row.rejectedReason,
    updatedAt: row.updatedAt.toISOString(),
  }));
}
