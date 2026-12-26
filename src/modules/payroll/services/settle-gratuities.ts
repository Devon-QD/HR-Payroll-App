import type { Prisma } from "@/generated/prisma/client";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { gratuitiesPaidByLines } from "@/src/modules/payroll/lib/gratuity-on-run";

/**
 * Part of posting a run, in the same transaction and after its payslips are
 * marked posted. A gratuity is paid only when an included payslip carries its
 * line; any other goes back to approved and waits for another run.
 * Server-only: it is kept out of the "use server" actions, since it has no
 * permission check of its own.
 */
export async function settleGratuitiesForPayRun(
  tx: Prisma.TransactionClient,
  input: { payRunId: string; runNumber: string; postedAt: Date; actorUserId: string; metadata: AuditRequestMetadata },
): Promise<{ paid: number; notPaid: number }> {
  const onRun = await tx.employeeGratuitySettlement.findMany({
    where: { payRunId: input.payRunId, status: "SCHEDULED" },
    select: { id: true, organizationId: true, employeeId: true, grossAmount: true },
  });
  if (onRun.length === 0) return { paid: 0, notPaid: 0 };
  const lines = await tx.payrollLineItem.findMany({
    where: { payRunId: input.payRunId, code: "GRATUITY", payslip: { status: "POSTED" } },
    select: { employeeId: true, amount: true },
  });
  const paidIds = gratuitiesPaidByLines(onRun, lines);
  const notPaid = onRun.filter((row) => !paidIds.has(row.id));

  await tx.employeeGratuitySettlement.updateMany({
    where: { id: { in: [...paidIds] }, status: "SCHEDULED" },
    data: { status: "PAID", paidAt: input.postedAt },
  });
  await tx.employeeGratuitySettlement.updateMany({
    where: { id: { in: notPaid.map((row) => row.id) }, status: "SCHEDULED" },
    data: { status: "APPROVED", scheduledAt: null, payRunId: null, payslipId: null },
  });
  for (const row of notPaid) {
    await recordAuditEvent(tx, {
      userId: input.actorUserId,
      organizationId: row.organizationId,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "EmployeeGratuitySettlement",
      entityId: row.id,
      description: `Gratuity settlement ${row.id} was not paid on pay run ${input.runNumber}, because no payslip on it carried the gratuity. It is still approved and waits for another pay run.`,
      oldValues: { status: "SCHEDULED", payRunId: input.payRunId },
      newValues: { status: "APPROVED", payRunId: null },
      ...input.metadata,
    });
  }
  return { paid: paidIds.size, notPaid: notPaid.length };
}
