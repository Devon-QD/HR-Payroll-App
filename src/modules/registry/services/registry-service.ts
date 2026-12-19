import { Prisma } from "@/generated/prisma/client";
import { writeKindDetails } from "@/src/modules/registry/services/registry-governance";
import type { LinkTargetType } from "@/src/modules/registry/lib/registry-rules";
import { addLink } from "@/src/modules/registry/services/registry-links";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isUniqueConstraintError } from "@/src/lib/db-concurrency";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { NumberingError } from "@/src/modules/numbering/lib/numbering-format";
import { normalizeReference } from "@/src/modules/numbering/lib/reference-normalize";
import { allocateOfficialReference } from "@/src/modules/numbering/services/numbering-service";
import {
  canEditRecord,
  canIssueType,
  canSeeRecord,
  type RegistryViewer,
} from "@/src/modules/registry/data/registry-access";
import {
  coerceAdminStatus,
  coerceOutcome,
  adminStatusesFor,
  coerceTrackingMode,
  coerceApprovalStatus,
  coerceImplementationStatus,
  parseTags,
  validateGenerateInput,
  type FieldErrors,
  type GenerateInput,
} from "@/src/modules/registry/lib/registry-rules";

type Tx = Prisma.TransactionClient;
export const REGISTRY_MODULE_KEY = "registry";

export class RegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RegistryError";
  }
}

export type GenerateResult =
  | { status: "issued"; recordId: string; reference: string; repeated: boolean }
  | { status: "invalid"; fieldErrors: FieldErrors; message: string }
  | { status: "error"; message: string };

async function findByIdempotencyKey(organizationId: string, key: string) {
  return prisma.numberIssuance.findUnique({
    where: { organizationId_idempotencyKey: { organizationId, idempotencyKey: key } },
    select: { reference: true, registryRecordId: true },
  });
}

/** Lookup references in the organisation must point at its own rows. */
export async function assertOwnedLookups(
  tx: Tx,
  organizationId: string,
  input: Pick<GenerateInput, "departmentId" | "destinationId" | "categoryId" | "locationId" | "businessUnitId"> & {
    responsibleDepartmentId?: string | null;
    issuingAuthorityId?: string | null;
  },
) {
  if (input.locationId) {
    const location = await tx.location.findFirst({ where: { id: input.locationId, organizationId }, select: { id: true } });
    if (!location) throw new RegistryError("We couldn't find the location you chose. It may have been removed — refresh the page and choose again.");
  }
  if (input.businessUnitId) {
    const unit = await tx.businessUnit.findFirst({ where: { id: input.businessUnitId, organizationId }, select: { id: true } });
    if (!unit) throw new RegistryError("We couldn't find the branch you chose. It may have been removed — refresh the page and choose again.");
  }
  if (input.responsibleDepartmentId) {
    const department = await tx.department.findFirst({
      where: { id: input.responsibleDepartmentId, organizationId },
      select: { id: true },
    });
    if (!department) throw new RegistryError("We couldn't find the responsible department you chose. It may have been removed — refresh the page and choose again.");
  }
  if (input.issuingAuthorityId) {
    const authority = await tx.registryDestination.findFirst({
      where: { id: input.issuingAuthorityId, organizationId },
      select: { id: true },
    });
    if (!authority) throw new RegistryError("We couldn't find the issuing authority you chose. It may have been removed — refresh the page and choose again.");
  }
  if (input.departmentId) {
    const department = await tx.department.findFirst({
      where: { id: input.departmentId, organizationId, isActive: true },
      select: { id: true },
    });
    if (!department) throw new RegistryError("We couldn't find the originating department you chose. It may have been removed — refresh the page and choose again.");
  }
  if (input.destinationId) {
    const destination = await tx.registryDestination.findFirst({
      where: { id: input.destinationId, organizationId, isActive: true },
      select: { id: true },
    });
    if (!destination) throw new RegistryError("We couldn't find the destination you chose. It may have been removed — refresh the page and choose again.");
  }
  if (input.categoryId) {
    const category = await tx.registryCategory.findFirst({
      where: { id: input.categoryId, organizationId, isActive: true },
      select: { id: true },
    });
    if (!category) throw new RegistryError("We couldn't find the category you chose. It may have been removed — refresh the page and choose again.");
  }
}

