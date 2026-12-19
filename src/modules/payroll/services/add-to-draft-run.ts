import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { findLeftOutPeople } from "@/src/modules/payroll/data/get-left-out-people";
import { buildEmployeePayRunSnapshot, toPayslipCreateData } from "@/src/modules/payroll/lib/build-pay-run-snapshots";
import { effectivePayRunPayeeGroup } from "@/src/modules/payroll/lib/pay-run-payee-group";
import { refreshRunTotals } from "@/src/modules/payroll/services/payroll-suspensions";
import type { PayrollActor, PayrollResult } from "@/src/modules/payroll/services/contract-salary";

/** Somebody who could not be paid when the run was made, and now can. */
export async function addToDraftRun(actor: PayrollActor, input: { payRunId: string; employeeId: string }): Promise<PayrollResult> {
  const run = await prisma.payRun.findFirst({
    where: { id: input.payRunId, organizationId: actor.organizationId },
    select: {
      id: true, runNumber: true, status: true, runKind: true, payeeGroup: true, payrollPeriodId: true,
      payrollPeriod: { select: { periodStart: true, periodEnd: true, name: true } },
      payslips: { select: { employeeId: true } },
    },
  });
  if (!run) return { ok: false, message: "We couldn't find this pay run. It may have been deleted — refresh the page." };
  if (run.runKind !== "REGULAR" || run.status !== "DRAFT") return { ok: false, message: "People can only be added while a regular run is a draft." };
  const { periodStart, periodEnd } = run.payrollPeriod;
  const person = (
    await findLeftOutPeople({
      organizationId: actor.organizationId,
      payeeGroup: effectivePayRunPayeeGroup(run.payeeGroup),
      periodStart,
      periodEnd,
      onRun: run.payslips.map((slip) => slip.employeeId),
    })
  ).find((row) => row.employeeId === input.employeeId);
  if (!person) return { ok: false, message: "They are already on this run, or don't belong on it." };
  if (!person.ready) return { ok: false, message: `${person.name} can't be added yet. ${person.reason}` };

  const row = await buildEmployeePayRunSnapshot(input.employeeId, periodEnd, { periodStart, periodEnd });
  if (!row?.isReady) return { ok: false, message: `${person.name} can't be added yet. ${row?.blockingIssues.join(" ") ?? ""}`.trim() };

  return prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "pay-run", run.id);
    // Approving or posting changes the row, so hold it while it is checked.
    const [held] = await tx.$queryRaw<{ status: string }[]>(Prisma.sql`SELECT "status"::text AS "status" FROM "payroll"."pay_runs" WHERE "id" = ${run.id} FOR UPDATE`);
    if (held?.status !== "DRAFT") return { ok: false, message: "This pay run is no longer a draft, so it can't be changed. Refresh the page to see where it is now." };
    if (await tx.payslip.findFirst({ where: { payRunId: run.id, employeeId: input.employeeId }, select: { id: true } })) {
      return { ok: false, message: `${person.name} is already on this run.` };
    }
    await tx.payslip.create({
      data: toPayslipCreateData({ organizationId: actor.organizationId, payRunId: run.id, payrollPeriodId: run.payrollPeriodId, row, status: "DRAFT" }),
    });
    await refreshRunTotals(tx, run.id);
    await recordAuditEvent(tx, {
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "PayRun",
      entityId: run.id,
      description: `Added ${person.name} (${person.number}) to draft pay run ${run.runNumber} for ${run.payrollPeriod.name}.`,
      newValues: { employeeId: input.employeeId },
      ...actor.audit,
    });
    return { ok: true, message: `${person.name} is on the run.` };
  });
}
