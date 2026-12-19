"use server";

import { RECORD_DELETION_OFF_MESSAGE } from "@/src/modules/admin/lib/record-deletion";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import path from "node:path";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { resolveStoredFileAbsolutePath, safeStoredFileName, storeUploadedFile } from "@/src/lib/stored-file";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { loadCaseHandlers } from "@/src/modules/cases/data/get-cases";
import {
  APPEAL_RESULT_LABEL,
  canAppeal,
  canChangeCasePerson,
  canEditCaseDetails,
  canEditCaseEntry,
  canRecordOutcome,
  canDeleteCase,
  CLOSED_CASE_EDIT_REASON,
  SEVERITY_LABEL,
  validateCaseDetails,
  type CaseEntryKind,
  type CaseSeverity,
  caseRole,
  CASE_OUTCOME_LABEL,
  CASE_STAGE_LABEL,
  CASES_PERMISSION,
  formatCaseNumber,
  isOpen,
  nextCaseSequence,
  nextStages,
  OUTCOMES_BY_TYPE,
  validateNewCase,
  warningExpiry,
  type AppealResult,
  type CaseOutcome,
  type CaseStage,
  type CaseType,
} from "@/src/modules/cases/lib/case-rules";
import { isBoardWorkforce } from "@/src/modules/workflow/lib/route-resolver";

const CASE_CHANGED_ELSEWHERE =
  "Someone else changed this case while you were working. Refresh the page and try again.";

export type CaseFormState = { status: "idle" | "error" | "success"; message: string; id?: string };

