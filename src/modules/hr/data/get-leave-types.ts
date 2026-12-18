import { parseLeavePaySteps, type LeavePaySteps } from "@/src/modules/payroll/lib/leave-pay-steps";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type LeaveTypeListRecord = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  category: string;
  unit: string;
  isPaid: boolean;
  requiresBalance: boolean;
  requiresDocument: boolean;
  documentRequiredAfter: string | null;
  minimumNoticeDays: number;
  waitBeforeUseMonths: number | null;
  waitCountsEachYear: boolean;
  maximumConsecutiveDays: string | null;
  allowsHalfDay: boolean;
  allowsNegativeBalance: boolean;
  carryForwardAllowed: boolean;
  carryForwardLimit: string | null;
  carryForwardExpiryDays: number | null;
  /** Unused leave is paid on the last payslip instead of being lost. */
  payOutAtContractEnd: boolean;
  offsetsNisBenefit: boolean;
  /** Charge a weekend between two leave days. Null: only for sick leave. */
  chargesWeekendBetween: boolean | null;
  /** Pay while on this leave in steps; null pays in full. */
  paySteps: LeavePaySteps | null;
  /** Null = follows the organisation's leave year. */
  leaveYearBasis: string | null;
  isSystem: boolean;
  isActive: boolean;
  entitlementRuleCount: number;
  employeeBalanceCount: number;
};

export async function getLeaveTypes(): Promise<LeaveTypeListRecord[]> {
  const sessionOrganizationId = await getSessionOrganizationId();
  const organization = sessionOrganizationId
    ? { id: sessionOrganizationId }
    : null;

  if (!organization) {
    return [];
  }

  const leaveTypes = await prisma.leaveType.findMany({
    where: {
      organizationId: organization.id,
    },
    orderBy: [
      {
        sortOrder: "asc",
      },
      {
        name: "asc",
      },
    ],
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
      category: true,
      unit: true,
      isPaid: true,
      requiresBalance: true,
      requiresDocument: true,
      documentRequiredAfter: true,
      minimumNoticeDays: true,
      waitBeforeUseMonths: true,
      waitCountsEachYear: true,
      maximumConsecutiveDays: true,
      allowsHalfDay: true,
      allowsNegativeBalance: true,
      carryForwardAllowed: true,
      carryForwardLimit: true,
      carryForwardExpiryDays: true,
      payOutAtContractEnd: true,
      offsetsNisBenefit: true,
      chargesWeekendBetween: true,
      paySteps: true,
      leaveYearBasis: true,
      isSystem: true,
      isActive: true,
      _count: {
        select: {
          entitlementRules: true,
          balances: true,
        },
      },
    },
  });

  return leaveTypes.map((leaveType) => ({
    id: leaveType.id,
    code: leaveType.code,
    name: leaveType.name,
    description: leaveType.description,
    category: leaveType.category,
    unit: leaveType.unit,
    isPaid: leaveType.isPaid,
    requiresBalance: leaveType.requiresBalance,
    requiresDocument: leaveType.requiresDocument,
    documentRequiredAfter: leaveType.documentRequiredAfter?.toString() ?? null,
    minimumNoticeDays: leaveType.minimumNoticeDays,
    waitBeforeUseMonths: leaveType.waitBeforeUseMonths,
    waitCountsEachYear: leaveType.waitCountsEachYear,
    maximumConsecutiveDays:
      leaveType.maximumConsecutiveDays?.toString() ?? null,
    allowsHalfDay: leaveType.allowsHalfDay,
    allowsNegativeBalance: leaveType.allowsNegativeBalance,
    carryForwardAllowed: leaveType.carryForwardAllowed,
    carryForwardLimit: leaveType.carryForwardLimit?.toString() ?? null,
    carryForwardExpiryDays: leaveType.carryForwardExpiryDays,
    payOutAtContractEnd: leaveType.payOutAtContractEnd,
    offsetsNisBenefit: leaveType.offsetsNisBenefit,
    chargesWeekendBetween: leaveType.chargesWeekendBetween,
    paySteps: parseLeavePaySteps(leaveType.paySteps),
    leaveYearBasis: leaveType.leaveYearBasis,
    isSystem: leaveType.isSystem,
    isActive: leaveType.isActive,
    entitlementRuleCount: leaveType._count.entitlementRules,
    employeeBalanceCount: leaveType._count.balances,
  }));
}

