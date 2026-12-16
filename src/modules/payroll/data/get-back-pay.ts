import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { coverageContractSelect, toCoverageContract } from "@/src/modules/payroll/data/get-left-out-people";
import { judgeMonth, type BackPayVerdict } from "@/src/modules/payroll/lib/back-pay";
import { isEndedContractReason } from "@/src/modules/payroll/lib/ended-contract-exclusion";
import { coverageProblem } from "@/src/modules/payroll/lib/left-out";
import { effectivePayRunPayeeGroup } from "@/src/modules/payroll/lib/pay-run-payee-group";
import { suspensionAppliesToPeriod } from "@/src/modules/payroll/lib/payroll-suspension";

/** Two years back; older months are settled by hand. */
const MONTHS_BACK = 24;
const POSTED = ["POSTED", "RECONCILED", "CLOSED"] as const;

export type BackPayMonth = {
  employeeId: string;
  periodId: string;
  periodName: string;
  periodStart: Date;
  periodEnd: Date;
  verdict: BackPayVerdict;
  decision: {
    id: string; outcome: string; amount: number | null; paidOn: Date | null; note: string; by: string | null; at: Date;
    /** NEXT_PAYSLIP: the posted run that paid it. */
    paidRun: { id: string; number: string } | null;
  } | null;
};

const runSelect = { id: true, runNumber: true, runKind: true, status: true, postedAt: true } as const;
const toRun = (run: { id: string; runNumber: string; runKind: "REGULAR" | "CORRECTION" | "OFF_CYCLE"; status: string; postedAt: Date | null }) => ({ id: run.id, number: run.runNumber, kind: run.runKind, status: run.status, postedAt: run.postedAt });
const iso = (date: Date) => date.toISOString().slice(0, 10);

