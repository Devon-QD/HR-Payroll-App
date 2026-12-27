import type { EmploymentType, LeaveAccrualMethod, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getProfileAssignments, profileAmountSelect, toProfileAmount } from "@/src/modules/hr/data/get-leave-terms";
import { selectGrantRules, serviceMonthsFor } from "@/src/modules/hr/lib/contract-leave-entitlement";
import { leaveTermsOn, type ProfileAssignmentInUse } from "@/src/modules/hr/lib/employment-profile";
import { utcDay, type LeaveCounting } from "@/src/modules/hr/lib/leave-year";
import { matchProfileAmount, type AmountFacts, type ProfileAmount } from "@/src/modules/hr/lib/profile-amount";
import { loadServiceStart } from "@/src/modules/hr/services/leave-service";
import { salaryOn, toSalarySteps } from "@/src/modules/payroll/lib/payroll-period-adjustments";

type Db = Prisma.TransactionClient | typeof prisma;

/** How many days a year a leave type gives someone, and where that comes from. */
export type LeaveGrantRule = {
  annualEntitlement: number;
  accrualMethod: LeaveAccrualMethod;
  prorateFirstYear: boolean;
  prorateFinalYear: boolean;
  /** Set when an employment profile gives the days. */
  profileAmountId: string | null;
};

/** Trying a policy: what stands in for saved records. */
export type GrantAssumptions = {
  assignments?: ProfileAssignmentInUse[];
  serviceStart?: (on: Date) => Date | null;
  facts?: (on: Date) => AmountFacts;
};

export type LeaveGrantRules = {
  /**
   * The rule on a day (the first day of the contract or leave year).
   * `existing`: a balance is already there, so it keeps where its days came
   * from. A profile never changes a balance unless HR applies it.
   */
  ruleFor(leaveTypeId: string, on: Date, existing?: { profileAmountId: string | null }): LeaveGrantRule | null;
};

const fromAmount = (row: ProfileAmount): LeaveGrantRule => ({
  annualEntitlement: row.daysPerYear,
  accrualMethod: "ANNUAL_GRANT",
  prorateFirstYear: row.prorateFirstYear,
  prorateFinalYear: row.prorateFinalYear,
  profileAmountId: row.id,
});

/** Salary, job class and service on a day, for choosing a profile amount. */
export async function loadAmountFacts(
  db: Db,
  input: { contractId: string; serviceStart: (on: Date) => Date | null; serviceMonths: LeaveCounting["serviceMonths"] },
): Promise<(on: Date) => AmountFacts> {
  const contract = await db.employmentContract.findUnique({
    where: { id: input.contractId },
    select: {
      payBasis: true,
      baseSalary: true,
      salarySteps: { select: { effectiveFrom: true, baseSalary: true } },
      position: { select: { jobClassificationId: true } },
      employee: { select: { position: { select: { jobClassificationId: true } } } },
    },
  });
  const salary = contract?.payBasis === "SALARIED" ? { baseSalary: contract.baseSalary == null ? null : Number(contract.baseSalary), salarySteps: toSalarySteps(contract.salarySteps) } : null;
  const jobClassificationId = (contract?.position ?? contract?.employee.position)?.jobClassificationId ?? null;
  const service = (on: Date) => {
    const start = input.serviceStart(on);
    return start ? serviceMonthsFor(start, on, input.serviceMonths) : null;
  };
  return (on) => ({
    serviceMonths: service(on),
    salary: salary ? salaryOn(salary, on.toISOString().slice(0, 10)) : null,
    jobClassificationId,
  });
}

/**
 * The one place that decides days a year: the person's employment profile in
 * force that day, else the leave type's own rule. Days typed on the contract
 * are applied by the caller and win over both. A leave type the profile does
 * not offer gives nothing new.
 */
export async function loadLeaveGrantRules(
  db: Db,
  input: {
    /** Null: no contract yet, so salary and job class are not known. */
    contractId: string | null;
    employeeId: string;
    organizationId: string;
    employmentType: EmploymentType | null;
    hireDate: Date | null;
    leaveTypeIds: string[];
    counting: Pick<LeaveCounting, "serviceMonths" | "serviceFrom" | "serviceBreakDays">;
    /** Amounts that balances already there came from. */
    keptAmountIds?: (string | null)[];
    assume?: GrantAssumptions;
  },
): Promise<LeaveGrantRules> {
  // One after the other: this may run on an open transaction.
  const rules = await db.leaveEntitlementRule.findMany({
    where: {
      organizationId: input.organizationId,
      isActive: true,
      leaveTypeId: { in: input.leaveTypeIds },
      OR: [{ employmentType: null }, ...(input.employmentType ? [{ employmentType: input.employmentType }] : [])],
    },
    orderBy: [{ priority: "desc" }, { minimumServiceMonths: "desc" }],
    select: {
      leaveTypeId: true,
      annualEntitlement: true,
      accrualMethod: true,
      prorateFirstYear: true,
      prorateFinalYear: true,
      minimumServiceMonths: true,
      maximumServiceMonths: true,
      effectiveFrom: true,
      effectiveTo: true,
    },
  });
  const assignments = input.assume?.assignments ?? (await getProfileAssignments(input.employeeId, db));
  const hasAmounts = assignments.some((row) => row.versions.some((version) => (version.amounts ?? []).length > 0));
  const serviceStart = input.assume?.serviceStart ?? await loadServiceStart(db, { id: input.employeeId, hireDate: input.hireDate }, input.counting, input.contractId);
  const facts = input.assume?.facts ?? (hasAmounts && input.contractId ? await loadAmountFacts(db, { contractId: input.contractId, serviceStart, serviceMonths: input.counting.serviceMonths }) : null);
  const keptIds = [...new Set((input.keptAmountIds ?? []).filter((id): id is string => id != null))];
  const kept = new Map((keptIds.length > 0 ? await db.employmentProfileAmount.findMany({ where: { id: { in: keptIds } }, select: profileAmountSelect }) : []).map((row) => [row.id, toProfileAmount(row)]));

  const organizationRule = (leaveTypeId: string, day: Date): LeaveGrantRule | null => {
    const effective = rules.filter((rule) => rule.leaveTypeId === leaveTypeId && utcDay(rule.effectiveFrom) <= day && (rule.effectiveTo == null || utcDay(rule.effectiveTo) >= day));
    const from = serviceStart(day);
    const rule = selectGrantRules(effective, from ? serviceMonthsFor(from, day, input.counting.serviceMonths) : null)[0];
    if (!rule) return null;
    return { annualEntitlement: Number(rule.annualEntitlement), accrualMethod: rule.accrualMethod, prorateFirstYear: rule.prorateFirstYear, prorateFinalYear: rule.prorateFinalYear, profileAmountId: null };
  };

  return {
    ruleFor(leaveTypeId, on, existing) {
      const day = utcDay(on);
      if (existing) {
        const amount = existing.profileAmountId ? kept.get(existing.profileAmountId) : null;
        return amount ? fromAmount(amount) : organizationRule(leaveTypeId, day);
      }
      const terms = leaveTermsOn(assignments, day.toISOString().slice(0, 10));
      if (terms) {
        if (!terms.offered.has(leaveTypeId)) return null;
        const amount = facts ? matchProfileAmount(terms.amounts, leaveTypeId, facts(day)) : null;
        if (amount) return fromAmount(amount);
      }
      return organizationRule(leaveTypeId, day);
    },
  };
}