/**
 * Generate & Register: validates, checks issuance rights, allocates the next
 * reference and writes the registry record, issuance row, activity and audit
 * event in ONE transaction — an issued number can never exist without its
 * record, and a failure leaves the counter untouched.
 *
 * Idempotent: the same `idempotencyKey` (one per form load) returns the
 * reference already issued instead of taking another number, whether the
 * repeat arrives after the first finished (retry, refresh) or while it is
 * still running (double click; the unique key makes the loser roll back).
 */
export async function generateReference(
  viewer: RegistryViewer,
  input: GenerateInput,
  audit: Partial<AuditRequestMetadata>,
  now: Date = new Date(),
): Promise<GenerateResult> {
  const organizationId = viewer.organizationId;

  const earlier = input.idempotencyKey ? await findByIdempotencyKey(organizationId, input.idempotencyKey) : null;
  if (earlier?.registryRecordId) {
    return { status: "issued", recordId: earlier.registryRecordId, reference: earlier.reference, repeated: true };
  }

  const type = await prisma.registryReferenceType.findFirst({
    where: { id: input.referenceTypeId, organizationId },
    select: {
      id: true,
      code: true,
      name: true,
      isActive: true,
      sequenceId: true,
      issuingDepartmentIds: true, issuingUserIds: true,
      descriptionRequired: true,
      trackingMode: true,
      defaultConfidentiality: true,
      issuerMode: true,
      recordKind: true,
    },
  });
  if (type && input.details && input.details.kind !== type.recordKind) {
    return { status: "error", message: `These details do not fit a ${type.name} reference.` };
  }
  if (type?.issuerMode === "EXTERNAL") {
    return {
      status: "error",
      message: `${type.name} numbers are issued by an external authority. Register the official number instead of generating one.`,
    };
  }
  const fieldErrors = validateGenerateInput(input, { descriptionRequired: type?.descriptionRequired ?? true });
  if (!type) fieldErrors.referenceTypeId = "Choose a reference type.";
  if (Object.keys(fieldErrors).length > 0 || !type) {
    return { status: "invalid", fieldErrors, message: "Check the highlighted fields." };
  }
  if (!canIssueType(viewer, type)) {
    return { status: "error", message: `You are not authorised to issue ${type.name} references.` };
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      await assertOwnedLookups(tx, organizationId, input);
      const record = await tx.registryRecord.create({
        data: {
          organizationId,
          referenceTypeId: type.id,
          subject: input.subject.trim(),
          description: input.description.trim() || null,
          departmentId: input.departmentId,
          destinationId: input.destinationId,
          categoryId: input.categoryId,
          responsibleOfficer: input.responsibleOfficer?.trim() || null,
          recordDate: input.recordDate ? new Date(`${input.recordDate}T00:00:00Z`) : null,
          confidentiality: input.confidentiality,
          issuanceStatus: "DRAFT",
          adminStatus: "ISSUED",
          referenceSource: "GENERATED",
          locationId: input.locationId ?? null,
          businessUnitId: input.businessUnitId ?? null,
          projectCode: input.projectCode ?? null,
          tags: input.tags ?? [],
          createdByUserId: viewer.userId,
        },
        select: { id: true },
      });
      const allocation = await allocateOfficialReference(tx, {
        organizationId,
        sequenceId: type.sequenceId!,
        timeZone: viewer.timeZone,
        at: now,
        typeCode: type.code,
        departmentId: input.departmentId,
        locationId: input.locationId ?? null,
        businessUnitId: input.businessUnitId ?? null,
        projectCode: input.projectCode ?? null,
      });
      await tx.numberIssuance.create({
        data: {
          organizationId,
          sequenceId: type.sequenceId!,
          schemeVersionId: allocation.schemeVersionId,
          periodKey: allocation.periodKey,
          scopeKey: allocation.scopeKey,
          sequenceValue: allocation.sequenceValue,
          reference: allocation.reference,
          status: "ISSUED",
          origin: "GENERATED",
          idempotencyKey: input.idempotencyKey,
          registryRecordId: record.id,
          issuedByUserId: viewer.userId,
          issuedAt: now,
        },
      });
      await tx.registryRecord.update({
        where: { id: record.id },
        data: {
          referenceNumber: allocation.reference,
          normalizedReference: normalizeReference(allocation.reference),
          financialPeriod: allocation.financialPeriod,
          issuanceStatus: "ISSUED",
        },
      });
      await tx.registryRecordActivity.create({
        data: {
          organizationId,
          recordId: record.id,
          kind: "ISSUED",
          message: `${allocation.reference} issued as ${type.name}.`,
          newValue: allocation.reference,
          userId: viewer.userId,
          createdAt: now,
        },
      });
      await recordAuditEvent(tx, {
        ...audit,
        userId: viewer.userId,
        organizationId,
        moduleKey: REGISTRY_MODULE_KEY,
        action: "ISSUE",
        entityType: "RegistryRecord",
        entityId: record.id,
        description: `Issued ${allocation.reference} (${type.name})`,
        newValues: {
          reference: allocation.reference,
          referenceType: type.code,
          sequenceId: type.sequenceId,
          schemeVersionId: allocation.schemeVersionId,
          periodKey: allocation.periodKey,
          scopeKey: allocation.scopeKey,
          sequenceValue: allocation.sequenceValue.toString(),
          confidentiality: input.confidentiality,
        },
      });
      if (input.details) await writeKindDetails(tx, viewer, record.id, input.details);
      if (input.link) {
        // From a module card: link in the same transaction, so a refused
        // link issues nothing.
        await addLink(
          viewer,
          { recordId: record.id, targetType: input.link.targetType as LinkTargetType, targetId: input.link.targetId },
          audit,
          tx,
        );
      }
      return { recordId: record.id, reference: allocation.reference };
    });
    return { status: "issued", ...result, repeated: false };
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      // Either a concurrent submission of the same form won the race, or
      // the next reference already exists (e.g. imported from a manual
      // register). The transaction rolled back; nothing was consumed.
      const winner = await findByIdempotencyKey(organizationId, input.idempotencyKey);
      if (winner?.registryRecordId) {
        return { status: "issued", recordId: winner.registryRecordId, reference: winner.reference, repeated: true };
      }
      return {
        status: "error",
        message:
          "The next reference in this sequence already exists in the register (for example from an imported register). Ask an administrator to set the sequence's next number, then try again.",
      };
    }
    if (error instanceof NumberingError || error instanceof RegistryError) {
      return { status: "error", message: error.message };
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Updates and amendments
// ---------------------------------------------------------------------------

type EditableRecord = Prisma.RegistryRecordGetPayload<{
  include: { referenceType: { select: { trackingMode: true; name: true } } };
}>;

export async function loadForChange(tx: Tx, viewer: RegistryViewer, recordId: string): Promise<EditableRecord> {
  const record = await tx.registryRecord.findFirst({
    where: { id: recordId, organizationId: viewer.organizationId },
    include: { referenceType: { select: { trackingMode: true, name: true } } },
  });
  if (!record || !canSeeRecord(viewer, record)) throw new RegistryError("We couldn't find this record. It may have been deleted — refresh the page.");
  return record;
}

export type ParticularsInput = {
  expectedVersion: number;
  reason: string | null;
  subject?: string;
  description?: string;
  departmentId?: string | null;
  destinationId?: string | null;
  categoryId?: string | null;
  responsibleOfficer?: string | null;
  recordDate?: string | null;
  confidentiality?: string;
  adminStatus?: string;
  submittedAt?: string | null;
  meetingDate?: string | null;
  agendaItem?: string | null;
  decisionDate?: string | null;
  decisionReference?: string | null;
  minuteNumber?: string | null;
  outcome?: string | null;
  conditions?: string | null;
  followUpDate?: string | null;
  estimatedAmount?: string | null;
  approvedAmount?: string | null;
  fundingSource?: string | null;
  budgetReference?: string | null;
  notes?: string | null;
  approvalStatus?: string;
  implementationStatus?: string;
  locationId?: string | null;
  businessUnitId?: string | null;
  responsibleDepartmentId?: string | null;
  retentionClass?: string | null;
  tags?: string[];
};

const DATE_FIELDS = ["recordDate", "submittedAt", "meetingDate", "decisionDate", "followUpDate"] as const;
const TEXT_FIELDS = [
  "responsibleOfficer",
  "agendaItem",
  "decisionReference",
  "minuteNumber",
  "conditions",
  "fundingSource",
  "budgetReference",
  "notes",
  "retentionClass",
] as const;
const AMOUNT_FIELDS = ["estimatedAmount", "approvedAmount"] as const;
const LOOKUP_FIELDS = [
  "departmentId",
  "destinationId",
  "categoryId",
  "locationId",
  "businessUnitId",
  "responsibleDepartmentId",
] as const;

export const FIELD_LABELS: Record<string, string> = {
  subject: "Subject",
  description: "Description",
  departmentId: "Department",
  destinationId: "Destination",
  categoryId: "Category",
  responsibleOfficer: "Responsible officer",
  recordDate: "Administrative date",
  confidentiality: "Confidentiality",
  adminStatus: "Status",
  submittedAt: "Submission date",
  meetingDate: "Meeting date",
  agendaItem: "Agenda item",
  decisionDate: "Decision date",
  decisionReference: "Decision reference",
  minuteNumber: "Minute number",
  outcome: "Outcome",
  conditions: "Conditions",
  followUpDate: "Follow-up date",
  estimatedAmount: "Estimated financial implications",
  approvedAmount: "Approved amount",
  fundingSource: "Funding source",
  budgetReference: "Budget reference",
  notes: "Administrative notes",
  approvalStatus: "Approval status",
  implementationStatus: "Implementation status",
  locationId: "Location",
  businessUnitId: "Branch",
  responsibleDepartmentId: "Responsible department",
  retentionClass: "Retention class",
  tags: "Tags",
};

function dateString(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function parseAmount(raw: string | null | undefined): Prisma.Decimal | null {
  const trimmed = raw?.replaceAll(",", "").trim() ?? "";
  if (!trimmed) return null;
  if (!/^\d{1,16}(\.\d{1,2})?$/.test(trimmed)) throw new RegistryError("Enter amounts as numbers with up to two decimals.");
  return new Prisma.Decimal(trimmed);
}

/**
 * Edits particulars. Every changed field is kept as an AMENDED activity with
 * its previous value, new value, who and when; the subject and description
 * need a reason once the reference is issued. Optimistic: a stale form
 * (another user saved first) is refused.
 */
export async function updateParticulars(
  viewer: RegistryViewer,
  recordId: string,
  input: ParticularsInput,
  audit: Partial<AuditRequestMetadata>,
): Promise<{ changed: string[] }> {
  return prisma.$transaction(async (tx) => {
    const record = await loadForChange(tx, viewer, recordId);
    if (!canEditRecord(viewer, record)) throw new RegistryError("You don't have access to edit this reference. Ask a Registry manager if you need it.");
    if (record.version !== input.expectedVersion) {
      throw new RegistryError("Someone else changed this reference after you opened it. Refresh the page to see their changes, then try again.");
    }
    const mode = coerceTrackingMode(record.referenceType.trackingMode);
    const data: Prisma.RegistryRecordUncheckedUpdateInput = {};
    const changes: { field: string; previous: string | null; next: string | null }[] = [];
    const note = (field: string, previous: string | null, next: string | null) => {
      if ((previous ?? "") !== (next ?? "")) changes.push({ field, previous, next });
    };

    if (input.subject !== undefined) {
      const subject = input.subject.trim();
      if (!subject) throw new RegistryError("The subject cannot be empty.");
      if (subject.length > 300) throw new RegistryError("Keep the subject under 300 characters.");
      note("subject", record.subject, subject);
      data.subject = subject;
    }
    if (input.description !== undefined) {
      const description = input.description.trim() || null;
      if (description && description.length > 8000) throw new RegistryError("Keep the description under 8000 characters.");
      note("description", record.description, description);
      data.description = description;
    }
    await assertOwnedLookups(tx, viewer.organizationId, {
      departmentId: input.departmentId ?? null,
      destinationId: input.destinationId ?? null,
      categoryId: input.categoryId ?? null,
      locationId: input.locationId ?? null,
      businessUnitId: input.businessUnitId ?? null,
      responsibleDepartmentId: input.responsibleDepartmentId ?? null,
    });
    for (const field of LOOKUP_FIELDS) {
      if (input[field] !== undefined) {
        note(field, record[field], input[field] ?? null);
        data[field] = input[field] ?? null;
      }
    }
    for (const field of TEXT_FIELDS) {
      if (input[field] !== undefined) {
        const value = input[field]?.trim() || null;
        if (value && value.length > 4000) throw new RegistryError(`${FIELD_LABELS[field]} is too long.`);
        note(field, record[field], value);
        data[field] = value;
      }
    }
    for (const field of DATE_FIELDS) {
      if (input[field] !== undefined) {
        const raw = input[field]?.trim() || null;
        if (raw && !/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new RegistryError(`Enter a valid ${FIELD_LABELS[field].toLowerCase()}.`);
        note(field, dateString(record[field]), raw);
        data[field] = raw ? new Date(`${raw}T00:00:00Z`) : null;
      }
    }
    for (const field of AMOUNT_FIELDS) {
      if (input[field] !== undefined) {
        const value = parseAmount(input[field]);
        note(field, record[field]?.toFixed(2) ?? null, value?.toFixed(2) ?? null);
        data[field] = value;
      }
    }
    if (input.confidentiality !== undefined) {
      const level = ["NORMAL", "CONFIDENTIAL", "RESTRICTED"].includes(input.confidentiality) ? input.confidentiality : null;
      if (!level) throw new RegistryError("Choose a confidentiality level.");
      note("confidentiality", record.confidentiality, level);
      data.confidentiality = level;
    }
    if (input.adminStatus !== undefined) {
      const status = coerceAdminStatus(input.adminStatus);
      if (!status || !adminStatusesFor(mode).includes(status)) throw new RegistryError("Choose a status this reference type uses.");
      note("adminStatus", record.adminStatus, status);
      data.adminStatus = status;
    }
    if (input.approvalStatus !== undefined) {
      const status = coerceApprovalStatus(input.approvalStatus);
      if (!status) throw new RegistryError("Choose an approval status.");
      note("approvalStatus", record.approvalStatus, status);
      data.approvalStatus = status;
    }
    if (input.implementationStatus !== undefined) {
      const status = coerceImplementationStatus(input.implementationStatus);
      if (!status) throw new RegistryError("Choose an implementation status.");
      note("implementationStatus", record.implementationStatus, status);
      data.implementationStatus = status;
    }
    if (input.tags !== undefined) {
      const tags = parseTags(input.tags);
      note("tags", record.tags.join(", ") || null, tags.join(", ") || null);
      data.tags = tags;
    }
    if (input.outcome !== undefined) {
      const outcome = input.outcome ? coerceOutcome(input.outcome) : null;
      if (input.outcome && !outcome) throw new RegistryError("Choose a decision outcome.");
      note("outcome", record.outcome, outcome);
      data.outcome = outcome;
    }

    if (changes.length === 0) return { changed: [] };
    const issued = record.referenceNumber !== null;
    const reason = input.reason?.trim() || null;
    if (issued && !reason && changes.some((change) => change.field === "subject" || change.field === "description")) {
      throw new RegistryError("Give a reason for changing the subject or description of an issued reference.");
    }

    const updated = await tx.registryRecord.updateMany({
      where: { id: record.id, version: input.expectedVersion },
      data: { ...data, version: { increment: 1 } },
    });
    if (updated.count !== 1) {
      throw new RegistryError("Someone else changed this reference after you opened it. Refresh the page to see their changes, then try again.");
    }
    await tx.registryRecordActivity.createMany({
      data: changes.map((change) => ({
        organizationId: viewer.organizationId,
        recordId: record.id,
        kind: ["adminStatus", "approvalStatus", "implementationStatus"].includes(change.field) ? "STATUS" : "AMENDED",
        field: change.field,
        previousValue: change.previous,
        newValue: change.next,
        reason,
        userId: viewer.userId,
      })),
    });
    const confidential = record.confidentiality !== "NORMAL" || data.confidentiality !== undefined;
    await recordAuditEvent(tx, {
      ...audit,
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: REGISTRY_MODULE_KEY,
      action: "UPDATE",
      entityType: "RegistryRecord",
      entityId: record.id,
      description: `Updated ${record.referenceNumber ?? "draft"}: ${changes.map((change) => FIELD_LABELS[change.field] ?? change.field).join(", ")}${reason ? ` (reason: ${reason})` : ""}`,
      // Confidential content stays in the record's own history, which is
      // access-checked; the audit log notes that it changed.
      oldValues: Object.fromEntries(changes.map((change) => [change.field, confidential ? "(recorded)" : change.previous])),
      newValues: Object.fromEntries(changes.map((change) => [change.field, confidential ? "(recorded)" : change.next])),
    });
    return { changed: changes.map((change) => change.field) };
  });
}

/** A follow-up update (prepared, submitted, deferred…) that never overwrites the description. */
export async function addRecordNote(
  viewer: RegistryViewer,
  recordId: string,
  message: string,
  audit: Partial<AuditRequestMetadata>,
): Promise<void> {
  const text = message.trim();
  if (!text) throw new RegistryError("Write the update first.");
  if (text.length > 4000) throw new RegistryError("Keep the update under 4000 characters.");
  await prisma.$transaction(async (tx) => {
    const record = await loadForChange(tx, viewer, recordId);
    if (!canEditRecord(viewer, record)) throw new RegistryError("You don't have access to add updates to this reference. Ask a Registry manager if you need it.");
    await tx.registryRecordActivity.create({
      data: { organizationId: viewer.organizationId, recordId, kind: "NOTE", message: text, userId: viewer.userId },
    });
    await tx.registryRecord.update({ where: { id: recordId }, data: { version: { increment: 1 } } });
    await recordAuditEvent(tx, {
      ...audit,
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: REGISTRY_MODULE_KEY,
      action: "NOTE",
      entityType: "RegistryRecord",
      entityId: recordId,
      description: `Update added to ${record.referenceNumber ?? "draft"}`,
    });
  });
}

/**
 * Cancels or voids an issued reference. The number stays in the register,
 * searchable and never reissued; the original subject and description are
 * kept and the reason, officer and time are recorded.
 */
export async function cancelReference(
  viewer: RegistryViewer,
  recordId: string,
  kind: "CANCELLED" | "VOIDED",
  reason: string,
  audit: Partial<AuditRequestMetadata>,
): Promise<string> {
  if (!viewer.canCancel) throw new RegistryError("You don't have access to cancel or void references. Ask an administrator if you need it.");
  const why = reason.trim();
  if (why.length < 5) throw new RegistryError("Give the reason (at least a few words).");
  return prisma.$transaction(async (tx) => {
    const record = await loadForChange(tx, viewer, recordId);
    if (!["ISSUED", "REGISTERED", "IMPORTED"].includes(record.issuanceStatus)) {
      throw new RegistryError("Only an issued or registered reference can be cancelled or voided.");
    }
    const previous = record.issuanceStatus;
    const now = new Date();
    // Registered numbers (manual, external) have no issuance row.
    await tx.numberIssuance.updateMany({
      where: { registryRecordId: record.id, organizationId: viewer.organizationId },
      data: { status: kind, statusReason: why, statusChangedAt: now, statusChangedByUserId: viewer.userId },
    });
    await tx.registryRecord.update({
      where: { id: record.id },
      data: { issuanceStatus: kind, version: { increment: 1 } },
    });
    await tx.registryRecordActivity.create({
      data: {
        organizationId: viewer.organizationId,
        recordId: record.id,
        kind,
        previousValue: previous,
        newValue: kind,
        reason: why,
        userId: viewer.userId,
        createdAt: now,
      },
    });
    await recordAuditEvent(tx, {
      ...audit,
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: REGISTRY_MODULE_KEY,
      action: kind === "CANCELLED" ? "CANCEL" : "VOID",
      entityType: "RegistryRecord",
      entityId: record.id,
      description: `${kind === "CANCELLED" ? "Cancelled" : "Voided"} ${record.referenceNumber}: ${why}`,
    });
    return record.referenceNumber ?? "";
  });
}

/** Archive / restore: controlled retention instead of deletion. */
export async function setArchived(
  viewer: RegistryViewer,
  recordId: string,
  archived: boolean,
  audit: Partial<AuditRequestMetadata>,
): Promise<void> {
  if (!viewer.canManage && !viewer.canCancel) throw new RegistryError("You don't have access to archive references. Ask an administrator if you need it.");
  await prisma.$transaction(async (tx) => {
    const record = await loadForChange(tx, viewer, recordId);
    if (Boolean(record.archivedAt) === archived) return;
    await tx.registryRecord.update({
      where: { id: record.id },
      data: { archivedAt: archived ? new Date() : null, version: { increment: 1 } },
    });
    await tx.registryRecordActivity.create({
      data: {
        organizationId: viewer.organizationId,
        recordId: record.id,
        kind: archived ? "ARCHIVED" : "RESTORED",
        userId: viewer.userId,
      },
    });
    await recordAuditEvent(tx, {
      ...audit,
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: REGISTRY_MODULE_KEY,
      action: archived ? "ARCHIVE" : "RESTORE",
      entityType: "RegistryRecord",
      entityId: record.id,
      description: `${archived ? "Archived" : "Restored"} ${record.referenceNumber ?? "draft"}`,
    });
  });
}