/** Every month these people may be owed for, oldest first. Settled ones say so. */
export async function findBackPay(
  client: Prisma.TransactionClient | typeof prisma,
  organizationId: string,
  employeeIds: string[],
  periodId?: string,
): Promise<BackPayMonth[]> {
  if (employeeIds.length === 0) return [];
  const since = new Date();
  since.setUTCMonth(since.getUTCMonth() - MONTHS_BACK);
  const [periods, people, slips, decisions, suspensions] = await Promise.all([
    client.payrollPeriod.findMany({
      where: { organizationId, periodEnd: { gte: since }, ...(periodId ? { id: periodId } : {}), payRuns: { some: { runKind: "REGULAR", status: { in: [...POSTED] } } } },
      orderBy: { periodStart: "asc" },
      select: { id: true, name: true, periodStart: true, periodEnd: true, payRuns: { where: { runKind: "REGULAR", status: { in: [...POSTED] } }, select: { ...runSelect, payeeGroup: true } } },
    }),
    // board-allowed: payroll pays Board members too.
    client.employee.findMany({
      where: { id: { in: employeeIds }, organizationId, deletedAt: null, NOT: { payrollStanding: { is: { paidHere: false } } } },
      select: {
        id: true, hireDate: true, terminationDate: true, workforceCategory: true,
        contracts: { select: { ...coverageContractSelect, salarySteps: { select: { effectiveFrom: true, baseSalary: true, enteredAt: true, kind: true } } } },
      },
    }),
    client.payslip.findMany({
      where: { organizationId, employeeId: { in: employeeIds }, payrollPeriod: { periodEnd: { gte: since } }, ...(periodId ? { payrollPeriodId: periodId } : {}) },
      orderBy: { createdAt: "asc" },
      select: { employeeId: true, payrollPeriodId: true, status: true, baseSalary: true, exclusionReason: true, payRun: { select: runSelect } },
    }),
    client.backPayDecision.findMany({ where: { organizationId, employeeId: { in: employeeIds }, OR: [{ withdrawnAt: null }, { paidPayRunId: { not: null } }], ...(periodId ? { payrollPeriodId: periodId } : {}) } }),
    client.payrollSuspension.findMany({ where: { organizationId, employeeId: { in: employeeIds }, endedAt: null } }),
  ]);
  const deciders = await client.user.findMany({
    where: { id: { in: decisions.flatMap((d) => d.decidedByUserId ?? []) } },
    select: { id: true, firstName: true, lastName: true },
  });
  const nameOf = new Map(deciders.map((user) => [user.id, `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim()]));
  const paidRuns = await client.payRun.findMany({ where: { id: { in: decisions.flatMap((d) => d.paidPayRunId ?? []) } }, select: { id: true, runNumber: true } });
  const paidRunOf = new Map(paidRuns.map((run) => [run.id, { id: run.id, number: run.runNumber }]));

  return people.flatMap((person) =>
    periods.flatMap((period): BackPayMonth[] => {
      const regular = period.payRuns.find((run) => effectivePayRunPayeeGroup(run.payeeGroup) === person.workforceCategory);
      const [from, to] = [iso(period.periodStart), iso(period.periodEnd)];
      if (!regular || iso(person.hireDate) > to || (person.terminationDate && iso(person.terminationDate) < from)) return [];
      const decision = decisions.find((d) => d.employeeId === person.id && d.payrollPeriodId === period.id);
      const suspension = suspensions.find((s) => s.employeeId === person.id && suspensionAppliesToPeriod(s, period));
      const stepsEnteredAt = person.contracts.flatMap((contract) => {
        const steps = [...contract.salarySteps].sort((a, b) => Number(a.effectiveFrom) - Number(b.effectiveFrom));
        return steps.flatMap((step, index) => {
          const next = steps[index + 1];
          const overlaps = iso(step.effectiveFrom) <= to && (!next || iso(next.effectiveFrom) > from);
          return step.kind !== "CARRIED" && overlaps ? [step.enteredAt] : [];
        });
      });
      const verdict = judgeMonth({
        regularRun: toRun(regular),
        slips: slips
          .filter((slip) => slip.employeeId === person.id && slip.payrollPeriodId === period.id)
          .map((slip) => ({ run: toRun(slip.payRun), status: slip.status, baseSalary: Number(slip.baseSalary), exclusionReason: slip.exclusionReason, contractEnded: isEndedContractReason(slip.exclusionReason) })),
        stepsEnteredAt,
        coverage: coverageProblem(person.contracts.map(toCoverageContract), period),
        suspended: suspension?.reason ?? null,
        decided: Boolean(decision),
      });
      if (verdict.state === "NOTHING") return [];
      return [{
        employeeId: person.id, periodId: period.id, periodName: period.name, periodStart: period.periodStart, periodEnd: period.periodEnd, verdict,
        decision: decision
          ? { id: decision.id, outcome: decision.outcome, amount: decision.amount === null ? null : Number(decision.amount), paidOn: decision.paidOn, note: decision.note, by: decision.decidedByUserId ? (nameOf.get(decision.decidedByUserId) ?? null) : null, at: decision.decidedAt, paidRun: decision.paidPayRunId ? (paidRunOf.get(decision.paidPayRunId) ?? null) : null }
          : null,
      }];
    }),
  );
}

export type PayrollToSettle = { employeeId: string; name: string; number: string; what: "SALARY" | "BACK_PAY"; months: number; at: Date };

/**
 * For Payroll's To do: contracts running with no salary, and months owed
 * because a salary came late. Never an amount. Somebody who was simply not on
 * an old run shows on their payroll page instead.
 */
export async function listPayrollToSettle(organizationId: string): Promise<PayrollToSettle[]> {
  // board-allowed: payroll pays Board members too.
  const people = await prisma.employee.findMany({
    where: {
      organizationId, deletedAt: null, isArchived: false, employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] },
      NOT: { payrollStanding: { is: { paidHere: false } } },
      contracts: { some: { OR: [{ isCurrent: true, status: "ACTIVE", baseSalary: null }, { salarySteps: { some: { kind: { not: "CARRIED" } } } }] } },
    },
    select: {
      id: true, firstName: true, lastName: true, employeeNumber: true,
      contracts: { where: { isCurrent: true, status: "ACTIVE", baseSalary: null }, select: { startDate: true } },
    },
  });
  const owed = (await findBackPay(prisma, organizationId, people.map((person) => person.id))).filter((month) => month.verdict.state === "OWED" || month.verdict.state === "BY_HAND");
  return people.flatMap((person) => {
    const base = { employeeId: person.id, name: `${person.firstName} ${person.lastName}`, number: person.employeeNumber };
    const unknown = person.contracts[0];
    const months = owed.filter((month) => month.employeeId === person.id);
    return [
      ...(unknown ? [{ ...base, what: "SALARY" as const, months: 0, at: unknown.startDate }] : []),
      ...(months[0] ? [{ ...base, what: "BACK_PAY" as const, months: months.length, at: months[0].periodEnd }] : []),
    ];
  });
}
