import { loadSupplyFacts } from "@/src/modules/consumables/data/supply-lifecycle-facts";
import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { collectFacts, type FactProvider, type RequirementFact } from "@/src/core/lifecycle/requirements";
import type { LifecycleSubject } from "@/src/core/lifecycle/subject";
import { todayIsoDate } from "@/src/lib/today";
import { loadAssetFacts } from "@/src/modules/assets/data/asset-lifecycle-facts";
import {
  loadAccessFacts,
  loadDocumentFacts,
  loadEmploymentFacts,
  loadLeaveFacts,
  loadPlacementFacts,
  loadProbationFacts,
} from "@/src/modules/hr/data/hr-lifecycle-facts";
import { loadHandoverFacts } from "@/src/modules/hr/services/exit-handover";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { loadPayrollFacts } from "@/src/modules/payroll/data/payroll-lifecycle-facts";
import { loadPolicyFacts } from "@/src/modules/signoff/data/policy-lifecycle-facts";

/** Every module that has a say. A new one joins by adding a line here. */
const PROVIDERS: FactProvider<LifecycleSubject>[] = [
  { area: "EMPLOYMENT", label: "Employment contract", load: loadEmploymentFacts },
  { area: "PLACEMENT", label: "Department and position", load: loadPlacementFacts },
  { area: "LEAVE", label: "Leave approval", load: loadLeaveFacts },
  { area: "AUTHORITY", label: "Approvals and responsibilities", load: loadHandoverFacts },
  { area: "PAYROLL", label: "Payroll", load: loadPayrollFacts },
  { area: "ASSETS", label: "Equipment", load: loadAssetFacts },
  { area: "ASSETS", label: "Starter supplies", load: loadSupplyFacts },
  { area: "ACCESS", label: "Login", load: loadAccessFacts },
  { area: "DOCUMENTS", label: "Required documents", load: loadDocumentFacts },
  { area: "POLICIES", label: "Policies", load: loadPolicyFacts },
  { area: "PROBATION", label: "Probation", load: loadProbationFacts },
];

/**
 * Where one person stands across every module, worked out now. Needs no
 * onboarding case. Null when they are not staff of this organisation; the
 * caller checks who may look.
 */
export async function loadEmployeeReadiness(
  organizationId: string,
  employeeId: string,
): Promise<{ leaving: boolean; facts: RequirementFact[] } | null> {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId, AND: staffOnlyEmployeeWhere() },
    select: {
      offboardingCases: { where: { status: { in: ["OPEN", "CLEARED"] } }, select: { id: true }, take: 1 },
    },
  });
  if (!employee) return null;
  const leaving = employee.offboardingCases.length > 0;
  const facts = await collectFacts(
    PROVIDERS,
    { organizationId, employeeId, today: todayIsoDate(), leaving },
    (area, error) => console.error(`[lifecycle] ${area} could not report for employee ${employeeId}:`, error),
  );
  return { leaving, facts };
}

/** The same, once per page. Use the uncached one after a change. */
export const getEmployeeReadiness = cache(loadEmployeeReadiness);
