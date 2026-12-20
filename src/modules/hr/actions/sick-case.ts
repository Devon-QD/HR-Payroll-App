"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { assertSession } from "@/src/modules/auth/lib/assert-session";
import { refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";
import { deleteLeaveAttachmentFile, storeLeaveAttachmentFile } from "@/src/modules/hr/lib/store-leave-attachment";
import { MEDICAL_PERMISSION, proposeSickDecision, withdrawSickDecision } from "@/src/modules/hr/services/sick-decisions";
import { deleteNisClaim, saveNisClaim, type ClaimActor } from "@/src/modules/hr/services/sick-nis-claims";
import { closeSickCase, recordSickCaseReview, reopenSickCase } from "@/src/modules/hr/services/sick-case-lifecycle";
import { todayIsoDate } from "@/src/lib/today";
import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";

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

/** HR (medical) or payroll keep NIS sickness claims; only payroll confirms amounts. */
async function claimActor(): Promise<ClaimActor | null> {
  const user = await assertSession().catch(() => null);
  const capabilities = user ? await getUserCapabilities() : null;
  if (!user || !capabilities) return null;
  const canManagePayroll = capabilities.can("payroll.manage");
  if (!canManagePayroll && !capabilities.can(MEDICAL_PERMISSION)) return null;
  return { userId: user.id, organizationId: user.organizationId, audit: await getAuditRequestMetadata(), canManagePayroll };
}

const money = (v: unknown) => {
  if (v == null || v === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : NaN;
};

export async function saveSickNisClaim(input: {
  caseId: string;
  claimId: string | null;
  status: string;
  coversFrom: string;
  coversTo: string;
  reference: string;
  submittedOn: string;
  decidedOn: string;
  confirmedAmount: string;
  note: string;
}): Promise<Result<{ claimId: string; note: string | null }>> {
  const actor = await claimActor();
  if (!actor) return refuse("Only HR officers who decide sick leave, or payroll, keep NIS claims.");
  if (typeof input?.caseId !== "string") return refuse("Check the claim.");
  const result = await saveNisClaim(actor, {
    caseId: input.caseId,
    claimId: text(input.claimId, 60),
    status: text(input.status, 20) ?? "",
    coversFrom: text(input.coversFrom, 10) ?? "",
    coversTo: text(input.coversTo, 10) ?? "",
    reference: text(input.reference, 80),
    submittedOn: text(input.submittedOn, 10),
    decidedOn: text(input.decidedOn, 10),
    confirmedAmount: money(input.confirmedAmount),
    note: text(input.note, 300),
  });
  if (result.ok) refresh(input.caseId);
  return result;
}

export async function deleteSickNisClaim(input: { caseId: string; claimId: string }): Promise<Result> {
  const actor = await claimActor();
  if (!actor) return refuse("Only HR officers who decide sick leave, or payroll, keep NIS claims.");
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return refuse(deletion.message);
  const result = await deleteNisClaim(actor, { caseId: text(input?.caseId, 60) ?? "", claimId: text(input?.claimId, 60) ?? "" });
  if (result.ok) refresh(input.caseId);
  return result;
}

export async function reviewSickCase(input: { caseId: string; note: string }): Promise<Result> {
  const actor = await medicalActor();
  if (!actor) return refuse("Only people who may open medical documents review sick leave cases.");
  const result = await recordSickCaseReview(actor, { caseId: text(input?.caseId, 60) ?? "", note: text(input?.note, 500) });
  if (result.ok) refresh(input.caseId);
  return result;
}

export async function closeSickLeaveCase(input: { caseId: string; reason: string }): Promise<Result> {
  const actor = await medicalActor();
  if (!actor) return refuse("Only people who may open medical documents close sick leave cases.");
  const result = await closeSickCase(actor, { caseId: text(input?.caseId, 60) ?? "", reason: text(input?.reason, 500), today: todayIsoDate() });
  if (result.ok) refresh(input.caseId);
  return result;
}

export async function reopenSickLeaveCase(input: { caseId: string; reason: string }): Promise<Result> {
  const actor = await medicalActor();
  if (!actor) return refuse("Only people who may open medical documents reopen sick leave cases.");
  const result = await reopenSickCase(actor, { caseId: text(input?.caseId, 60) ?? "", reason: text(input?.reason, 500) });
  if (result.ok) refresh(input.caseId);
  return result;
}
