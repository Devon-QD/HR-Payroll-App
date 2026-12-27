import { parseLeavePaySteps, type LeavePaySteps } from "@/src/modules/payroll/lib/leave-pay-steps";
import { prisma } from "@/lib/prisma";
import type { LeaveBalanceLink } from "@/src/modules/hr/lib/leave-balance-link";
import { LEAVE_DOCUMENT_RULES_SELECT, toLeaveDocumentRule, type LeaveDocumentRule, type LeaveMissingDocumentMode, type LeaveRuleMatch } from "@/src/modules/hr/lib/leave-document-rules";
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
  /** When a document is needed (Leave rules), and what happens while it is missing. */
  documentRules: LeaveDocumentRule[];
  documentRulesMatch: LeaveRuleMatch;
  missingDocumentMode: LeaveMissingDocumentMode | null;
  documentDueDays: number | null;
  documentReminderDays: number | null;
  allowsDocumentWaiver: boolean;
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
  carryIntoRenewal: boolean;
  offsetsNisBenefit: boolean;
  /** Paid what the steps give, or full pay less the benefit when that is more. */
  nisBenefitTopsUp: boolean;
  countsFullyForGratuity: boolean;
  /** Charge a weekend between two leave days. Null: only for sick leave. */
  chargesWeekendBetween: boolean | null;
  /** Every day counts, weekends and holidays too. */
  countsCalendarDays: boolean;
  /** How it draws on another leave's days; null: it doesn't. */
  balanceLink: LeaveBalanceLink | null;
  linkedLeaveTypeId: string | null;
  linkedLeaveTypeName: string | null;
  /** Pay while on this leave in steps; null pays in full. */
  paySteps: LeavePaySteps | null;
  /** Null = follows the organisation's leave year. */
  leaveYearBasis: string | null;
  isSystem: boolean;
  isActive: boolean;
  entitlementRuleCount: number;
  employeeBalanceCount: number;
};

/** Document kinds an administrator can ask for (Settings → Leave document kinds). */
export async function getLeaveDocumentKindOptions(organizationId: string, includeIds: string[] = []) {
  return prisma.leaveDocumentKind.findMany({
    where: { organizationId, OR: [{ isActive: true }, { id: { in: includeIds } }] },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, isActive: true },
  });
}

/** Leave another leave type can take days from: active, with its own balance, and not linked itself. */
export async function getLinkableLeaveTypes(organizationId: string, exceptId: string | null, includeId: string | null = null) {
  return prisma.leaveType.findMany({
    where: { organizationId, id: exceptId ? { not: exceptId } : undefined, OR: [{ isActive: true, requiresBalance: true, balanceLink: null, category: { not: "PERSONAL" } }, ...(includeId ? [{ id: includeId }] : [])] },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true },
  });
}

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
      documentRulesMatch: true,
      missingDocumentMode: true,
      documentDueDays: true,
      documentReminderDays: true,
      allowsDocumentWaiver: true,
      documentRules: LEAVE_DOCUMENT_RULES_SELECT,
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
      carryIntoRenewal: true,
      offsetsNisBenefit: true,
      nisBenefitTopsUp: true,
      countsFullyForGratuity: true,
      chargesWeekendBetween: true,
      countsCalendarDays: true,
      balanceLink: true,
      linkedLeaveType: { select: { id: true, name: true } },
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
    documentRules: leaveType.documentRules.map(toLeaveDocumentRule),
    documentRulesMatch: leaveType.documentRulesMatch,
    missingDocumentMode: leaveType.missingDocumentMode,
    documentDueDays: leaveType.documentDueDays,
    documentReminderDays: leaveType.documentReminderDays,
    allowsDocumentWaiver: leaveType.allowsDocumentWaiver,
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
    carryIntoRenewal: leaveType.carryIntoRenewal,
    offsetsNisBenefit: leaveType.offsetsNisBenefit,
    nisBenefitTopsUp: leaveType.nisBenefitTopsUp,
    countsFullyForGratuity: leaveType.countsFullyForGratuity,
    chargesWeekendBetween: leaveType.chargesWeekendBetween,
    countsCalendarDays: leaveType.countsCalendarDays,
    balanceLink: leaveType.balanceLink,
    linkedLeaveTypeId: leaveType.linkedLeaveType?.id ?? null,
    linkedLeaveTypeName: leaveType.linkedLeaveType?.name ?? null,
    paySteps: parseLeavePaySteps(leaveType.paySteps),
    leaveYearBasis: leaveType.leaveYearBasis,
    isSystem: leaveType.isSystem,
    isActive: leaveType.isActive,
    entitlementRuleCount: leaveType._count.entitlementRules,
    employeeBalanceCount: leaveType._count.balances,
  }));
}

export type LeaveTypeDetailRecord = LeaveTypeListRecord & {
  organizationId: string;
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
      documentRules: LEAVE_DOCUMENT_RULES_SELECT,
      linkedLeaveType: { select: { id: true, name: true } },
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
    documentRules: leaveType.documentRules.map(toLeaveDocumentRule),
    documentRulesMatch: leaveType.documentRulesMatch,
    missingDocumentMode: leaveType.missingDocumentMode,
    documentDueDays: leaveType.documentDueDays,
    documentReminderDays: leaveType.documentReminderDays,
    allowsDocumentWaiver: leaveType.allowsDocumentWaiver,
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
    carryIntoRenewal: leaveType.carryIntoRenewal,
    offsetsNisBenefit: leaveType.offsetsNisBenefit,
    nisBenefitTopsUp: leaveType.nisBenefitTopsUp,
    countsFullyForGratuity: leaveType.countsFullyForGratuity,
    chargesWeekendBetween: leaveType.chargesWeekendBetween,
    countsCalendarDays: leaveType.countsCalendarDays,
    balanceLink: leaveType.balanceLink,
    linkedLeaveTypeId: leaveType.linkedLeaveType?.id ?? null,
    linkedLeaveTypeName: leaveType.linkedLeaveType?.name ?? null,
    paySteps: parseLeavePaySteps(leaveType.paySteps),
    leaveYearBasis: leaveType.leaveYearBasis,
    isSystem: leaveType.isSystem,
    isActive: leaveType.isActive,
    organizationId: leaveType.organizationId,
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
