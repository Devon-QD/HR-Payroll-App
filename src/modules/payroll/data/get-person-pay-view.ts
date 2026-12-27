import { leaveCountsForPayWhere } from "@/src/modules/hr/lib/leave-counts-for-pay";
import { prisma } from "@/lib/prisma";
import type { DidStep } from "@/src/lib/who-did-what";
import { findBackPay } from "@/src/modules/payroll/data/get-back-pay";
import { effectiveContractEnd, isPayEligibleContractStatus } from "@/src/modules/payroll/lib/payroll-period-adjustments";
import { backPayMethodToday, workOutBackPay, type BackPayAmount } from "@/src/modules/payroll/services/back-pay";
import { isOwnRecord } from "@/src/modules/payroll/services/contract-salary";

const iso = (date: Date | null | undefined) => date?.toISOString().slice(0, 10) ?? null;

/** The salary, the dates around it, and months still owed. Payroll setup access only. */
export async function getPersonPayView(organizationId: string, employeeId: string, viewerUserId: string) {
  const [employee, firstPaid, months, own, benefitLeave] = await Promise.all([
    // board-allowed: payroll pays Board members too.
    prisma.employee.findFirst({
      where: { id: employeeId, organizationId },
      select: {
        hireDate: true, createdAt: true, employmentStatus: true,
        payrollStanding: true,
        payrollProfile: { select: { createdAt: true } },
        assignments: { where: { isCurrent: true, isActing: false }, orderBy: { startDate: "desc" }, take: 1, select: { startDate: true } },
        contracts: {
          orderBy: { startDate: "desc" },
          select: {
            id: true, contractNumber: true, jobTitle: true, status: true, isCurrent: true, startDate: true, endDate: true, terminationDate: true, signedDate: true, baseSalary: true, payBasis: true, currency: true,
            salarySteps: { orderBy: { effectiveFrom: "desc" } },
          },
        },
      },
    }),
    prisma.payslip.findFirst({ where: { organizationId, employeeId, status: "POSTED", netPay: { gt: 0 } }, orderBy: { payrollPeriod: { periodStart: "asc" } }, select: { payrollPeriod: { select: { name: true } } } }),
    findBackPay(prisma, organizationId, [employeeId]),
    isOwnRecord(viewerUserId, employeeId),
    // Approved or recorded leave of types that take the NIS benefit off pay, last two years.
    prisma.leaveRequest.findMany({
      where: {
        organizationId,
        employeeId,
        status: leaveCountsForPayWhere(),
        leaveType: { offsetsNisBenefit: true },
        endDate: { gte: new Date(Date.now() - 2 * 366 * 86_400_000) },
      },
      orderBy: { startDate: "desc" },
      take: 30,
      select: {
        id: true, startDate: true, endDate: true,
        leaveType: { select: { name: true, nisBenefitTopsUp: true } },
        nisBenefitOffset: { select: { amount: true, note: true, recordedByUserId: true, recordedAt: true, updatedByUserId: true, updatedAt: true, paidAt: true, paidPayRunId: true } },
      },
    }),
  ]);
  if (!employee) return null;
  const userIds = [
    ...employee.contracts.flatMap((contract) => contract.salarySteps.map((step) => step.enteredByUserId)),
    employee.payrollStanding?.decidedByUserId,
    ...benefitLeave.flatMap((leave) => [leave.nisBenefitOffset?.recordedByUserId, leave.nisBenefitOffset?.updatedByUserId]),
  ].filter((id): id is string => Boolean(id));
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(userIds)] } }, select: { id: true, firstName: true, lastName: true } });
  const nameOf = (id: string | null | undefined) => {
    const user = users.find((row) => row.id === id);
    return user ? `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || null : null;
  };

  const payable = employee.contracts.filter((contract) => isPayEligibleContractStatus(contract.status));
  const current = payable.find((contract) => contract.isCurrent && contract.status === "ACTIVE") ?? null;
  const shown = payable.filter((contract) => contract === current || contract.baseSalary === null);
  const contracts = shown.map((contract) => ({
    id: contract.id,
    title: contract.jobTitle,
    number: contract.contractNumber,
    start: iso(contract.startDate)!,
    end: iso(effectiveContractEnd(contract)),
    salary: contract.baseSalary === null ? null : Number(contract.baseSalary),
    /** The salary and every step are per month, per day or per hour. */
    payBasis: contract.payBasis,
    currency: contract.currency,
    steps: contract.salarySteps.map((step) => ({
      id: step.id,
      from: iso(step.effectiveFrom)!,
      salary: Number(step.baseSalary),
      carried: step.kind === "CARRIED",
      approvedOn: iso(step.approvedOn),
      reference: step.reference,
      did: step.kind === "CARRIED" ? [] : ([{ action: "Entered", name: nameOf(step.enteredByUserId), at: step.enteredAt.toISOString() }] satisfies DidStep[]),
    })),
  }));

  // One at a time: each is a full payslip calculation.
  const backPay: {
    periodId: string; name: string; verdict: (typeof months)[number]["verdict"]; amount: BackPayAmount | null;
    decision: { id: string; outcome: string; amount: number | null; paidOn: string | null; note: string; did: DidStep[]; paidRun: { id: string; number: string } | null } | null;
  }[] = [];
  const method = months.some((month) => month.verdict.state === "OWED") ? await backPayMethodToday(organizationId) : "FOR_MONTH";
  for (const month of months) {
    backPay.push({
      periodId: month.periodId,
      name: month.periodName,
      verdict: month.verdict,
      amount: month.verdict.state === "OWED" ? await workOutBackPay(month, method).catch((error: unknown) => {
        console.error("[back pay] could not work out a month:", error);
        return { ok: false as const, reason: "It could not be worked out." };
      }) : null,
      decision: month.decision
        ? { id: month.decision.id, outcome: month.decision.outcome, amount: month.decision.amount, paidOn: iso(month.decision.paidOn), note: month.decision.note, did: [{ action: "Decided", name: month.decision.by, at: month.decision.at.toISOString() }], paidRun: month.decision.paidRun }
        : null,
    });
  }

  const runIds = benefitLeave.map((leave) => leave.nisBenefitOffset?.paidPayRunId).filter((id): id is string => Boolean(id));
  const runs = runIds.length > 0 ? await prisma.payRun.findMany({ where: { id: { in: runIds }, organizationId }, select: { id: true, runNumber: true } }) : [];
  const nisBenefit = benefitLeave.map((leave) => {
    const offset = leave.nisBenefitOffset;
    const run = runs.find((row) => row.id === offset?.paidPayRunId);
    return {
      leaveRequestId: leave.id,
      leaveType: leave.leaveType.name,
      topsUp: leave.leaveType.nisBenefitTopsUp,
      start: iso(leave.startDate)!,
      end: iso(leave.endDate)!,
      amount: offset ? Number(offset.amount) : null,
      note: offset?.note ?? null,
      takenOn: run ? { id: run.id, number: run.runNumber } : null,
      did: offset
        ? ([
            { action: "Recorded", name: nameOf(offset.recordedByUserId), at: offset.recordedAt.toISOString() },
            ...(offset.updatedAt ? [{ action: "Changed", name: nameOf(offset.updatedByUserId), at: offset.updatedAt.toISOString() }] : []),
            ...(offset.paidAt && run ? [{ action: `Taken off on ${run.runNumber}`, name: null, at: offset.paidAt.toISOString() }] : []),
          ] satisfies DidStep[])
        : [],
    };
  });

  const latest = current?.salarySteps.find((step) => step.kind !== "CARRIED");
  const standing = employee.payrollStanding;
  return {
    employeeId,
    own,
    worksHere: employee.employmentStatus === "ACTIVE" || employee.employmentStatus === "ON_LEAVE",
    standing: standing ? { paidHere: standing.paidHere, note: standing.note, did: [{ action: "Decided", name: nameOf(standing.decidedByUserId), at: standing.decidedAt.toISOString() }] satisfies DidStep[] } : null,
    contracts,
    backPay,
    nisBenefit,
    dates: [
      { label: "Contract signed", value: iso(current?.signedDate) },
      { label: "Employment started", value: iso(employee.hireDate) },
      { label: "Started this job", value: iso(employee.assignments[0]?.startDate) },
      { label: "Contract started", value: iso(current?.startDate) },
      { label: "Salary from", value: current?.baseSalary == null ? null : (iso(latest?.effectiveFrom) ?? iso(current.startDate)) },
      { label: "Salary approved", value: iso(latest?.approvedOn) },
      { label: "Salary entered", value: iso(latest?.enteredAt) },
      { label: "Payroll details set up", value: iso(employee.payrollProfile?.createdAt) },
      { label: "Added to the app", value: iso(employee.createdAt) },
    ],
    firstPaid: firstPaid?.payrollPeriod.name ?? null,
  };
}
export type PersonPayView = NonNullable<Awaited<ReturnType<typeof getPersonPayView>>>;
