"use server";

import { refresh, revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  documentInSentence,
  isDocumentKind,
  newExpiryProblem,
  type DocumentKind,
} from "@/src/modules/hr/lib/document-expiry";
import { EMPLOYEE_FILE_FROZEN_MESSAGE, isEmployeeFileFrozen } from "@/src/modules/hr/lib/employee-file-editable";
import { renewDocument, RenewalRefused, undoRenewal } from "@/src/modules/hr/services/renew-document";

export type ExpiringDocumentState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
  /** The new entry, so it can be taken back. */
  newId?: string;
};

const FAILED = "It couldn't be saved. Please try again.";
const NO_ORGANIZATION = "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.";

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function isoDate(formData: FormData, key: string): string | null {
  const value = text(formData, key);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)) ? value : null;
}

function fail(error: unknown): ExpiringDocumentState {
  if (error instanceof RenewalRefused) return { status: "error", message: error.message };
  console.error("[expiring-documents]", error);
  // File checks (size, type, virus scan) explain themselves.
  return { status: "error", message: error instanceof Error && !error.name.startsWith("Prisma") ? error.message : FAILED };
}

function revalidate(employeeId: string) {
  revalidatePath("/people/documents/expiring");
  revalidatePath(`/people/employees/${employeeId}/documents`);
  revalidatePath("/me/documents");
  revalidatePath("/me");
  revalidatePath("/", "layout");
  refresh();
}

async function saveRenewal(
  formData: FormData,
  actor: { userId: string; name: string; own: boolean },
  employeeWhere: { id?: string; organizationId: string },
): Promise<ExpiringDocumentState> {
  const kind = text(formData, "kind");
  const id = text(formData, "id");
  if (!isDocumentKind(kind) || !id) return { status: "error", message: FAILED };

  const expiryDate = isoDate(formData, "expiryDate");
  const completedAt = isoDate(formData, "completedAt");
  const entry = formData.get("attachment");
  const file = entry instanceof File && entry.size > 0 ? entry : null;
  const fieldErrors: Record<string, string> = {};
  const problem = newExpiryProblem(expiryDate, null, todayIsoDate());
  if (problem) fieldErrors.expiryDate = problem;
  if (kind === "training" && !completedAt) fieldErrors.completedAt = "Enter the day it was finished.";
  if (kind === "training" && completedAt && completedAt > todayIsoDate()) fieldErrors.completedAt = "This day has not come yet.";
  if (!file) fieldErrors.attachment = "Add a copy of the new one.";
  if (Object.keys(fieldErrors).length > 0) return { status: "error", message: "Check the details.", fieldErrors };

  const owner = await prisma.employee.findFirst({
    where: { ...employeeWhere, ...(kind === "credential" ? { credentials: { some: { id } } } : { trainingRecords: { some: { id } } }) },
    select: { id: true, organizationId: true, firstName: true, lastName: true, employeeNumber: true, fileFrozenAt: true },
  });
  if (!owner) return { status: "error", message: "We couldn't find this document. It may have been deleted. Refresh the page." };
  if (isEmployeeFileFrozen(owner.fileFrozenAt)) return { status: "error", message: EMPLOYEE_FILE_FROZEN_MESSAGE };

  const metadata = await getAuditRequestMetadata(formData);
  try {
    const saved = await prisma.$transaction(
      (tx) =>
        renewDocument(
          tx,
          {
            kind,
            id,
            expiryDate: expiryDate!,
            number: text(formData, "referenceNumber").slice(0, 80) || null,
            completedAt,
            file: file!,
          },
          actor,
          owner,
          metadata,
        ),
      { timeout: 30_000 },
    );
    revalidate(owner.id);
    const until = formatDisplayDate(expiryDate!);
    const what = documentInSentence(saved.name);
    return {
      status: "success",
      newId: saved.id,
      message: actor.own
        ? `Your new ${what} is saved. It runs to ${until}.`
        : `${owner.firstName} ${owner.lastName}'s new ${what} is saved. Reminders start again before ${until}.`,
    };
  } catch (error) {
    return fail(error);
  }
}

/** HR adds the new copy for someone. */
export async function renewEmployeeDocument(_previous: ExpiringDocumentState, formData: FormData): Promise<ExpiringDocumentState> {
  const access = await requireHr();
  if (!access.ok) return { status: "error", message: access.message };
  return saveRenewal(formData, { userId: access.userId, name: access.name, own: false }, { organizationId: access.organizationId });
}

