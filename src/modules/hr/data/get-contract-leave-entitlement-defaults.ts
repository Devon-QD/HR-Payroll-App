import { prisma } from "@/lib/prisma";
import { getProfileAssignments } from "@/src/modules/hr/data/get-leave-terms";
import type { ContractProfileAmounts } from "@/src/modules/hr/lib/profile-amount";
import { loadLeaveGrantRules } from "@/src/modules/hr/services/leave-grant-rules";
import { loadServiceFacts } from "@/src/modules/hr/services/leave-service";
import { loadOrganizationLeaveCounting } from "@/src/modules/hr/services/rolling-leave-cycles";

/** Leave type codes shown on the employment contract form. */
export const CONTRACT_LEAVE_ENTITLEMENT_CODES = ["VAC", "SICK"] as const;

export type ContractLeaveEntitlementCode =
  (typeof CONTRACT_LEAVE_ENTITLEMENT_CODES)[number];

export type ContractLeaveEntitlementDefault = {
  leaveTypeCode: ContractLeaveEntitlementCode;
  leaveTypeName: string;
  annualEntitlement: string;
  prorateFirstYear: boolean;
  /** How a part month counts (Leave year settings), so the preview matches the balance. */
  partMonths?: "WHOLE_MONTH" | "BY_DAYS";
};

/**
 * The leave types' own VAC / SICK rules for an employee, used to preview and
 * prefill contract leave day fields. Days from an employment profile are in
 * getContractProfileAmounts, because they depend on what is typed.
 */
export async function getContractLeaveEntitlementDefaults(
  employeeId: string,
): Promise<ContractLeaveEntitlementDefault[]> {
  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { organizationId: true, employmentType: true, hireDate: true },
  });
  if (!employee) return [];

  const leaveTypes = await prisma.leaveType.findMany({
    where: {
      organizationId: employee.organizationId,
      isActive: true,
      requiresBalance: true,
      code: { in: [...CONTRACT_LEAVE_ENTITLEMENT_CODES] },
    },
    select: { id: true, code: true, name: true },
    orderBy: { sortOrder: "asc" },
  });
  if (leaveTypes.length === 0) return [];

  const counting = await loadOrganizationLeaveCounting(prisma, employee.organizationId);
  const rules = await loadLeaveGrantRules(prisma, {
    ...employee,
    contractId: null,
    employeeId,
    leaveTypeIds: leaveTypes.map((type) => type.id),
    counting,
  });
  const now = new Date();
  return leaveTypes.flatMap((leaveType) => {
    // Without the profile: `existing` asks for the leave type's own rule.
    const rule = rules.ruleFor(leaveType.id, now, { profileAmountId: null });
    if (!rule) return [];
    return [
      {
        leaveTypeCode: leaveType.code as ContractLeaveEntitlementCode,
        leaveTypeName: leaveType.name,
        annualEntitlement: String(rule.annualEntitlement),
        prorateFirstYear: rule.prorateFirstYear,
        partMonths: counting.partMonths,
      },
    ];
  });
}

/** The person's profiles and their days a year, for the contract form. Null: no profile sets any. */
export async function getContractProfileAmounts(employeeId: string, exceptContractId?: string): Promise<ContractProfileAmounts | null> {
  const assignments = await getProfileAssignments(employeeId);
  if (!assignments.some((row) => row.versions.some((version) => (version.amounts ?? []).length > 0))) return null;
  const employee = await prisma.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { organizationId: true, hireDate: true } });
  const [leaveTypes, positions, counting] = await Promise.all([
    prisma.leaveType.findMany({
      where: { organizationId: employee.organizationId, isActive: true, requiresBalance: true },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
      select: { id: true, code: true, category: true },
    }),
    prisma.position.findMany({ where: { department: { organizationId: employee.organizationId }, jobClassificationId: { not: null } }, select: { id: true, jobClassificationId: true } }),
    loadOrganizationLeaveCounting(prisma, employee.organizationId),
  ]);
  return {
    assignments,
    leaveTypeIds: {
      VAC: leaveTypes.find((type) => type.code === "VAC")?.id ?? null,
      SICK: leaveTypes.find((type) => type.code === "SICK")?.id ?? null,
      PERSONAL: leaveTypes.find((type) => type.category === "PERSONAL")?.id ?? null,
    },
    service: (await loadServiceFacts(prisma, [{ id: employeeId, hireDate: employee.hireDate }], counting, { exceptContractId })).get(employeeId)!,
    serviceMonths: counting.serviceMonths,
    jobClassByPosition: Object.fromEntries(positions.map((row) => [row.id, row.jobClassificationId!])),
  };
}
