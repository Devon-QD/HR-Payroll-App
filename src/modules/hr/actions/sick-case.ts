"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { assertSession } from "@/src/modules/auth/lib/assert-session";
import { refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";
import { deleteLeaveAttachmentFile, storeLeaveAttachmentFile } from "@/src/modules/hr/lib/store-leave-attachment";
import { MEDICAL_PERMISSION, proposeSickDecision, withdrawSickDecision } from "@/src/modules/hr/services/sick-decisions";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const day = (v: unknown) => (typeof v === "string" && ISO.test(v) && !Number.isNaN(Date.parse(v)) ? new Date(`${v}T00:00:00.000Z`) : null);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) || null : null);

/** Signed in and holding leave.medical.view. */
async function medicalActor(): Promise<Actor | null> {
  const user = await assertSession().catch(() => null);
  const capabilities = user ? await getUserCapabilities() : null;
  if (!user || !capabilities?.can(MEDICAL_PERMISSION)) return null;
  return { userId: user.id, organizationId: user.organizationId, audit: await getAuditRequestMetadata() };
}

function refresh(caseId: string) {
  revalidatePath(`/people/leave/sick-cases/${caseId}`);
  revalidatePath("/people/leave/approvals");
}

export type DecisionInput = {
  caseId: string;
  periods: { from: string; to: string; payClassId: string; stageNumber: number | null }[];
  reason: string;
  outside: { name: string; reference: string; decidedOn: string } | null;
};

export async function decideSickCase(input: DecisionInput): Promise<Result<{ decisionId: string; applied: boolean }>> {
  const actor = await medicalActor();
  if (!actor) return refuse("Only people who may open medical documents decide extended sick leave. Ask an administrator.");
  if (typeof input?.caseId !== "string" || !Array.isArray(input.periods) || input.periods.length > 60) return refuse("Check the periods.");
  const periods = input.periods.map((p) => ({
    from: String(p?.from ?? ""),
    to: String(p?.to ?? ""),
    payClassId: String(p?.payClassId ?? ""),
    stageNumber: typeof p?.stageNumber === "number" && Number.isInteger(p.stageNumber) && p.stageNumber > 0 ? p.stageNumber : null,
  }));
  const outside = input.outside ? { name: text(input.outside.name, 200) ?? "", reference: text(input.outside.reference, 120), decidedOn: day(input.outside.decidedOn) } : null;
  const result = await proposeSickDecision(actor, { caseId: input.caseId, periods, reason: text(input.reason, 1000), outside });
  if (result.ok) refresh(input.caseId);
  return result;
}

export async function withdrawSickCaseDecision(input: { decisionId: string; caseId: string }): Promise<Result> {
  const actor = await medicalActor();
  if (!actor) return refuse("You don't have access to do this. Ask an administrator if you need it.");
  const result = await withdrawSickDecision(actor, String(input.decisionId));
  if (result.ok) refresh(String(input.caseId));
  return result;
}

export async function addSickCaseDocument(formData: FormData): Promise<Result> {
  const actor = await medicalActor();
  if (!actor) return refuse("Only people who may open medical documents add them to a case.");
  const caseId = String(formData.get("caseId") ?? "");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return refuse("Choose the file to add.");
  const coversFrom = day(formData.get("coversFrom"));
  const coversTo = day(formData.get("coversTo"));
  if (coversFrom && coversTo && coversTo < coversFrom) return refuse("The certificate ends before it starts.");
  const kindValue = String(formData.get("kindId") ?? "");
  const sickCase = await prisma.sickCase.findFirst({ where: { id: caseId, organizationId: actor.organizationId }, select: { id: true, caseNumber: true, employee: { select: { id: true, employeeNumber: true, firstName: true, lastName: true } } } });
  if (!sickCase) return refuse("We couldn't find this sick leave case. Refresh the page.");
  const kind = kindValue ? await prisma.leaveDocumentKind.findFirst({ where: { id: kindValue, organizationId: actor.organizationId }, select: { id: true } }) : null;
  if (kindValue && !kind) return refuse("Choose a document kind from the list.");
  let stored;
  try {
    stored = await storeLeaveAttachmentFile({ employee: sickCase.employee, leaveRequestId: `case-${sickCase.id}`, file });
  } catch (error) {
    return refuse(error instanceof Error ? error.message : "The file could not be saved.");
  }
  await prisma.$transaction(async (tx) => {
    const row = await tx.sickCaseDocument.create({
      data: { caseId: sickCase.id, kindId: kind?.id ?? null, fileName: stored.fileName, storageKey: stored.storageKey, mimeType: stored.mimeType, fileSize: stored.fileSize, coversFrom, coversTo, uploadedByUserId: actor.userId },
      select: { id: true },
    });
    await tx.auditEvent.create({
      data: { userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "UPDATE", entityType: "SickCase", entityId: sickCase.id, description: `Added a document to sick leave case ${sickCase.caseNumber}.`, newValues: { documentId: row.id, fileName: stored.fileName }, ...actor.audit },
    });
  });
  refresh(sickCase.id);
  return { ok: true, message: "Document added." };
}

export async function deleteSickCaseDocument(input: { documentId: string }): Promise<Result> {
  const actor = await medicalActor();
  if (!actor) return refuse("You don't have access to do this. Ask an administrator if you need it.");
  const row = await prisma.sickCaseDocument.findFirst({ where: { id: String(input.documentId), sickCase: { organizationId: actor.organizationId } }, select: { id: true, fileName: true, storageKey: true, caseId: true, sickCase: { select: { caseNumber: true } } } });
  if (!row) return refuse("This document is already gone. Refresh the page.");
  await prisma.$transaction(async (tx) => {
    await tx.sickCaseDocument.delete({ where: { id: row.id } });
    await tx.auditEvent.create({
      data: { userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "DELETE", entityType: "SickCase", entityId: row.caseId, description: `Deleted document “${row.fileName}” from sick leave case ${row.sickCase.caseNumber}.`, oldValues: { documentId: row.id, fileName: row.fileName }, ...actor.audit },
    });
  });
  await deleteLeaveAttachmentFile(row.storageKey);
  refresh(row.caseId);
  return { ok: true, message: "Document deleted." };
}
