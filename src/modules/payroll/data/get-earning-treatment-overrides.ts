import { userNames } from "@/src/lib/user-names";
import { decidedAction, didSteps, type DidStep } from "@/src/lib/who-did-what";
import { prisma } from "@/lib/prisma";
import {
  isTaxableFromTreatment,
} from "@/src/modules/payroll/lib/earning-treatment";

export type EarningTreatmentOverrideRow = {
  id: string;
  componentDefinitionId: string;
  componentCode: string;
  componentName: string;
  defaultTaxTreatment: string;
  taxTreatment: string;
  includeInProjectedEarnings: boolean;
  reason: string;
  supportingReference: string | null;
  status: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  enteredByUserId: string;
  approvedByUserId: string | null;
  people: DidStep[];
  updatedAt: string;
};

export async function listEarningTreatmentOverrides(
  employeeId: string,
): Promise<EarningTreatmentOverrideRow[]> {
  const rows = await prisma.employeeEarningTreatmentOverride.findMany({
    where: { employeeId },
    orderBy: [{ createdAt: "desc" }],
    include: {
      componentDefinition: {
        select: { id: true, code: true, name: true, taxTreatment: true },
      },
    },
  });

  const names = await userNames(rows.flatMap((row) => [row.enteredByUserId, row.approvedByUserId]));

  return rows.map((row) => ({
    id: row.id,
    componentDefinitionId: row.componentDefinitionId,
    componentCode: row.componentDefinition.code,
    componentName: row.componentDefinition.name,
    defaultTaxTreatment: row.componentDefinition.taxTreatment,
    taxTreatment: row.taxTreatment,
    includeInProjectedEarnings: row.includeInProjectedEarnings,
    reason: row.reason,
    supportingReference: row.supportingReference,
    status: row.status,
    effectiveFrom: row.effectiveFrom.toISOString().slice(0, 10),
    effectiveTo: row.effectiveTo
      ? row.effectiveTo.toISOString().slice(0, 10)
      : null,
    enteredByUserId: row.enteredByUserId,
    approvedByUserId: row.approvedByUserId,
    people: didSteps(names, [
      { action: "Entered", userId: row.enteredByUserId, at: row.createdAt },
      { action: decidedAction(row.status), userId: row.approvedByUserId, at: row.approvedAt },
    ]),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

export type ApprovedEarningTreatmentOverride = {
  taxTreatment: "TAXABLE_EMPLOYMENT" | "NON_TAXABLE" | "NIS_ONLY" | "PAYE_EXEMPT";
  includeInProjectedEarnings: boolean;
  isTaxable: boolean;
};

/** Approved overrides effective for a period end date, keyed by component id. */
export async function getApprovedEarningTreatmentOverridesForPeriod(
  employeeId: string,
  periodEnd: Date,
): Promise<Map<string, ApprovedEarningTreatmentOverride>> {
  const byEmployee = await getApprovedEarningTreatmentOverridesForPeriodBatch(
    [employeeId],
    periodEnd,
  );
  return byEmployee.get(employeeId) ?? new Map();
}

/**
 * Batch of {@link getApprovedEarningTreatmentOverridesForPeriod}: one query,
 * every requested employee gets a (possibly empty) map.
 */
export async function getApprovedEarningTreatmentOverridesForPeriodBatch(
  employeeIds: string[],
  periodEnd: Date,
): Promise<Map<string, Map<string, ApprovedEarningTreatmentOverride>>> {
  const result = new Map<string, Map<string, ApprovedEarningTreatmentOverride>>();
  for (const employeeId of employeeIds) {
    result.set(employeeId, new Map());
  }
  if (employeeIds.length === 0) {
    return result;
  }

  const rows = await prisma.employeeEarningTreatmentOverride.findMany({
    where: {
      employeeId: { in: employeeIds },
      status: "APPROVED",
      effectiveFrom: { lte: periodEnd },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: periodEnd } }],
    },
    orderBy: [{ effectiveFrom: "asc" }, { createdAt: "asc" }],
    select: {
      employeeId: true,
      componentDefinitionId: true,
      taxTreatment: true,
      includeInProjectedEarnings: true,
    },
  });

  for (const row of rows) {
    const map = result.get(row.employeeId);
    if (!map) {
      continue;
    }
    const taxTreatment = row.taxTreatment as ApprovedEarningTreatmentOverride["taxTreatment"];
    map.set(row.componentDefinitionId, {
      taxTreatment,
      includeInProjectedEarnings: row.includeInProjectedEarnings,
      isTaxable: isTaxableFromTreatment(taxTreatment),
    });
  }
  return result;
}