/** Someone adds the new copy of their own document, whoever filed the old one. */
export async function renewMyDocument(_previous: ExpiringDocumentState, formData: FormData): Promise<ExpiringDocumentState> {
  const actor = await requireActor("people.profile.view_own");
  if (!actor.ok) return { status: "error", message: actor.message };
  const [organizationId, user] = await Promise.all([getSessionOrganizationId(), getCurrentUser()]);
  if (!organizationId || !user) return { status: "error", message: NO_ORGANIZATION };
  if (!actor.actor.employeeId) return { status: "error", message: "You don't have an employee file yet. Ask HR to set one up for you." };
  return saveRenewal(
    formData,
    { userId: actor.actor.userId, name: `${user.firstName} ${user.lastName}`, own: true },
    { id: actor.actor.employeeId, organizationId },
  );
}

async function requireHr() {
  const actor = await requireActor("people.manage");
  if (!actor.ok) return { ok: false as const, message: actor.message };
  const [organizationId, user] = await Promise.all([getSessionOrganizationId(), getCurrentUser()]);
  if (!organizationId || !user) return { ok: false as const, message: NO_ORGANIZATION };
  return { ok: true as const, userId: actor.actor.userId, name: `${user.firstName} ${user.lastName}`, organizationId };
}

/** HR takes back a new copy added by mistake. */
export async function undoEmployeeDocumentRenewal(_previous: ExpiringDocumentState, formData: FormData): Promise<ExpiringDocumentState> {
  const access = await requireHr();
  if (!access.ok) return { status: "error", message: access.message };
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { status: "error", message: deletion.message };
  const kind = text(formData, "kind");
  const newId = text(formData, "id");
  if (!isDocumentKind(kind) || !newId) return { status: "error", message: FAILED };
  const metadata = await getAuditRequestMetadata(formData);
  try {
    const undone = await prisma.$transaction((tx) =>
      undoRenewal(tx, { kind, newId, organizationId: access.organizationId }, access, metadata),
    );
    revalidate(undone.employeeId);
    return { status: "success", message: "Undone. The old one counts again." };
  } catch (error) {
    return fail(error);
  }
}

/** "Not needed" stops the reminders; "Remind again" starts them. The document stays in the file. */
export async function setDocumentNotNeeded(_previous: ExpiringDocumentState, formData: FormData): Promise<ExpiringDocumentState> {
  const access = await requireHr();
  if (!access.ok) return { status: "error", message: access.message };
  const kind = text(formData, "kind");
  const id = text(formData, "id");
  if (!isDocumentKind(kind) || !id) return { status: "error", message: FAILED };
  const stop = text(formData, "stop") === "1";
  const metadata = await getAuditRequestMetadata(formData);
  try {
    const result = await prisma.$transaction(async (tx) => {
      const row = await findForHr(tx, kind, id, access.organizationId);
      if (!row) throw new RenewalRefused("We couldn't find this document. It may have been deleted. Refresh the page.");
      const change = {
        where: { id },
        data: { remindersOffAt: stop ? new Date() : null, remindersOffByUserId: stop ? access.userId : null },
      };
      if (kind === "credential") await tx.employeeCredential.update(change);
      else await tx.employeeTrainingRecord.update(change);
      await recordAuditEvent(tx, {
        userId: access.userId,
        organizationId: access.organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: kind === "credential" ? "EmployeeCredential" : "EmployeeTrainingRecord",
        entityId: id,
        description: stop
          ? `${access.name} marked ${row.person}'s “${row.name}” as not needed any more. Its reminders stopped.`
          : `${access.name} started the reminders for ${row.person}'s “${row.name}” again.`,
        ...metadata,
      });
      return row;
    });
    revalidate(result.employeeId);
    const what = `${result.person}'s ${documentInSentence(result.name)}`;
    return { status: "success", message: stop ? `No more reminders for ${what}.` : `Reminders for ${what} are on again.` };
  } catch (error) {
    return fail(error);
  }
}

async function findForHr(
  tx: Pick<typeof prisma, "employeeCredential" | "employeeTrainingRecord">,
  kind: DocumentKind,
  id: string,
  organizationId: string,
) {
  const where = { id, organizationId };
  const employee = { select: { firstName: true, lastName: true } } as const;
  const row =
    kind === "credential"
      ? await tx.employeeCredential.findFirst({ where, select: { employeeId: true, name: true, employee } })
      : await tx.employeeTrainingRecord
          .findFirst({ where, select: { employeeId: true, courseName: true, employee } })
          .then((item) => (item ? { ...item, name: item.courseName } : null));
  return row ? { employeeId: row.employeeId, name: row.name, person: `${row.employee.firstName} ${row.employee.lastName}` } : null;
}
