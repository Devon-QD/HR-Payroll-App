import type { Prisma } from "@/generated/prisma/client";
import type { ValidatedContractLeaveRequest } from "@/src/modules/hr/services/validate-contract-leave-request";
import { parseLeaveEvaluation } from "@/src/modules/hr/lib/leave-document-rules";
import { sickCaseNumber } from "@/src/modules/hr/lib/sick-case";

type Tx = Prisma.TransactionClient;

/**
 * After a sick request is created: it joins the open case it carries on, or
 * opens a case when it is the first to go past the balance. Recorded as a
 * case event; the case number goes on the request's saved evaluation.
 */
export async function linkSickCase(
  tx: Tx,
  input: {
    organizationId: string;
    employeeId: string;
    leaveRequestId: string;
    startDate: Date;
    sick: ValidatedContractLeaveRequest["sick"];
    actorUserId: string | null;
  },
): Promise<{ caseId: string; caseNumber: string; opened: boolean } | null> {
  const sick = input.sick;
  if (!sick) return null;
  if (sick.joinCaseId) {
    const joined = await tx.sickCase.findUnique({ where: { id: sick.joinCaseId }, select: { id: true, caseNumber: true, firstDay: true } });
    if (!joined) return null;
    await tx.leaveRequest.update({ where: { id: input.leaveRequestId }, data: { sickCaseId: joined.id } });
    if (input.startDate < joined.firstDay) await tx.sickCase.update({ where: { id: joined.id }, data: { firstDay: input.startDate } });
    await tx.sickCaseEvent.create({ data: { caseId: joined.id, kind: "JOINED", leaveRequestId: input.leaveRequestId, byUserId: input.actorUserId, note: "Carries on the same absence." } });
    await stampCaseNumber(tx, input.leaveRequestId, joined.caseNumber);
    return { caseId: joined.id, caseNumber: joined.caseNumber, opened: false };
  }
  if (!sick.openCaseVersionId) return null;
  const year = input.startDate.getUTCFullYear();
  const prefix = `SLC-${year}-`;
  const count = await tx.sickCase.count({ where: { organizationId: input.organizationId, caseNumber: { startsWith: prefix } } });
  const caseNumber = sickCaseNumber(year, count + 1);
  const created = await tx.sickCase.create({
    data: {
      organizationId: input.organizationId,
      employeeId: input.employeeId,
      caseNumber,
      policyVersionId: sick.openCaseVersionId,
      firstDay: input.startDate,
      openedByUserId: input.actorUserId,
      events: { create: { kind: "OPENED", leaveRequestId: input.leaveRequestId, byUserId: input.actorUserId, note: "Sick leave went past the ordinary balance." } },
    },
    select: { id: true },
  });
  await tx.leaveRequest.update({ where: { id: input.leaveRequestId }, data: { sickCaseId: created.id } });
  await stampCaseNumber(tx, input.leaveRequestId, caseNumber);
  return { caseId: created.id, caseNumber, opened: true };
}

async function stampCaseNumber(tx: Tx, leaveRequestId: string, caseNumber: string) {
  const row = await tx.leaveRequest.findUnique({ where: { id: leaveRequestId }, select: { evaluation: true } });
  const evaluation = parseLeaveEvaluation(row?.evaluation);
  if (!evaluation?.sick) return;
  await tx.leaveRequest.update({
    where: { id: leaveRequestId },
    data: { evaluation: { ...evaluation, sick: { ...evaluation.sick, caseNumber } } as unknown as Prisma.InputJsonValue },
  });
}