export type LeaveTypeDetailRecord = LeaveTypeListRecord & {
  colour: string | null;
  sortOrder: number;
  updatedAt: string;
  entitlementRules: {
    id: string;
    name: string;
    employmentType: string | null;
    minimumServiceMonths: number;
    maximumServiceMonths: number | null;
    annualEntitlement: string;
    accrualMethod: string;
    effectiveFrom: string;
    effectiveTo: string | null;
    priority: number;
    isActive: boolean;
    maximumBalance: string | null;
    prorateFirstYear: boolean;
    prorateFinalYear: boolean;
  }[];
};

export async function getLeaveTypeDetail(
  leaveTypeId: string,
): Promise<LeaveTypeDetailRecord | null> {
  const leaveType = await prisma.leaveType.findUnique({
    where: { id: leaveTypeId },
    include: {
      entitlementRules: {
        orderBy: [{ priority: "desc" }, { effectiveFrom: "desc" }],
      },
      _count: {
        select: {
          entitlementRules: true,
          balances: true,
        },
      },
    },
  });

  if (!leaveType) {
    return null;
  }

  return {
    id: leaveType.id,
    code: leaveType.code,
    name: leaveType.name,
    description: leaveType.description,
    category: leaveType.category,
    unit: leaveType.unit,
    isPaid: leaveType.isPaid,
    requiresBalance: leaveType.requiresBalance,
    requiresDocument: leaveType.requiresDocument,
    documentRequiredAfter: leaveType.documentRequiredAfter?.toString() ?? null,
    minimumNoticeDays: leaveType.minimumNoticeDays,
    waitBeforeUseMonths: leaveType.waitBeforeUseMonths,
    waitCountsEachYear: leaveType.waitCountsEachYear,
    maximumConsecutiveDays:
      leaveType.maximumConsecutiveDays?.toString() ?? null,
    allowsHalfDay: leaveType.allowsHalfDay,
    allowsNegativeBalance: leaveType.allowsNegativeBalance,
    carryForwardAllowed: leaveType.carryForwardAllowed,
    carryForwardLimit: leaveType.carryForwardLimit?.toString() ?? null,
    carryForwardExpiryDays: leaveType.carryForwardExpiryDays,
    payOutAtContractEnd: leaveType.payOutAtContractEnd,
    offsetsNisBenefit: leaveType.offsetsNisBenefit,
    chargesWeekendBetween: leaveType.chargesWeekendBetween,
    paySteps: parseLeavePaySteps(leaveType.paySteps),
    leaveYearBasis: leaveType.leaveYearBasis,
    isSystem: leaveType.isSystem,
    isActive: leaveType.isActive,
    colour: leaveType.colour,
    sortOrder: leaveType.sortOrder,
    updatedAt: leaveType.updatedAt.toISOString(),
    entitlementRuleCount: leaveType._count.entitlementRules,
    employeeBalanceCount: leaveType._count.balances,
    entitlementRules: leaveType.entitlementRules.map((rule) => ({
      id: rule.id,
      name: rule.name,
      employmentType: rule.employmentType,
      minimumServiceMonths: rule.minimumServiceMonths,
      maximumServiceMonths: rule.maximumServiceMonths,
      annualEntitlement: rule.annualEntitlement.toString(),
      accrualMethod: rule.accrualMethod,
      effectiveFrom: rule.effectiveFrom.toISOString().slice(0, 10),
      effectiveTo: rule.effectiveTo?.toISOString().slice(0, 10) ?? null,
      priority: rule.priority,
      isActive: rule.isActive,
      maximumBalance: rule.maximumBalance?.toString() ?? null,
      prorateFirstYear: rule.prorateFirstYear,
      prorateFinalYear: rule.prorateFinalYear,
    })),
  };
}