const CASE_FILE_PREFIX = "cases";

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function dateValue(value: string): Date | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00.000Z`) : null;
}

function refresh(caseId?: string) {
  revalidatePath("/cases");
  if (caseId) revalidatePath(`/cases/${caseId}`);
}

async function viewer() {
  const actor = await requireActor();
  if (!actor.ok) return { ok: false as const, message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false as const, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  return {
    ok: true as const,
    actor: actor.actor,
    organizationId,
    canManage: actor.actor.permissions.includes(CASES_PERMISSION),
  };
}

/** Load a case and how this viewer relates to it (manager / employee / none). */
async function loadCase(formData: FormData, who: Extract<Awaited<ReturnType<typeof viewer>>, { ok: true }>) {
  const item = await prisma.employeeCase.findFirst({
    where: { id: text(formData, "caseId"), organizationId: who.organizationId, deletedAt: null },
    include: { employee: { select: { firstName: true, lastName: true, user: { select: { id: true } } } } },
  });
  if (!item) return null;
  const role = caseRole(
    {
      type: item.type as CaseType,
      employeeId: item.employeeId,
      respondentEmployeeId: item.respondentEmployeeId,
      employeeNotifiedAt: item.employeeNotifiedAt?.toISOString() ?? null,
    },
    { employeeId: who.actor.employeeId, canManage: who.canManage },
  );
  return role ? { item, role } : null;
}

async function storeCaseFile(caseId: string, file: File) {
  const fileName = safeStoredFileName(file.name || "document");
  return storeUploadedFile({
    storageKey: path.posix.join(CASE_FILE_PREFIX, caseId, `${Date.now()}-${fileName}`),
    file,
    resolveAbsolutePath: (key) => resolveStoredFileAbsolutePath(key, CASE_FILE_PREFIX),
  });
}

function upload(formData: FormData): File | null {
  const value = formData.get("file");
  return value instanceof File && value.size > 0 ? value : null;
}

async function notify(input: { userIds: (string | null | undefined)[]; title: string; message: string; caseId: string }) {
  const recipients = [...new Set(input.userIds.filter((id): id is string => Boolean(id)))];
  if (!recipients.length) return;
  const { createSystemNotification } = await import("@/src/modules/notifications/services/create-system-notification");
  await createSystemNotification({
    title: input.title,
    message: input.message,
    moduleKey: "hr",
    actionUrl: `/cases/${input.caseId}`,
    relatedType: "EmployeeCase",
    relatedId: input.caseId,
    // Confidential: in-app only, never email.
    recipients: recipients.map((userId) => ({ userId, sendEmail: false })),
  }).catch((error) => console.error("[cases] notify failed:", error));
}

/** HR officers who may see this case (holders of cases.manage who are not a party to it). */
async function caseManagers(organizationId: string, parties: (string | null)[]): Promise<string[]> {
  const handlers = await loadCaseHandlers(organizationId);
  return handlers.filter((h) => !h.employeeId || !parties.includes(h.employeeId)).map((h) => h.id);
}

async function nextNumber(tx: Pick<typeof prisma, "employeeCase">, organizationId: string): Promise<string> {
  const numbers = await tx.employeeCase.findMany({ where: { organizationId }, select: { caseNumber: true } });
  return formatCaseNumber(nextCaseSequence(numbers.map((n) => n.caseNumber)));
}

async function staffMember(organizationId: string, id: string) {
  if (!id) return null;
  const person = await prisma.employee.findUnique({
    where: { id },
    select: { id: true, organizationId: true, isArchived: true, workforceCategory: true, firstName: true, lastName: true, user: { select: { id: true } } },
  });
  if (!person || person.organizationId !== organizationId || person.isArchived || isBoardWorkforce(person.workforceCategory)) return null;
  return person;
}

/** HR opens a disciplinary case or records a grievance on someone's behalf. */
export async function openCase(_previous: CaseFormState, formData: FormData): Promise<CaseFormState> {
  const who = await viewer();
  if (!who.ok) return { status: "error", message: who.message };
  if (!who.canManage) return { status: "error", message: "You don't have access to open cases. Ask an administrator if you need it." };
  const input = {
    type: text(formData, "type"),
    employeeId: text(formData, "employeeId"),
    category: text(formData, "category"),
    severity: text(formData, "severity"),
    summary: text(formData, "summary"),
    details: text(formData, "details"),
    incidentDate: text(formData, "incidentDate"),
    today: todayIsoDate(),
  };
  const problems = validateNewCase(input);
  if (problems.length) return { status: "error", message: problems[0]! };
  const employee = await staffMember(who.organizationId, input.employeeId);
  if (!employee) return { status: "error", message: "Choose a current member of staff." };
  if (employee.id === who.actor.employeeId) return { status: "error", message: "You can't open a case about yourself. Ask another HR officer." };
  const respondentId = input.type === "GRIEVANCE" ? text(formData, "respondentEmployeeId") : "";
  const respondent = respondentId ? await staffMember(who.organizationId, respondentId) : null;
  if (respondentId && (!respondent || respondent.id === employee.id)) return { status: "error", message: "Choose a different person the grievance is about." };

  const metadata = await getAuditRequestMetadata(formData);
  const created = await prisma.$transaction(async (tx) => {
    const row = await tx.employeeCase.create({
      data: {
        organizationId: who.organizationId,
        caseNumber: await nextNumber(tx, who.organizationId),
        type: input.type as CaseType,
        employeeId: employee.id,
        respondentEmployeeId: respondent?.id ?? null,
        category: input.category,
        severity: input.type === "DISCIPLINARY" ? input.severity : null,
        summary: input.summary,
        details: input.details,
        incidentDate: dateValue(input.incidentDate),
        handlerUserId: who.actor.userId,
        raisedByUserId: who.actor.userId,
      },
    });
    await tx.employeeCaseEntry.create({
      data: { caseId: row.id, kind: "STAGE", body: "Case opened.", authorUserId: who.actor.userId },
    });
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "hr",
      action: "CREATE",
      entityType: "EmployeeCase",
      entityId: row.id,
      // Confidential: no names or details in the audit description.
      description: `Opened ${input.type.toLowerCase()} case ${row.caseNumber}.`,
      ...metadata,
    });
    return row;
  });
  refresh(created.id);
  return { status: "success", message: `${created.caseNumber} opened.`, id: created.id };
}

/** HR adds a note, meeting or document; the employee adds a message or document. */
export async function addCaseEntry(_previous: CaseFormState, formData: FormData): Promise<CaseFormState> {
  const who = await viewer();
  if (!who.ok) return { status: "error", message: who.message };
  const found = await loadCase(formData, who);
  if (!found) return { status: "error", message: "We couldn't find this case. It may have been deleted — refresh the page." };
  const { item, role } = found;
  if (!isOpen(item.stage as CaseStage) && role === "employee") return { status: "error", message: "This case is closed." };
  const body = text(formData, "body");
  const file = upload(formData);
  if (body.length < 2 && !file) return { status: "error", message: "Write something or attach a document." };
  const kind = role === "employee" ? "EMPLOYEE" : (["NOTE", "MEETING", "DOCUMENT"].includes(text(formData, "kind")) ? text(formData, "kind") : "NOTE");
  const shared = role === "employee" || formData.get("shared") === "on";
  const occurredAt = role === "manager" && dateValue(text(formData, "occurredOn")) ? dateValue(text(formData, "occurredOn"))! : new Date();

  let stored: Awaited<ReturnType<typeof storeCaseFile>> | null = null;
  if (file) {
    try {
      stored = await storeCaseFile(item.id, file);
    } catch (error) {
      return { status: "error", message: error instanceof Error ? error.message : "The document could not be saved." };
    }
  }
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.employeeCaseEntry.create({
      data: {
        caseId: item.id,
        kind: kind as "NOTE",
        body: body || "Attached a document.",
        occurredAt,
        sharedWithEmployee: shared,
        authorUserId: who.actor.userId,
        ...(stored ? { fileStorageKey: stored.storageKey, fileName: stored.fileName, fileMimeType: stored.mimeType, fileSize: stored.fileSize } : {}),
      },
    });
    await tx.employeeCase.update({ where: { id: item.id }, data: { updatedAt: new Date() } });
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "EmployeeCase",
      entityId: item.id,
      description: `Added a ${kind.toLowerCase()} entry to case ${item.caseNumber}${shared ? " (shared with the employee)" : ""}.`,
      ...metadata,
    });
  });
  if (role === "employee") {
    await notify({
      userIds: item.handlerUserId ? [item.handlerUserId] : await caseManagers(who.organizationId, [item.employeeId, item.respondentEmployeeId]),
      title: `New message on ${item.caseNumber}`,
      message: "The employee added to their case.",
      caseId: item.id,
    });
  } else if (shared && (item.type === "GRIEVANCE" || item.employeeNotifiedAt)) {
    await notify({ userIds: [item.employee.user?.id], title: `Update on your case ${item.caseNumber}`, message: "HR added something to your case.", caseId: item.id });
  }
  refresh(item.id);
  return { status: "success", message: shared && role === "manager" ? "Added and shared with the employee." : "Added." };
}

function personName(person: { firstName: string; lastName: string } | null | undefined): string {
  return person ? `${person.firstName} ${person.lastName}` : "nobody in particular";
}

/**
 * HR corrects the case details while the case is open (same permission as
 * opening one). What changed, with the earlier values, goes on the case's own
 * HR-only timeline; the audit log records which fields changed (no details,
 * the case is confidential).
 */
export async function updateCaseDetails(_previous: CaseFormState, formData: FormData): Promise<CaseFormState> {
  const who = await viewer();
  if (!who.ok) return { status: "error", message: who.message };
  if (!who.canManage) return { status: "error", message: "You don't have access to change cases. Ask an administrator if you need it." };
  const found = await loadCase(formData, who);
  if (!found || found.role !== "manager") return { status: "error", message: "We couldn't find this case. It may have been deleted — refresh the page." };
  const { item } = found;
  if (!canEditCaseDetails(item.stage as CaseStage)) return { status: "error", message: CLOSED_CASE_EDIT_REASON };
  const type = item.type as CaseType;
  const input = {
    category: text(formData, "category"),
    severity: type === "DISCIPLINARY" ? text(formData, "severity") : "",
    summary: text(formData, "summary"),
    details: text(formData, "details"),
    incidentDate: text(formData, "incidentDate"),
    today: todayIsoDate(),
  };
  const problems = validateCaseDetails(type, input);
  if (problems.length) return { status: "error", message: problems[0]! };

  const personEditable = canChangeCasePerson({
    type,
    stage: item.stage as CaseStage,
    employeeNotifiedAt: item.employeeNotifiedAt?.toISOString() ?? null,
    sourceTicketId: item.sourceTicketId,
  });
  const requestedEmployeeId = text(formData, "employeeId") || item.employeeId;
  if (requestedEmployeeId !== item.employeeId && !personEditable) {
    return { status: "error", message: "The person can't be changed now: the case has moved on or they have been told. Delete the case and open a new one instead." };
  }
  const employee = requestedEmployeeId === item.employeeId ? null : await staffMember(who.organizationId, requestedEmployeeId);
  if (requestedEmployeeId !== item.employeeId && !employee) return { status: "error", message: "Choose a current member of staff." };
  if (requestedEmployeeId === who.actor.employeeId) return { status: "error", message: "You can't handle a case about yourself. Ask another HR officer." };
  const employeeId = employee?.id ?? item.employeeId;

  let respondentId = item.respondentEmployeeId;
  let respondentName: string | null = null;
  if (type === "GRIEVANCE" && formData.has("respondentEmployeeId")) {
    const requested = text(formData, "respondentEmployeeId") || null;
    if (requested !== item.respondentEmployeeId) {
      if (requested) {
        const respondent = await staffMember(who.organizationId, requested);
        if (!respondent || respondent.id === employeeId) return { status: "error", message: "Choose a different person the grievance is about." };
        if (respondent.id === who.actor.employeeId) return { status: "error", message: "You can't handle a grievance about yourself. Ask another HR officer." };
        respondentName = personName(respondent);
      }
      respondentId = requested;
    }
  }
  if (respondentId && respondentId === employeeId) return { status: "error", message: "The person who raised the grievance can't also be the person it is about." };

  const before = {
    category: item.category,
    severity: item.severity ?? "",
    summary: item.summary,
    details: item.details,
    incidentDate: item.incidentDate ? item.incidentDate.toISOString().slice(0, 10) : "",
  };
  const changes: string[] = [];
  const changedFields: string[] = [];
  if (input.summary !== before.summary) {
    changedFields.push("summary");
    changes.push(`Summary was "${before.summary}".`);
  }
  if (input.category !== before.category) {
    changedFields.push("category");
    changes.push(`Category was ${before.category}.`);
  }
  if (input.severity !== before.severity) {
    changedFields.push("severity");
    changes.push(`How serious was ${SEVERITY_LABEL[before.severity as CaseSeverity] ?? "not set"}.`);
  }
  if (input.incidentDate !== before.incidentDate) {
    changedFields.push("incidentDate");
    changes.push(`When it happened was ${before.incidentDate || "not set"}.`);
  }
  if (input.details !== before.details) {
    changedFields.push("details");
    changes.push(`What happened was:\n${before.details}`);
  }
  if (employeeId !== item.employeeId) {
    changedFields.push("employee");
    changes.push(`${type === "DISCIPLINARY" ? "Employee" : "Raised by"} was ${personName(item.employee)}, now ${personName(employee)}.`);
  }
  if (respondentId !== item.respondentEmployeeId) {
    changedFields.push("respondent");
    changes.push(`The grievance is now about ${respondentName ?? "nobody in particular"}.`);
  }
  if (!changes.length) return { status: "success", message: "Nothing changed." };

  const metadata = await getAuditRequestMetadata(formData);
  try {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.employeeCase.updateMany({
        where: { id: item.id, stage: item.stage, deletedAt: null },
        data: {
          category: input.category,
          severity: type === "DISCIPLINARY" ? input.severity : null,
          summary: input.summary,
          details: input.details,
          incidentDate: dateValue(input.incidentDate),
          employeeId,
          respondentEmployeeId: respondentId,
        },
      });
      if (updated.count !== 1) throw new Error(CASE_CHANGED_ELSEWHERE);
      await tx.employeeCaseEntry.create({
        data: {
          caseId: item.id,
          kind: "STAGE",
          body: `Case details corrected. ${changes.join(" ")}`,
          sharedWithEmployee: false,
          authorUserId: who.actor.userId,
        },
      });
      await recordAuditEvent(tx, {
        userId: who.actor.userId,
        organizationId: who.organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "EmployeeCase",
        entityId: item.id,
        // Confidential: which fields changed, not what they say.
        description: `Corrected the details of case ${item.caseNumber} (${changedFields.join(", ")}).`,
        newValues: { changedFields },
        ...metadata,
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === CASE_CHANGED_ELSEWHERE) {
      return { status: "error", message: CASE_CHANGED_ELSEWHERE };
    }
    throw error;
  }
  refresh(item.id);
  return { status: "success", message: "Case details saved. The change is noted on the timeline." };
}

/**
 * The author (or an HR case manager, for HR entries) corrects a timeline
 * entry's text. The entry shows "Edited"; the earlier text is kept on an
 * HR-only timeline line. The audit log records only that the entry was
 * edited (the case is confidential).
 */
export async function editCaseEntry(_previous: CaseFormState, formData: FormData): Promise<CaseFormState> {
  const who = await viewer();
  if (!who.ok) return { status: "error", message: who.message };
  const found = await loadCase(formData, who);
  if (!found) return { status: "error", message: "We couldn't find this case. It may have been deleted — refresh the page." };
  const { item, role } = found;
  const entry = await prisma.employeeCaseEntry.findFirst({
    where: { id: text(formData, "entryId"), caseId: item.id, ...(role === "employee" ? { sharedWithEmployee: true } : {}) },
    select: { id: true, kind: true, body: true, authorUserId: true, fileName: true },
  });
  if (!entry) return { status: "error", message: "We couldn't find this entry. It may have been deleted — refresh the page." };
  if (!canEditCaseEntry({ kind: entry.kind as CaseEntryKind, authorUserId: entry.authorUserId }, { userId: who.actor.userId, role }, item.stage as CaseStage)) {
    return {
      status: "error",
      message: role === "employee" ? "You can only change your own messages while the case is open." : "Stage, outcome and appeal lines follow the case and can't be changed here.",
    };
  }
  const body = text(formData, "body");
  if (body.length < 2 && !entry.fileName) return { status: "error", message: "Write something, or keep the entry as it was." };
  if (body === entry.body) return { status: "success", message: "Nothing changed." };

  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.employeeCaseEntry.update({ where: { id: entry.id }, data: { body: body || "Attached a document." } });
    await tx.employeeCaseEntry.create({
      data: {
        caseId: item.id,
        kind: "STAGE",
        body: `An entry was edited. Earlier text:\n${entry.body}`,
        sharedWithEmployee: false,
        authorUserId: who.actor.userId,
      },
    });
    await tx.employeeCase.update({ where: { id: item.id }, data: { updatedAt: new Date() } });
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "EmployeeCaseEntry",
      entityId: entry.id,
      // Confidential: which entry was edited, never what it says.
      description: `Edited a ${entry.kind.toLowerCase()} entry on case ${item.caseNumber}.`,
      newValues: { entryId: entry.id, edited: true },
      ...metadata,
    });
  });
  refresh(item.id);
  return { status: "success", message: "Entry updated." };
}

/** HR moves the case on (investigation, hearing, withdrawn, closed). */
export async function moveCaseStage(_previous: CaseFormState, formData: FormData): Promise<CaseFormState> {
  const who = await viewer();
  if (!who.ok) return { status: "error", message: who.message };
  const found = await loadCase(formData, who);
  if (!found || found.role !== "manager") return { status: "error", message: "We couldn't find this case. It may have been deleted — refresh the page." };
  const { item } = found;
  const to = text(formData, "stage") as CaseStage;
  if (!nextStages(item.stage as CaseStage).includes(to)) return { status: "error", message: "The case can't move to that stage from here." };
  const note = text(formData, "note");
  if (to === "WITHDRAWN" && note.length < 3) return { status: "error", message: "Say why the case is withdrawn." };
  const hearingAt = to === "HEARING" ? new Date(text(formData, "hearingAt")) : null;
  if (to === "HEARING" && (!hearingAt || Number.isNaN(hearingAt.getTime()))) return { status: "error", message: "Enter the hearing date and time." };
  const shareHearing = to === "HEARING" && formData.get("shared") === "on";

  const metadata = await getAuditRequestMetadata(formData);
  try {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.employeeCase.updateMany({
        where: { id: item.id, stage: item.stage },
        data: {
          stage: to,
          ...(hearingAt ? { hearingAt } : {}),
          ...(to === "CLOSED" || to === "WITHDRAWN" ? { closedAt: new Date() } : {}),
          ...(shareHearing && !item.employeeNotifiedAt ? { employeeNotifiedAt: new Date() } : {}),
        },
      });
      if (updated.count !== 1) throw new Error(CASE_CHANGED_ELSEWHERE);
      const when = hearingAt ? ` Hearing on ${hearingAt.toISOString().slice(0, 16).replace("T", " ")}.` : "";
      await tx.employeeCaseEntry.create({
        data: {
          caseId: item.id,
          kind: "STAGE",
          body: `Moved to ${CASE_STAGE_LABEL[to]}.${when}${note ? ` ${note}` : ""}`,
          sharedWithEmployee: shareHearing || ((to === "CLOSED" || to === "WITHDRAWN") && (item.type === "GRIEVANCE" || Boolean(item.employeeNotifiedAt))),
          authorUserId: who.actor.userId,
        },
      });
      await recordAuditEvent(tx, {
        userId: who.actor.userId,
        organizationId: who.organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "EmployeeCase",
        entityId: item.id,
        description: `Moved case ${item.caseNumber} from ${CASE_STAGE_LABEL[item.stage as CaseStage]} to ${CASE_STAGE_LABEL[to]}.`,
        ...metadata,
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === CASE_CHANGED_ELSEWHERE) {
      return { status: "error", message: CASE_CHANGED_ELSEWHERE };
    }
    throw error;
  }
  if (shareHearing || ((to === "CLOSED" || to === "WITHDRAWN") && (item.type === "GRIEVANCE" || item.employeeNotifiedAt))) {
    await notify({
      userIds: [item.employee.user?.id],
      title: to === "HEARING" ? `Hearing arranged: ${item.caseNumber}` : `Your case ${item.caseNumber} is ${CASE_STAGE_LABEL[to].toLowerCase()}`,
      message: to === "HEARING" ? "Open your case for the date and time." : "Open your case for details.",
      caseId: item.id,
    });
  }
  refresh(item.id);
  return { status: "success", message: `Moved to ${CASE_STAGE_LABEL[to]}.` };
}

/** HR tells the employee about a disciplinary case (they can then see what is shared). */
export async function notifyCaseEmployee(_previous: CaseFormState, formData: FormData): Promise<CaseFormState> {
  const who = await viewer();
  if (!who.ok) return { status: "error", message: who.message };
  const found = await loadCase(formData, who);
  if (!found || found.role !== "manager") return { status: "error", message: "We couldn't find this case. It may have been deleted — refresh the page." };
  const { item } = found;
  if (item.employeeNotifiedAt) return { status: "error", message: "The employee has already been told." };
  const message = text(formData, "message");
  if (message.length < 10) return { status: "error", message: "Write what the employee should know (at least a sentence)." };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.employeeCase.update({ where: { id: item.id }, data: { employeeNotifiedAt: new Date() } });
    await tx.employeeCaseEntry.create({
      data: { caseId: item.id, kind: "NOTE", body: message, sharedWithEmployee: true, authorUserId: who.actor.userId },
    });
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "EmployeeCase",
      entityId: item.id,
      description: `Told the employee about case ${item.caseNumber}.`,
      ...metadata,
    });
  });
  await notify({ userIds: [item.employee.user?.id], title: `HR has opened a case: ${item.caseNumber}`, message: "Open it to read what HR has shared with you.", caseId: item.id });
  refresh(item.id);
  return { status: "success", message: "The employee has been told and can now see what you share." };
}

/** HR records the outcome (warnings get an expiry date). The employee is always told. */
export async function recordCaseOutcome(_previous: CaseFormState, formData: FormData): Promise<CaseFormState> {
  const who = await viewer();
  if (!who.ok) return { status: "error", message: who.message };
  const found = await loadCase(formData, who);
  if (!found || found.role !== "manager") return { status: "error", message: "We couldn't find this case. It may have been deleted — refresh the page." };
  const { item } = found;
  if (!canRecordOutcome(item.stage as CaseStage)) return { status: "error", message: "An outcome can't be recorded at this stage." };
  const outcome = text(formData, "outcome") as CaseOutcome;
  if (!OUTCOMES_BY_TYPE[item.type as CaseType].includes(outcome)) return { status: "error", message: "Choose an outcome." };
  const note = text(formData, "note");
  if (note.length < 10) return { status: "error", message: "Explain the decision (the employee will read this)." };
  const today = todayIsoDate();
  const expiresText = text(formData, "warningExpiresOn") || warningExpiry(outcome, today) || "";
  const warningExpiresOn = warningExpiry(outcome, today) ? dateValue(expiresText) : null;
  if (warningExpiry(outcome, today) && (!warningExpiresOn || expiresText <= today)) return { status: "error", message: "The warning needs an expiry date after today." };

  const metadata = await getAuditRequestMetadata(formData);
  try {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.employeeCase.updateMany({
        where: { id: item.id, stage: item.stage },
        data: {
          stage: "OUTCOME",
          outcome,
          outcomeNote: note,
          outcomeAt: new Date(),
          warningExpiresOn,
          employeeNotifiedAt: item.employeeNotifiedAt ?? new Date(),
        },
      });
      if (updated.count !== 1) throw new Error(CASE_CHANGED_ELSEWHERE);
      const expiry = warningExpiresOn ? ` Live until ${expiresText}.` : "";
      await tx.employeeCaseEntry.create({
        data: {
          caseId: item.id,
          kind: "OUTCOME",
          body: `Outcome: ${CASE_OUTCOME_LABEL[outcome]}.${expiry} ${note}`,
          sharedWithEmployee: true,
          authorUserId: who.actor.userId,
        },
      });
      await recordAuditEvent(tx, {
        userId: who.actor.userId,
        organizationId: who.organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "EmployeeCase",
        entityId: item.id,
        description: `Recorded outcome "${CASE_OUTCOME_LABEL[outcome]}" on case ${item.caseNumber}.`,
        ...metadata,
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === CASE_CHANGED_ELSEWHERE) {
      return { status: "error", message: CASE_CHANGED_ELSEWHERE };
    }
    throw error;
  }
  await notify({ userIds: [item.employee.user?.id], title: `Outcome of your case ${item.caseNumber}`, message: "Open your case to read the decision and how to appeal.", caseId: item.id });
  refresh(item.id);
  return { status: "success", message: `Outcome recorded: ${CASE_OUTCOME_LABEL[outcome]}.` };
}

/** The employee (within the appeal window) or HR (for them) appeals the outcome. */
export async function appealCase(_previous: CaseFormState, formData: FormData): Promise<CaseFormState> {
  const who = await viewer();
  if (!who.ok) return { status: "error", message: who.message };
  const found = await loadCase(formData, who);
  if (!found) return { status: "error", message: "We couldn't find this case. It may have been deleted — refresh the page." };
  const { item, role } = found;
  const today = todayIsoDate();
  const allowed =
    role === "manager"
      ? item.stage === "OUTCOME"
      : canAppeal({ stage: item.stage as CaseStage, outcome: item.outcome as CaseOutcome | null, outcomeAt: item.outcomeAt?.toISOString() ?? null }, today);
  if (!allowed) return { status: "error", message: "This outcome can no longer be appealed." };
  const reason = text(formData, "reason");
  if (reason.length < 10) return { status: "error", message: "Explain why you are appealing." };
  const metadata = await getAuditRequestMetadata(formData);
  try {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.employeeCase.updateMany({
        where: { id: item.id, stage: "OUTCOME" },
        data: { stage: "APPEAL", appealedAt: new Date(), appealReason: reason },
      });
      if (updated.count !== 1) throw new Error(CASE_CHANGED_ELSEWHERE);
      await tx.employeeCaseEntry.create({
        data: { caseId: item.id, kind: "APPEAL", body: `Appeal: ${reason}`, sharedWithEmployee: true, authorUserId: who.actor.userId },
      });
      await recordAuditEvent(tx, {
        userId: who.actor.userId,
        organizationId: who.organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "EmployeeCase",
        entityId: item.id,
        description: `Appeal lodged on case ${item.caseNumber}.`,
        ...metadata,
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === CASE_CHANGED_ELSEWHERE) {
      return { status: "error", message: CASE_CHANGED_ELSEWHERE };
    }
    throw error;
  }
  if (role === "employee") {
    await notify({
      userIds: await caseManagers(who.organizationId, [item.employeeId, item.respondentEmployeeId]),
      title: `Appeal on ${item.caseNumber}`,
      message: "The employee appealed the outcome.",
      caseId: item.id,
    });
  }
  refresh(item.id);
  return { status: "success", message: "Appeal lodged. HR will arrange an appeal and tell you the result." };
}

/** HR records the appeal decision and closes the case. */
export async function decideCaseAppeal(_previous: CaseFormState, formData: FormData): Promise<CaseFormState> {
  const who = await viewer();
  if (!who.ok) return { status: "error", message: who.message };
  const found = await loadCase(formData, who);
  if (!found || found.role !== "manager") return { status: "error", message: "We couldn't find this case. It may have been deleted — refresh the page." };
  const { item } = found;
  if (item.stage !== "APPEAL") return { status: "error", message: "There is no appeal to decide." };
  const result = text(formData, "result") as AppealResult;
  if (!(result in APPEAL_RESULT_LABEL)) return { status: "error", message: "Choose the appeal result." };
  const note = text(formData, "note");
  if (note.length < 10) return { status: "error", message: "Explain the appeal decision." };
  const newOutcome = result === "VARIED" ? (text(formData, "newOutcome") as CaseOutcome) : null;
  if (result === "VARIED" && (!newOutcome || !OUTCOMES_BY_TYPE[item.type as CaseType].includes(newOutcome))) {
    return { status: "error", message: "Choose the changed outcome." };
  }
  const today = todayIsoDate();
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.employeeCase.update({
      where: { id: item.id },
      data: {
        stage: "CLOSED",
        closedAt: new Date(),
        appealResult: result,
        appealNote: note,
        appealDecidedAt: new Date(),
        ...(newOutcome
          ? { outcome: newOutcome, warningExpiresOn: warningExpiry(newOutcome, today) ? dateValue(warningExpiry(newOutcome, today)!) : null }
          : {}),
      },
    });
    await tx.employeeCaseEntry.create({
      data: {
        caseId: item.id,
        kind: "APPEAL",
        body: `Appeal decided: ${APPEAL_RESULT_LABEL[result]}${newOutcome ? ` (now ${CASE_OUTCOME_LABEL[newOutcome]})` : ""}. ${note}`,
        sharedWithEmployee: true,
        authorUserId: who.actor.userId,
      },
    });
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "EmployeeCase",
      entityId: item.id,
      description: `Decided the appeal on case ${item.caseNumber}: ${APPEAL_RESULT_LABEL[result]}.`,
      ...metadata,
    });
  });
  await notify({ userIds: [item.employee.user?.id], title: `Appeal decided: ${item.caseNumber}`, message: "Open your case to read the decision.", caseId: item.id });
  refresh(item.id);
  return { status: "success", message: `Appeal decided: ${APPEAL_RESULT_LABEL[result]}. The case is closed.` };
}

/** HR changes who handles the case. */
export async function assignCaseHandler(_previous: CaseFormState, formData: FormData): Promise<CaseFormState> {
  const who = await viewer();
  if (!who.ok) return { status: "error", message: who.message };
  const found = await loadCase(formData, who);
  if (!found || found.role !== "manager") return { status: "error", message: "We couldn't find this case. It may have been deleted — refresh the page." };
  const { item } = found;
  const handlerUserId = text(formData, "handlerUserId");
  const managers = await caseManagers(who.organizationId, [item.employeeId, item.respondentEmployeeId]);
  if (!managers.includes(handlerUserId)) return { status: "error", message: "Choose an HR officer who is not part of this case." };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.employeeCase.update({ where: { id: item.id }, data: { handlerUserId } });
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "EmployeeCase",
      entityId: item.id,
      description: `Assigned case ${item.caseNumber}.`,
      ...metadata,
    });
  });
  if (handlerUserId !== who.actor.userId) {
    await notify({ userIds: [handlerUserId], title: `Case assigned to you: ${item.caseNumber}`, message: "A confidential case was assigned to you.", caseId: item.id });
  }
  refresh(item.id);
  return { status: "success", message: "Handler changed." };
}

/**
 * HR deletes a case opened in error or for testing (a reason is required).
 * Soft delete: it disappears for everyone, including the employee; the case,
 * its timeline and documents are kept for the audit trail.
 */
export async function deleteCase(_previous: CaseFormState, formData: FormData): Promise<CaseFormState> {
  const who = await viewer();
  if (!who.ok) return { status: "error", message: who.message };
  const found = await loadCase(formData, who);
  if (!found || !canDeleteCase(found.role, { userId: who.actor.userId, canManage: who.canManage }, found.item.raisedByUserId)) {
    return { status: "error", message: "We couldn't find this case. It may have been deleted — refresh the page." };
  }
  const { item } = found;
  if (!(await isRecordDeletionAllowed(who.organizationId))) return { status: "error", message: RECORD_DELETION_OFF_MESSAGE };
  const reason = text(formData, "reason");
  if (reason.length < 3) return { status: "error", message: "Say why the case is being deleted." };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.employeeCase.update({
      where: { id: item.id },
      data: { deletedAt: new Date(), deletedByUserId: who.actor.userId, deleteReason: reason },
    });
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "hr",
      action: "DELETE",
      entityType: "EmployeeCase",
      entityId: item.id,
      // Confidential: the reason stays on the case row, not in the audit text.
      description: `Deleted case ${item.caseNumber} (made in error or for testing).`,
      ...metadata,
    });
  });
  refresh(item.id);
  return { status: "success", message: `${item.caseNumber} deleted.` };
}

/**
 * HR opens a formal grievance from a confidential "grievance or workplace
 * concern" help request: the case carries the requester, subject and first
 * message, links back to the request, and the request says so in its thread.
 * Only a confidential handler who can see the request and holds cases.manage.
 */
export async function openCaseFromRequest(_previous: CaseFormState, formData: FormData): Promise<CaseFormState> {
  const who = await viewer();
  if (!who.ok) return { status: "error", message: who.message };
  if (!who.canManage || !who.actor.permissions.includes("desk.confidential")) {
    return { status: "error", message: "Only HR officers with case access can open a formal grievance." };
  }
  const ticketId = text(formData, "ticketId");
  const ticket = await prisma.helpDeskTicket.findFirst({
    where: { id: ticketId, organizationId: who.organizationId, deletedAt: null, confidential: true, category: "CONFIDENTIAL_GRIEVANCE" },
    select: {
      id: true,
      number: true,
      subject: true,
      requesterUserId: true,
      requesterEmployeeId: true,
      assigneeUserId: true,
      createdAt: true,
      messages: { where: { kind: "REQUEST" }, orderBy: { createdAt: "asc" }, take: 1, select: { body: true } },
    },
  });
  if (!ticket) return { status: "error", message: "Only a confidential grievance request can become a formal grievance." };
  if (ticket.requesterUserId === who.actor.userId) return { status: "error", message: "You can't open a case from your own request." };
  if (ticket.assigneeUserId && ticket.assigneeUserId !== who.actor.userId) {
    return { status: "error", message: "This request is assigned to another HR officer." };
  }
  const existing = await prisma.employeeCase.findFirst({ where: { sourceTicketId: ticket.id, deletedAt: null }, select: { id: true, caseNumber: true } });
  if (existing) return { status: "success", message: `Already opened as ${existing.caseNumber}.`, id: existing.id };
  const employee = await staffMember(who.organizationId, ticket.requesterEmployeeId ?? "");
  if (!employee) return { status: "error", message: "The person who raised it is not a current member of staff." };

  const category = text(formData, "category") || "Other";
  const metadata = await getAuditRequestMetadata(formData);
  const created = await prisma.$transaction(async (tx) => {
    const row = await tx.employeeCase.create({
      data: {
        organizationId: who.organizationId,
        caseNumber: await nextNumber(tx, who.organizationId),
        type: "GRIEVANCE",
        employeeId: employee.id,
        category,
        summary: ticket.subject.slice(0, 160),
        details: ticket.messages[0]?.body || ticket.subject,
        incidentDate: null,
        handlerUserId: who.actor.userId,
        raisedByUserId: ticket.requesterUserId,
        sourceTicketId: ticket.id,
      },
    });
    await tx.employeeCaseEntry.create({
      data: {
        caseId: row.id,
        kind: "STAGE",
        body: `Opened as a formal grievance from help request ${ticket.number}.`,
        sharedWithEmployee: true,
        authorUserId: who.actor.userId,
      },
    });
    await tx.helpDeskMessage.create({
      data: {
        ticketId: ticket.id,
        kind: "EVENT",
        eventType: "FORMAL_CASE",
        body: `HR opened this as a formal grievance: ${row.caseNumber}. It continues in Cases.`,
        authorUserId: who.actor.userId,
        visibleToRequester: true,
      },
    });
    await tx.helpDeskTicket.update({ where: { id: ticket.id }, data: { lastActivityAt: new Date() } });
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "hr",
      action: "CREATE",
      entityType: "EmployeeCase",
      entityId: row.id,
      description: `Opened grievance case ${row.caseNumber} from confidential help request ${ticket.number}.`,
      ...metadata,
    });
    return row;
  });
  await notify({
    userIds: [ticket.requesterUserId],
    title: `Your concern is now a formal grievance: ${created.caseNumber}`,
    message: "HR opened a formal grievance. You can follow it in Cases.",
    caseId: created.id,
  });
  refresh(created.id);
  revalidatePath("/messages", "layout");
  return { status: "success", message: `${created.caseNumber} opened from ${ticket.number}.`, id: created.id };
}
