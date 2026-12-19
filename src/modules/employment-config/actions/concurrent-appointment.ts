"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { todayIsoDate } from "@/src/lib/today";
import { assertRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { concurrentAppointmentRemovalBlockers } from "@/src/modules/employment-config/data/appointment-removal";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  loadEmploymentConfiguration,
  viewerAccessFor,
} from "@/src/modules/employment-config/data/load-employment-config";
import {
  allocateInternalReference,
  loadRecordValues,
  readModelCode,
  saveRecordValues,
  storeFieldUploads,
  validateEmploymentSubmission,
} from "@/src/modules/employment-config/services/employment-record-service";
import type { StoredValue } from "@/src/modules/employment-config/lib/field-values";

export type ConcurrentAppointmentFormState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
};

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function parseIsoDate(value: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)) ? value : null;
}

const asDate = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00.000Z`) : null);
const isoOf = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

/**
 * Creates or updates an acting / concurrent appointment. It sits beside the
 * employee's substantive contract and never changes it: no contract row is
 * written, so payroll, gratuity and leave are untouched (an acting allowance
 * is paid through a recurring pay item, not from this record).
 */
export async function saveConcurrentAppointment(
  _previous: ConcurrentAppointmentFormState,
  formData: FormData,
): Promise<ConcurrentAppointmentFormState> {
  const actor = await requireActor("contracts.manage", "people.manage");
  if (!actor.ok) return { status: "error", message: actor.message };

  const employeeId = text(formData, "employeeId");
  const recordId = text(formData, "recordId") || null;
  const sessionOrganizationId = await getSessionOrganizationId();
  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { id: true, organizationId: true },
  });
  if (!employee || !sessionOrganizationId || employee.organizationId !== sessionOrganizationId) {
    return { status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  }
  const organizationId = employee.organizationId;
  const configuration = await loadEmploymentConfiguration(organizationId);

  const existing = recordId
    ? await prisma.employmentRecord.findFirst({
        where: { id: recordId, employeeId, organizationId, contractId: null },
        include: { employmentModel: { select: { id: true, code: true } } },
      })
    : null;
  if (recordId && !existing) return { status: "error", message: "We couldn't find this acting appointment. It may have been deleted — refresh the page." };
  if (existing && existing.status !== "ACTIVE") {
    return { status: "error", message: "Only an active appointment can be edited." };
  }

  const concurrentModels = configuration.models.filter(
    (model) =>
      model.recordKind === "CONCURRENT" &&
      ((model.isActive && configuration.document.models[model.code]?.enabled === true) ||
        model.id === existing?.employmentModelId),
  );
  const submittedCode = readModelCode(formData) || existing?.employmentModel.code || "ACTING";
  const model = concurrentModels.find((entry) => entry.code === submittedCode);
  if (!model) {
    return { status: "error", message: "Choose an appointment type.", fieldErrors: { employmentModelCode: "Choose an appointment type that is enabled." } };
  }

  const access = viewerAccessFor(actor.actor, employeeId);
  const positionId = text(formData, "positionId") || null;
  const departmentId = text(formData, "departmentId") || null;
  const startDate = parseIsoDate(text(formData, "startDate"));
  const endDate = parseIsoDate(text(formData, "endDate"));
  const remunerationBasis = text(formData, "remunerationBasis") || null;
  const allowanceRaw = text(formData, "actingAllowance").replaceAll(",", "");
  const notes = text(formData, "notes") || null;

  const fieldErrors: Record<string, string> = {};
  if (text(formData, "startDate") && !startDate) fieldErrors.startDate = "Enter a valid date.";
  if (text(formData, "endDate") && !endDate) fieldErrors.endDate = "Enter a valid date.";
  let allowanceAmount: string | null = null;
  if (allowanceRaw) {
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(allowanceRaw)) fieldErrors.actingAllowance = "Enter an amount (up to 2 decimals).";
    else allowanceAmount = allowanceRaw;
  }
  if (startDate && endDate && endDate < startDate) fieldErrors.endDate = "Expiration must be on or after commencement.";

  const existingValues = existing
    ? await loadRecordValues(existing.id, configuration.customFields)
    : new Map<string, StoredValue>();
  const validation = await validateEmploymentSubmission({
    formData,
    configuration,
    model,
    recordKind: "CONCURRENT",
    standardValues: {
      position: positionId,
      department: departmentId,
      start_date: startDate,
      end_date: endDate,
      remuneration_basis: remunerationBasis,
      acting_allowance: allowanceAmount,
      employment_model: model.code,
    },
    access,
    existingValues,
    recordId: existing?.id ?? null,
    today: todayIsoDate(),
  });
  Object.assign(fieldErrors, validation.fieldErrors);

  const rules = validation.standardRequired;
  const shows = (key: string) => rules.get(key)?.visible === true;
  const standard: Array<[string, string, boolean]> = [
    ["position", "positionId", Boolean(positionId)],
    ["department", "departmentId", Boolean(departmentId)],
    ["start_date", "startDate", Boolean(startDate)],
    ["end_date", "endDate", Boolean(endDate)],
    ["remuneration_basis", "remunerationBasis", Boolean(remunerationBasis)],
    ["acting_allowance", "actingAllowance", Boolean(allowanceAmount)],
    ["notes", "notes", Boolean(notes)],
  ];
  for (const [key, inputName, present] of standard) {
    const rule = rules.get(key);
    if (rule?.visible && rule.required && !present && !fieldErrors[inputName]) {
      fieldErrors[inputName] = `${rule.label} is required.`;
    }
  }

  // Org-scoped references.
  const position = positionId && shows("position")
    ? await prisma.position.findFirst({
        where: { id: positionId, department: { organizationId } },
        select: { id: true, title: true, departmentId: true },
      })
    : null;
  if (positionId && shows("position") && !position) fieldErrors.positionId = "Choose a position in this organisation.";
  if (departmentId && shows("department")) {
    const department = await prisma.department.findFirst({ where: { id: departmentId, organizationId }, select: { id: true } });
    if (!department) fieldErrors.departmentId = "Choose a department in this organisation.";
  }

  // Sits beside the substantive record (current contract).
  const substantive = await prisma.employmentRecord.findFirst({
    where: { employeeId, organizationId, contract: { isCurrent: true } },
    select: { id: true },
  });
  if (!existing && !substantive) {
    return {
      status: "error",
      message: "The employee has no current substantive contract. Record the substantive contract first; an acting appointment sits beside it.",
    };
  }

  // No two active acting appointments over the same days.
  const effectiveStart = shows("start_date") ? startDate : isoOf(existing?.startDate ?? null);
  const effectiveEnd = shows("end_date") ? endDate : isoOf(existing?.endDate ?? null);
  if (effectiveStart && !fieldErrors.startDate) {
    const overlapping = await prisma.employmentRecord.findFirst({
      where: {
        employeeId,
        contractId: null,
        status: "ACTIVE",
        ...(existing ? { id: { not: existing.id } } : {}),
        startDate: effectiveEnd ? { lte: asDate(effectiveEnd)! } : undefined,
        OR: [{ endDate: null }, { endDate: { gte: asDate(effectiveStart)! } }],
      },
      select: { internalReference: true },
    });
    if (overlapping) {
      fieldErrors.startDate = `Overlaps active appointment ${overlapping.internalReference}. End it first.`;
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors };
  }

  const uploads = await storeFieldUploads(validation.writes, organizationId);
  const metadata = await getAuditRequestMetadata(formData);
  const actorUserId = actor.actor.userId;

  // Only captured (visible) standard fields are written: a hidden field keeps
  // its stored value.
  const data = {
    employmentModelId: model.id,
    configVersionNumber: configuration.versionNumber,
    ...(shows("position") ? { positionId: position?.id ?? null, title: position?.title ?? existing?.title ?? null } : {}),
    ...(shows("department") ? { departmentId: departmentId } : !existing && position ? { departmentId: position.departmentId } : {}),
    ...(shows("start_date") ? { startDate: asDate(startDate) } : {}),
    ...(shows("end_date") ? { endDate: asDate(endDate) } : {}),
    ...(shows("remuneration_basis") ? { remunerationBasis } : {}),
    ...(shows("acting_allowance") ? { allowanceAmount } : {}),
    ...(shows("notes") ? { notes } : {}),
    updatedByUserId: actorUserId,
  };

  const saved = await prisma.$transaction(async (tx) => {
    let id: string;
    let internalReference: string;
    if (existing) {
      await tx.employmentRecord.update({ where: { id: existing.id }, data });
      id = existing.id;
      internalReference = existing.internalReference;
    } else {
      internalReference = await allocateInternalReference(tx, organizationId);
      const created = await tx.employmentRecord.create({
        data: {
          ...data,
          organizationId,
          employeeId,
          internalReference,
          substantiveRecordId: substantive!.id,
          status: "ACTIVE",
          currency: "TTD",
          classificationSource: "USER",
          createdByUserId: actorUserId,
        },
        select: { id: true },
      });
      id = created.id;
    }
    const changes = await saveRecordValues(tx, {
      recordId: id,
      organizationId,
      writes: validation.writes,
      uploads,
      existingValues,
      actorUserId,
    });
    await tx.auditEvent.create({
      data: {
        userId: actorUserId,
        organizationId,
        moduleKey: "hr",
        action: existing ? "CONCURRENT_APPOINTMENT_UPDATED" : "CONCURRENT_APPOINTMENT_CREATED",
        entityType: "EmploymentRecord",
        entityId: id,
        description: existing
          ? `${model.name} ${internalReference} updated.`
          : `${model.name} ${internalReference} recorded beside the substantive contract.`,
        oldValues: existing
          ? {
              positionId: existing.positionId,
              departmentId: existing.departmentId,
              startDate: isoOf(existing.startDate),
              endDate: isoOf(existing.endDate),
              employmentModelId: existing.employmentModelId,
              // Remuneration content is not copied into the audit trail.
              allowanceRecorded: existing.allowanceAmount !== null,
            }
          : undefined,
        newValues: {
          employeeId,
          employmentModel: model.code,
          positionId: shows("position") ? (position?.id ?? null) : (existing?.positionId ?? null),
          startDate: effectiveStart,
          endDate: effectiveEnd,
          allowanceRecorded: (shows("acting_allowance") ? allowanceAmount : existing?.allowanceAmount ?? null) !== null,
          configVersion: configuration.versionNumber,
          changes,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
    return { id };
  });

  revalidatePath(`/people/employees/${employeeId}/contracts`);
  revalidatePath("/contracts");
  redirect(`/people/employees/${employeeId}/contracts/appointments/${saved.id}`);
}

/** Ends (or cancels) an active acting appointment. History is kept. */
export async function closeConcurrentAppointment(
  _previous: ConcurrentAppointmentFormState,
  formData: FormData,
): Promise<ConcurrentAppointmentFormState> {
  const actor = await requireActor("contracts.manage", "people.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const employeeId = text(formData, "employeeId");
  const recordId = text(formData, "recordId");
  const outcome = text(formData, "outcome") === "CANCELLED" ? "CANCELLED" : "ENDED";
  const endDate = parseIsoDate(text(formData, "endDate"));
  const sessionOrganizationId = await getSessionOrganizationId();
  const record = await prisma.employmentRecord.findFirst({
    where: { id: recordId, employeeId, contractId: null, organizationId: sessionOrganizationId ?? "__none__" },
    select: { id: true, organizationId: true, status: true, startDate: true, endDate: true, internalReference: true },
  });
  if (!record) return { status: "error", message: "We couldn't find this acting appointment. It may have been deleted — refresh the page." };
  if (record.status !== "ACTIVE") return { status: "error", message: "This appointment is already closed." };
  if (outcome === "ENDED") {
    if (!endDate) return { status: "error", message: "Enter the last day of the appointment.", fieldErrors: { endDate: "Enter a date." } };
    if (record.startDate && endDate < isoOf(record.startDate)!) {
      return { status: "error", message: "The end date is before commencement.", fieldErrors: { endDate: "Must be on or after commencement." } };
    }
  }
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.employmentRecord.update({
      where: { id: record.id },
      data: {
        status: outcome,
        ...(outcome === "ENDED" ? { endDate: asDate(endDate) } : {}),
        updatedByUserId: actor.actor.userId,
      },
    });
    await tx.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId: record.organizationId,
        moduleKey: "hr",
        action: outcome === "ENDED" ? "CONCURRENT_APPOINTMENT_ENDED" : "CONCURRENT_APPOINTMENT_CANCELLED",
        entityType: "EmploymentRecord",
        entityId: record.id,
        description: `Acting appointment ${record.internalReference} ${outcome === "ENDED" ? "ended" : "cancelled"}.`,
        oldValues: { status: record.status, endDate: isoOf(record.endDate) },
        newValues: { status: outcome, endDate: outcome === "ENDED" ? endDate : isoOf(record.endDate) },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  });
  revalidatePath(`/people/employees/${employeeId}/contracts`);
  revalidatePath(`/people/employees/${employeeId}/contracts/appointments/${record.id}`);
  revalidatePath("/contracts");
  return { status: "success", message: outcome === "ENDED" ? "Appointment ended." : "Appointment cancelled." };
}

export type RemoveAppointmentResult = { ok: true; message: string } | { ok: false; message: string };

/**
 * Removes an acting / concurrent appointment that was recorded in error, as
 * if it was never added. Only when nothing hangs off it; otherwise use
 * "Cancel (recorded in error)", which keeps it on file. Needs a reason and
 * respects "Allow deleting entries made in error".
 */
export async function removeConcurrentAppointmentInError(input: {
  employeeId: string;
  recordId: string;
  reason: string;
}): Promise<RemoveAppointmentResult> {
  const actor = await requireActor("contracts.manage", "people.manage");
  if (!actor.ok) return { ok: false, message: actor.message };
  const organizationId = await getSessionOrganizationId();
  const allowed = await assertRecordDeletionAllowed(organizationId);
  if (!allowed.ok) return allowed;
  const reason = input.reason.trim().slice(0, 500);
  if (reason.length < 3) return { ok: false, message: "Say briefly why it was recorded in error." };

  const record = await prisma.employmentRecord.findFirst({
    where: { id: input.recordId, employeeId: input.employeeId, contractId: null, organizationId: organizationId! },
    include: { employmentModel: { select: { code: true, name: true } } },
  });
  if (!record) return { ok: false, message: "This appointment has already been removed." };

  const blockers = await concurrentAppointmentRemovalBlockers({ organizationId: organizationId!, employeeId: input.employeeId, record });
  if (blockers.length) {
    return { ok: false, message: `It can't be removed. ${blockers.join(" ")} Use "Cancel (recorded in error)" instead; it stays on file.` };
  }

  const metadata = await getAuditRequestMetadata();
  await prisma.$transaction(async (tx) => {
    await tx.employmentRecord.delete({ where: { id: record.id } });
    await tx.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId: record.organizationId,
        moduleKey: "hr",
        action: "CONCURRENT_APPOINTMENT_REMOVED",
        entityType: "EmploymentRecord",
        entityId: record.id,
        description: `${record.employmentModel.name} ${record.internalReference} removed as recorded in error: ${reason}`,
        oldValues: {
          employeeId: record.employeeId,
          employmentModel: record.employmentModel.code,
          status: record.status,
          positionId: record.positionId,
          departmentId: record.departmentId,
          startDate: isoOf(record.startDate),
          endDate: isoOf(record.endDate),
          allowanceRecorded: record.allowanceAmount !== null,
        },
        newValues: { reason },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  });
  revalidatePath(`/people/employees/${input.employeeId}/contracts`);
  revalidatePath("/contracts");
  return { ok: true, message: `${record.internalReference} removed.` };
}
