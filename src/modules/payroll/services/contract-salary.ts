import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { effectiveContractEnd, isPayEligibleContractStatus, toSalarySteps } from "@/src/modules/payroll/lib/payroll-period-adjustments";
import { planSalaryChange } from "@/src/modules/payroll/lib/salary-change";

export type PayrollActor = { organizationId: string; userId: string; audit: AuditRequestMetadata };
export type PayrollResult = { ok: boolean; message: string };

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);

/** Nobody decides their own pay. */
export async function isOwnRecord(userId: string, employeeId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { employeeId: true } });
  return user?.employeeId === employeeId;
}

export async function setContractSalary(
  actor: PayrollActor,
  input: { employeeId: string; contractId: string; salary: number; from: string; approvedOn: string | null; reference: string | null },
): Promise<PayrollResult> {
  if (await isOwnRecord(actor.userId, input.employeeId)) return { ok: false, message: "Somebody else has to enter your own salary." };
  const today = todayIsoDate();
  if (input.approvedOn && (!/^\d{4}-\d{2}-\d{2}$/.test(input.approvedOn) || input.approvedOn > today)) {
    return { ok: false, message: "The day it was approved can't be in the future." };
  }
  return prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "contract-salary", input.contractId);
    const contract = await tx.employmentContract.findFirst({
      where: { id: input.contractId, employeeId: input.employeeId, employee: { organizationId: actor.organizationId, deletedAt: null } },
      select: {
        status: true, startDate: true, endDate: true, terminationDate: true, baseSalary: true, currency: true,
        salarySteps: { select: { effectiveFrom: true, baseSalary: true } },
        employee: { select: { employeeNumber: true, firstName: true, lastName: true } },
      },
    });
    if (!contract) return { ok: false, message: "We couldn't find this contract. It may have been deleted — refresh the page." };
    if (!isPayEligibleContractStatus(contract.status)) return { ok: false, message: "This contract is not active yet. HR enters its salary on the contract." };
    const end = effectiveContractEnd(contract);
    const plan = planSalaryChange(
      {
        start: iso(contract.startDate),
        end: end ? iso(end) : null,
        salary: contract.baseSalary === null ? null : Number(contract.baseSalary),
        steps: toSalarySteps(contract.salarySteps),
      },
      { from: input.from, salary: input.salary },
      today,
    );
    if (!plan.ok) return { ok: false, message: plan.message };

    const enteredAt = new Date();
    for (const step of plan.steps) {
      const told = step.kind === "CARRIED" ? { approvedOn: null, reference: null } : { approvedOn: input.approvedOn ? day(input.approvedOn) : null, reference: input.reference?.trim().slice(0, 200) || null };
      const data = { baseSalary: new Prisma.Decimal(step.baseSalary), kind: step.kind, ...told, enteredByUserId: actor.userId, enteredAt };
      await tx.contractSalaryStep.upsert({
        where: { contractId_effectiveFrom: { contractId: input.contractId, effectiveFrom: day(step.from) } },
        create: { organizationId: actor.organizationId, employeeId: input.employeeId, contractId: input.contractId, effectiveFrom: day(step.from), ...data },
        update: data,
      });
    }
    await tx.employmentContract.update({ where: { id: input.contractId }, data: { baseSalary: new Prisma.Decimal(plan.latest) } });
    const who = `${contract.employee.employeeNumber} — ${contract.employee.firstName} ${contract.employee.lastName}`;
    await recordAuditEvent(tx, {
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "EmploymentContract",
      entityId: input.contractId,
      // Amounts stay in the values, which need their own permission to read.
      description: `${plan.before === null ? "Entered" : "Changed"} the salary for ${who} from ${formatDisplayDate(input.from)}.`,
      oldValues: { baseSalary: plan.before },
      newValues: { baseSalary: input.salary, effectiveFrom: input.from, approvedOn: input.approvedOn, reference: input.reference },
      ...actor.audit,
    });
    return { ok: true, message: plan.before === null ? "Salary saved." : `Salary changed from ${formatDisplayDate(input.from)}.` };
  });
}

/** Says whether this payroll pays them at all. Their record is otherwise untouched. */
export async function setPayrollStanding(actor: PayrollActor, input: { employeeId: string; paidHere: boolean; note: string }): Promise<PayrollResult> {
  const note = input.note.trim().slice(0, 300);
  if (!input.paidHere && !note) return { ok: false, message: "Say why they are not paid here." };
  if (await isOwnRecord(actor.userId, input.employeeId)) return { ok: false, message: "Somebody else has to change this for you." };
  return prisma.$transaction(async (tx) => {
    const employee = await tx.employee.findFirst({
      where: { id: input.employeeId, organizationId: actor.organizationId, deletedAt: null },
      select: { employeeNumber: true, firstName: true, lastName: true },
    });
    if (!employee) return { ok: false, message: "We couldn't find this person. Their record may have been deleted — refresh the page." };
    if (!input.paidHere) {
      const open = await tx.payslip.findFirst({
        where: { employeeId: input.employeeId, status: "DRAFT", payRun: { status: { in: ["DRAFT", "APPROVED"] } } },
        select: { payRun: { select: { runNumber: true } } },
      });
      if (open) return { ok: false, message: `They are on pay run ${open.payRun.runNumber}, which is not posted yet. Leave them out of it first.` };
    }
    const data = { paidHere: input.paidHere, note: note || null, decidedByUserId: actor.userId, decidedAt: new Date() };
    await tx.employeePayrollStanding.upsert({
      where: { employeeId: input.employeeId },
      create: { organizationId: actor.organizationId, employeeId: input.employeeId, ...data },
      update: data,
    });
    await recordAuditEvent(tx, {
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "Employee",
      entityId: input.employeeId,
      description: `${input.paidHere ? "Put back on" : "Marked as not paid through"} this payroll: ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName}.`,
      newValues: { paidHere: input.paidHere, note },
      ...actor.audit,
    });
    return { ok: true, message: input.paidHere ? "They are paid through this payroll again." : "Saved. Pay runs no longer expect them." };
  });
}
