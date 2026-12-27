import { leaveCountsForPay } from "@/src/modules/hr/lib/leave-counts-for-pay";
import { prisma } from "@/lib/prisma";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { checkNisBenefitAmount } from "@/src/modules/payroll/lib/nis-benefit";
import { isOwnRecord, type PayrollActor, type PayrollResult } from "@/src/modules/payroll/services/contract-salary";

const TAKEN = "It was settled on a posted payslip, so it can't be changed. Put any mistake right with a correction.";

async function findLeave(actor: PayrollActor, leaveRequestId: string) {
  return prisma.leaveRequest.findFirst({
    where: { id: leaveRequestId, organizationId: actor.organizationId },
    select: {
      employeeId: true,
      status: true,
      leaveType: { select: { name: true, offsetsNisBenefit: true, nisBenefitTopsUp: true } },
      nisBenefitOffset: { select: { id: true, amount: true, paidPayRunId: true } },
    },
  });
}

/** Records or changes what NIS paid for a leave, until a posted payslip takes it off. */
export async function saveNisBenefit(
  actor: PayrollActor,
  input: { leaveRequestId: string; amount: number | null; note: string | null },
): Promise<PayrollResult> {
  const leave = await findLeave(actor, input.leaveRequestId);
  if (!leave) return { ok: false, message: "We couldn't find this leave. It may have been cancelled — refresh the page." };
  if (await isOwnRecord(actor.userId, leave.employeeId)) return { ok: false, message: "Somebody else has to record this for you." };
  if (!leaveCountsForPay(leave.status)) return { ok: false, message: "Only approved or recorded leave can have an NIS benefit." };
  if (!leave.leaveType.offsetsNisBenefit) return { ok: false, message: `${leave.leaveType.name} doesn't count the NIS benefit in its pay. Turn it on for the leave type first.` };
  if (leave.nisBenefitOffset?.paidPayRunId) return { ok: false, message: TAKEN };
  const checked = checkNisBenefitAmount(input.amount);
  if (!checked.ok) return checked;
  const note = input.note?.trim().slice(0, 300) || null;
  return prisma.$transaction(async (tx) => {
    const existing = leave.nisBenefitOffset;
    if (existing) {
      const { count } = await tx.nisBenefitOffset.updateMany({
        where: { id: existing.id, paidPayRunId: null },
        data: { amount: checked.amount, note, updatedByUserId: actor.userId, updatedAt: new Date() },
      });
      if (count === 0) return { ok: false, message: TAKEN };
    } else {
      await tx.nisBenefitOffset.create({
        data: {
          organizationId: actor.organizationId,
          employeeId: leave.employeeId,
          leaveRequestId: input.leaveRequestId,
          amount: checked.amount,
          note,
          recordedByUserId: actor.userId,
        },
      });
    }
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: actor.organizationId, moduleKey: "payroll", action: existing ? "UPDATE" : "CREATE",
      entityType: "NisBenefitOffset", entityId: input.leaveRequestId,
      description: `${existing ? "Changed" : "Recorded"} the NIS benefit for ${leave.leaveType.name}.`,
      oldValues: existing ? { amount: Number(existing.amount) } : undefined,
      newValues: { employeeId: leave.employeeId, amount: checked.amount, note },
      ...actor.audit,
    });
    return { ok: true, message: `Saved. ${leave.leaveType.nisBenefitTopsUp ? "What is still missing from full pay is added to" : "It comes off"} their next regular payslip after the leave ends. A draft run that is already open shows it once you recalculate it.` };
  });
}

/** Removes a benefit that has not been taken off yet. */
export async function deleteNisBenefit(actor: PayrollActor, leaveRequestId: string): Promise<PayrollResult> {
  const leave = await findLeave(actor, leaveRequestId);
  if (!leave?.nisBenefitOffset) return { ok: false, message: "There is no NIS benefit recorded for that leave." };
  if (await isOwnRecord(actor.userId, leave.employeeId)) return { ok: false, message: "Somebody else has to change this for you." };
  if (leave.nisBenefitOffset.paidPayRunId) return { ok: false, message: TAKEN };
  const offset = leave.nisBenefitOffset;
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.nisBenefitOffset.deleteMany({ where: { id: offset.id, paidPayRunId: null } });
    if (count === 0) return { ok: false, message: TAKEN };
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: actor.organizationId, moduleKey: "payroll", action: "DELETE",
      entityType: "NisBenefitOffset", entityId: leaveRequestId,
      description: `Deleted the NIS benefit for ${leave.leaveType.name}.`,
      oldValues: { employeeId: leave.employeeId, amount: Number(offset.amount) },
      ...actor.audit,
    });
    return { ok: true, message: "Deleted. Nothing comes off their pay for this leave." };
  });
}
