import { Prisma } from "@/generated/prisma/client";
import { writeKindDetails } from "@/src/modules/registry/services/registry-governance";
import { notifyLegalHoldChange } from "@/src/modules/registry/services/registry-notifications";
import { countLiveLinks } from "@/src/modules/registry/services/registry-links";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isUniqueConstraintError } from "@/src/lib/db-concurrency";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { NumberingError } from "@/src/modules/numbering/lib/numbering-format";
import {
  coerceNormalization,
  namespaceFor,
  normalizeReference,
  validateDisplayedReference,
} from "@/src/modules/numbering/lib/reference-normalize";
import { allocateOfficialReference } from "@/src/modules/numbering/services/numbering-service";
import {
  canIssueType,
  canRegisterType,
  canSeeRecord,
  type RegistryViewer,
} from "@/src/modules/registry/data/registry-access";
import {
  MAX_BATCH,
  MAX_RESERVATION_DAYS,
  PERMANENT_REMOVAL_WINDOW_HOURS,
  REFERENCE_SOURCE_LABELS,
  validateGenerateInput,
  type FieldErrors,
  type GenerateInput,
  type RegisterInput,
} from "@/src/modules/registry/lib/registry-rules";
import {
  REGISTRY_MODULE_KEY,
  RegistryError,
  assertOwnedLookups,
  setArchived,
  updateParticulars,
} from "@/src/modules/registry/services/registry-service";

/**
 * Records & Governance R1: everything that happens to a reference besides
 * generating it and editing particulars — registering numbers issued
 * elsewhere, reservations and batches, the recycle bin, legal hold,
 * supersession and controlled corrections.
 *
 * Rules that hold throughout:
 * - A number that was ever issued or reserved here keeps its issuance row,
 *   so the allocator never hands it out again (owner decision D1). The only
 *   exception is permanent removal of a fresh mistake (record-removal.ts).
 * - Uniqueness is (organisation, namespace, normalised reference) in the
 *   database; the checks here only turn a constraint error into a message.
 * - Every change writes a record activity and an audit event in the same
 *   transaction.
 */

type Tx = Prisma.TransactionClient;
type Audit = Partial<AuditRequestMetadata>;

async function audit(
  tx: Tx,
  viewer: RegistryViewer,
  meta: Audit,
  action: string,
  recordId: string,
  description: string,
  values?: { oldValues?: Prisma.InputJsonValue; newValues?: Prisma.InputJsonValue },
) {
  await recordAuditEvent(tx, {
    ...meta,
    userId: viewer.userId,
    organizationId: viewer.organizationId,
    moduleKey: REGISTRY_MODULE_KEY,
    action,
    entityType: "RegistryRecord",
    entityId: recordId,
    description,
    ...values,
  });
}

async function activity(
  tx: Tx,
  viewer: RegistryViewer,
  recordId: string,
  kind: string,
  extra: { message?: string; previousValue?: string | null; newValue?: string | null; reason?: string | null; field?: string } = {},
) {
  await tx.registryRecordActivity.create({
    data: { organizationId: viewer.organizationId, recordId, kind, userId: viewer.userId, ...extra },
  });
}

function requireReason(reason: string | null | undefined, what: string): string {
  const why = reason?.trim() ?? "";
  if (why.length < 5) throw new RegistryError(`Give the reason for ${what} (at least a few words).`);
  if (why.length > 1000) throw new RegistryError("Keep the reason under 1000 characters.");
  return why;
}

async function loadRecord(tx: Tx, viewer: RegistryViewer, recordId: string, allowDeleted = false) {
  const record = await tx.registryRecord.findFirst({
    where: { id: recordId, organizationId: viewer.organizationId },
    include: { referenceType: { select: { id: true, name: true, code: true, sequenceId: true, isActive: true, issuingDepartmentIds: true, issuingUserIds: true, issuerMode: true } } },
  });
  if (!record || !canSeeRecord(viewer, record, { allowDeleted })) throw new RegistryError("We couldn't find this record. It may have been deleted — refresh the page.");
  return record;
}

function errorMessage(error: unknown): string | null {
  if (error instanceof RegistryError || error instanceof NumberingError) return error.message;
  return null;
}

// ---------------------------------------------------------------------------
// Duplicate check (also used live by the register form)
// ---------------------------------------------------------------------------

export type DuplicateCheck =
  | { status: "free"; normalized: string; namespace: string }
  | { status: "taken"; normalized: string; namespace: string; existing: { id: string; reference: string; subject: string } | null };

/**
 * Whether a reference is already in the register in the given namespace.
 * The existing record is only described when the viewer may see it, so the
 * check never discloses a confidential record's subject.
 */
export async function checkDuplicate(
  db: Tx,
  viewer: RegistryViewer,
  referenceNumber: string,
  issuingAuthorityId: string | null,
): Promise<DuplicateCheck> {
  let rule = coerceNormalization("STANDARD");
  if (issuingAuthorityId) {
    const authority = await db.registryDestination.findFirst({
      where: { id: issuingAuthorityId, organizationId: viewer.organizationId },
      select: { normalization: true },
    });
    if (!authority) throw new RegistryError("We couldn't find the issuing authority you chose. It may have been removed — refresh the page and choose again.");
    rule = coerceNormalization(authority.normalization);
  }
  const namespace = namespaceFor(issuingAuthorityId);
  const normalized = normalizeReference(referenceNumber, rule);
  const found = await db.registryRecord.findFirst({
    where: { organizationId: viewer.organizationId, namespaceKey: namespace, normalizedReference: normalized },
    select: { id: true, referenceNumber: true, subject: true, organizationId: true, createdByUserId: true, departmentId: true, confidentiality: true, deletedAt: true },
  });
  // Internal numbers issued by a sequence also block (issuance rows include
  // numbers whose record is in the recycle bin).
  const issued =
    !found && !issuingAuthorityId
      ? await db.numberIssuance.findFirst({
          where: { organizationId: viewer.organizationId, reference: { equals: referenceNumber.trim(), mode: "insensitive" } },
          select: { id: true },
        })
      : null;
  if (!found && !issued) return { status: "free", normalized, namespace };
  const visible = found && canSeeRecord(viewer, found);
  return {
    status: "taken",
    normalized,
    namespace,
    existing: visible ? { id: found.id, reference: found.referenceNumber ?? "", subject: found.subject } : null,
  };
}

// ---------------------------------------------------------------------------
// Registering numbers issued elsewhere
// ---------------------------------------------------------------------------

export type RegisterResult =
  | { status: "registered"; recordId: string; reference: string }
  | { status: "invalid"; fieldErrors: FieldErrors; message: string }
  | { status: "duplicate"; message: string; existingId: string | null }
  | { status: "error"; message: string };

/**
 * Records a number that was not generated here:
 * - MANUAL: an internal number issued outside the system (internal namespace,
 *   so the sequence will skip it);
 * - EXTERNAL: an official number of another authority (that authority's
 *   namespace; this organisation never claims to have issued it);
 * - HISTORICAL: an earlier register entry, with its original date.
 *
 * Registering never moves a counter and never implies approval.
 */
export async function registerReference(
  viewer: RegistryViewer,
  input: RegisterInput,
  meta: Audit,
  now: Date = new Date(),
): Promise<RegisterResult> {
  const organizationId = viewer.organizationId;
  const type = await prisma.registryReferenceType.findFirst({
    where: { id: input.referenceTypeId, organizationId },
    select: { id: true, code: true, name: true, isActive: true, issuingDepartmentIds: true, issuingUserIds: true, descriptionRequired: true, issuerMode: true, defaultDestinationId: true, recordKind: true },
  });
  const fieldErrors: FieldErrors = validateGenerateInput(input, { descriptionRequired: false });
  if (!type) fieldErrors.referenceTypeId = "Choose a reference type.";
  const numberError = validateDisplayedReference(input.referenceNumber);
  if (numberError) fieldErrors.referenceNumber = numberError;
  const authorityId = input.source === "EXTERNAL" ? input.issuingAuthorityId || type?.defaultDestinationId || null : null;
  if (input.source === "EXTERNAL" && !authorityId) fieldErrors.issuingAuthorityId = "Choose the authority that issued this number.";
  if (type?.issuerMode === "EXTERNAL" && input.source !== "EXTERNAL") {
    fieldErrors.source = `${type.name} numbers are issued by an external authority: register them as external.`;
  }
  if (input.source === "HISTORICAL" && !input.recordDate) {
    // Allowed (unknown dates are not invented), but worth a gentle nudge in the UI.
  }
  if (Object.keys(fieldErrors).length > 0 || !type) {
    return { status: "invalid", fieldErrors, message: "Check the highlighted fields." };
  }
  if (!canRegisterType(viewer, type)) {
    return { status: "error", message: `You are not authorised to register ${type.name} references.` };
  }
  if (input.details && input.details.kind !== type.recordKind) {
    return { status: "error", message: `These details do not fit a ${type.name} reference.` };
  }

  const reference = input.referenceNumber.trim().replace(/\s+/g, " ");
  try {
    return await prisma.$transaction(async (tx) => {
      await assertOwnedLookups(tx, organizationId, { ...input, issuingAuthorityId: authorityId });
      const duplicate = await checkDuplicate(tx, viewer, reference, authorityId);
      if (duplicate.status === "taken") {
        return {
          status: "duplicate" as const,
          existingId: duplicate.existing?.id ?? null,
          message: duplicate.existing
            ? `${duplicate.existing.reference} is already in the register (${duplicate.existing.subject}).`
            : "This reference is already in the register.",
        };
      }
      const record = await tx.registryRecord.create({
        data: {
          organizationId,
          referenceTypeId: type.id,
          referenceNumber: reference,
          normalizedReference: duplicate.normalized,
          namespaceKey: duplicate.namespace,
          referenceSource: input.source,
          issuingAuthorityId: authorityId,
          subject: input.subject.trim(),
          description: input.description.trim() || null,
          departmentId: input.departmentId,
          destinationId: input.destinationId,
          categoryId: input.categoryId,
          locationId: input.locationId ?? null,
          businessUnitId: input.businessUnitId ?? null,
          responsibleOfficer: input.responsibleOfficer?.trim() || null,
          recordDate: input.recordDate ? new Date(`${input.recordDate}T00:00:00Z`) : null,
          confidentiality: input.confidentiality,
          tags: input.tags ?? [],
          issuanceStatus: input.source === "HISTORICAL" ? "IMPORTED" : "REGISTERED",
          adminStatus: "ISSUED",
          createdByUserId: viewer.userId,
          createdAt: now,
        },
        select: { id: true },
      });
      if (input.details) await writeKindDetails(tx, viewer, record.id, input.details);
      await activity(tx, viewer, record.id, "REGISTERED", {
        message: `${reference} registered as ${type.name} (${REFERENCE_SOURCE_LABELS[input.source].toLowerCase()}).`,
        newValue: reference,
      });
      await audit(tx, viewer, meta, "REGISTER", record.id, `Registered ${reference} (${type.name}, ${input.source.toLowerCase()})`, {
        newValues: { reference, referenceType: type.code, source: input.source, issuingAuthorityId: authorityId, confidentiality: input.confidentiality },
      });
      return { status: "registered" as const, recordId: record.id, reference };
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { status: "duplicate", existingId: null, message: "This reference is already in the register." };
    }
    const message = errorMessage(error);
    if (message) return { status: "error", message };
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Batches and reservations
// ---------------------------------------------------------------------------

export type BatchResult =
  | { status: "issued"; records: { id: string; reference: string }[]; repeated: boolean }
  | { status: "invalid"; fieldErrors: FieldErrors; message: string }
  | { status: "error"; message: string };

/**
 * Issues (or reserves) `count` consecutive references of one type in ONE
 * transaction: all or none. Each gets the idempotency key `<key>#<n>`, so a
 * retried batch returns the references already issued.
 *
 * Reserved references hold their number until `reservedUntil`; using one
 * turns it into an issued reference, and an unused one lapses with its
 * number retired (never reissued).
 */
export async function issueBatch(
  viewer: RegistryViewer,
  input: GenerateInput & { count: number; reserve: boolean; holdDays?: number },
  meta: Audit,
  now: Date = new Date(),
): Promise<BatchResult> {
  const organizationId = viewer.organizationId;
  if (!viewer.canReserve && !viewer.canManage) {
    return { status: "error", message: "You don't have access to reserve references or issue several at once. Ask an administrator if you need it." };
  }
  const count = Math.trunc(input.count);
  if (!Number.isFinite(count) || count < 1 || count > MAX_BATCH) {
    return { status: "invalid", fieldErrors: {}, message: `Choose between 1 and ${MAX_BATCH} references.` };
  }
  const holdDays = Math.trunc(input.holdDays ?? 14);
  if (input.reserve && (holdDays < 1 || holdDays > MAX_RESERVATION_DAYS)) {
    return { status: "invalid", fieldErrors: {}, message: `Hold reservations for 1 to ${MAX_RESERVATION_DAYS} days.` };
  }
  const subject = input.subject.trim() || (input.reserve ? "Reserved reference" : "");
  const fieldErrors = validateGenerateInput({ ...input, subject }, { descriptionRequired: false });
  const type = await prisma.registryReferenceType.findFirst({
    where: { id: input.referenceTypeId, organizationId },
    select: { id: true, code: true, name: true, isActive: true, sequenceId: true, issuingDepartmentIds: true, issuingUserIds: true, issuerMode: true },
  });
  if (!type) fieldErrors.referenceTypeId = "Choose a reference type.";
  if (Object.keys(fieldErrors).length > 0 || !type) return { status: "invalid", fieldErrors, message: "Check the highlighted fields." };
  if (!canIssueType(viewer, type)) return { status: "error", message: `You are not authorised to issue ${type.name} references.` };

  const keys = Array.from({ length: count }, (_, index) => `${input.idempotencyKey}#${index + 1}`);
  const earlier = await prisma.numberIssuance.findMany({
    where: { organizationId, idempotencyKey: { in: keys } },
    select: { reference: true, registryRecordId: true, idempotencyKey: true },
  });
  if (earlier.length === count) {
    const ordered = keys.map((key) => earlier.find((row) => row.idempotencyKey === key)!);
    return { status: "issued", repeated: true, records: ordered.map((row) => ({ id: row.registryRecordId!, reference: row.reference })) };
  }
  if (earlier.length > 0) return { status: "error", message: "Part of this batch was already issued. Reload the page." };

  const reservedUntil = input.reserve ? new Date(now.getTime() + holdDays * 86_400_000) : null;
  try {
    const records = await prisma.$transaction(
      async (tx) => {
        await assertOwnedLookups(tx, organizationId, input);
        const out: { id: string; reference: string }[] = [];
        for (const key of keys) {
          const record = await tx.registryRecord.create({
            data: {
              organizationId,
              referenceTypeId: type.id,
              subject,
              description: input.description.trim() || null,
              departmentId: input.departmentId,
              destinationId: input.destinationId,
              categoryId: input.categoryId,
              locationId: input.locationId ?? null,
              businessUnitId: input.businessUnitId ?? null,
              projectCode: input.projectCode ?? null,
              responsibleOfficer: input.responsibleOfficer?.trim() || null,
              confidentiality: input.confidentiality,
              tags: input.tags ?? [],
              issuanceStatus: "DRAFT",
              referenceSource: "GENERATED",
              createdByUserId: viewer.userId,
              createdAt: now,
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
          const status = input.reserve ? "RESERVED" : "ISSUED";
          await tx.numberIssuance.create({
            data: {
              organizationId,
              sequenceId: type.sequenceId!,
              schemeVersionId: allocation.schemeVersionId,
              periodKey: allocation.periodKey,
              scopeKey: allocation.scopeKey,
              sequenceValue: allocation.sequenceValue,
              reference: allocation.reference,
              status,
              origin: "GENERATED",
              idempotencyKey: key,
              registryRecordId: record.id,
              issuedByUserId: viewer.userId,
              issuedAt: now,
              reservedUntil,
            },
          });
          await tx.registryRecord.update({
            where: { id: record.id },
            data: {
              referenceNumber: allocation.reference,
              normalizedReference: normalizeReference(allocation.reference),
              financialPeriod: allocation.financialPeriod,
              issuanceStatus: status,
              reservedUntil,
            },
          });
          await tx.registryRecordActivity.create({
            data: {
              organizationId,
              recordId: record.id,
              kind: input.reserve ? "RESERVED" : "ISSUED",
              message: input.reserve
                ? `${allocation.reference} reserved until ${reservedUntil!.toISOString().slice(0, 10)}.`
                : `${allocation.reference} issued as ${type.name} (batch of ${count}).`,
              newValue: allocation.reference,
              userId: viewer.userId,
              createdAt: now,
            },
          });
          out.push({ id: record.id, reference: allocation.reference });
        }
        await recordAuditEvent(tx, {
          ...meta,
          userId: viewer.userId,
          organizationId,
          moduleKey: REGISTRY_MODULE_KEY,
          action: input.reserve ? "RESERVE" : "ISSUE_BATCH",
          entityType: "RegistryRecord",
          entityId: out[0]?.id ?? null,
          description: `${input.reserve ? "Reserved" : "Issued"} ${count} ${type.name} reference${count === 1 ? "" : "s"}: ${out[0]?.reference}${count > 1 ? ` – ${out[out.length - 1]?.reference}` : ""}`,
          newValues: { references: out.map((row) => row.reference), reservedUntil: reservedUntil?.toISOString() ?? null },
        });
        return out;
      },
      { timeout: 60_000 },
    );
    return { status: "issued", records, repeated: false };
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const winners = await prisma.numberIssuance.findMany({
        where: { organizationId, idempotencyKey: { in: keys } },
        select: { reference: true, registryRecordId: true, idempotencyKey: true },
      });
      if (winners.length === count) {
        const ordered = keys.map((key) => winners.find((row) => row.idempotencyKey === key)!);
        return { status: "issued", repeated: true, records: ordered.map((row) => ({ id: row.registryRecordId!, reference: row.reference })) };
      }
      return { status: "error", message: "A reference in this range already exists. Ask an administrator to set the sequence's next number, then try again." };
    }
    const message = errorMessage(error);
    if (message) return { status: "error", message };
    throw error;
  }
}

/** Turns a reservation into an issued reference with its real particulars. */
export async function issueFromReservation(
  viewer: RegistryViewer,
  recordId: string,
  input: { subject: string; description: string | null },
  meta: Audit,
  now: Date = new Date(),
): Promise<string> {
  const subject = input.subject.trim();
  if (!subject) throw new RegistryError("Enter the subject.");
  if (subject.length > 300) throw new RegistryError("Keep the subject under 300 characters.");
  return prisma.$transaction(async (tx) => {
    const record = await loadRecord(tx, viewer, recordId);
    if (record.issuanceStatus !== "RESERVED") throw new RegistryError("This reference is not a reservation.");
    if (record.createdByUserId !== viewer.userId && !viewer.canManage && !viewer.canEdit) {
      throw new RegistryError("Only the person who reserved it (or an editor) can use this reservation.");
    }
    if (record.reservedUntil && record.reservedUntil < now) {
      throw new RegistryError("This reservation has lapsed. Its number is retired; generate a new reference.");
    }
    await tx.numberIssuance.updateMany({
      where: { registryRecordId: record.id, organizationId: viewer.organizationId, status: "RESERVED" },
      data: { status: "ISSUED", statusChangedAt: now, statusChangedByUserId: viewer.userId },
    });
    await tx.registryRecord.update({
      where: { id: record.id },
      data: {
        subject,
        description: input.description?.trim() || null,
        issuanceStatus: "ISSUED",
        reservedUntil: null,
        version: { increment: 1 },
      },
    });
    await activity(tx, viewer, record.id, "RESERVATION_USED", { message: `${record.referenceNumber} put into use.`, newValue: "ISSUED" });
    await audit(tx, viewer, meta, "USE_RESERVATION", record.id, `Used reservation ${record.referenceNumber}`);
    return record.referenceNumber ?? "";
  });
}

/** Releases a reservation early. The number is retired, never reissued. */
export async function releaseReservation(viewer: RegistryViewer, recordId: string, reason: string, meta: Audit): Promise<void> {
  const why = requireReason(reason, "releasing the reservation");
  await prisma.$transaction(async (tx) => {
    const record = await loadRecord(tx, viewer, recordId);
    if (record.issuanceStatus !== "RESERVED") throw new RegistryError("This reference is not a reservation.");
    if (record.createdByUserId !== viewer.userId && !viewer.canManage && !viewer.canCancel) {
      throw new RegistryError("Only the person who reserved it (or an administrator) can release this reservation.");
    }
    await lapse(tx, viewer.organizationId, record.id, viewer.userId, why);
    await audit(tx, viewer, meta, "RELEASE_RESERVATION", record.id, `Released reservation ${record.referenceNumber}: ${why}`);
  });
}

async function lapse(tx: Tx, organizationId: string, recordId: string, userId: string | null, reason: string) {
  const now = new Date();
  await tx.numberIssuance.updateMany({
    where: { registryRecordId: recordId, organizationId, status: "RESERVED" },
    data: { status: "LAPSED", statusReason: reason, statusChangedAt: now, statusChangedByUserId: userId },
  });
  await tx.registryRecord.update({
    where: { id: recordId },
    data: { issuanceStatus: "LAPSED", version: { increment: 1 } },
  });
  await tx.registryRecordActivity.create({
    data: { organizationId, recordId, kind: "LAPSED", reason, previousValue: "RESERVED", newValue: "LAPSED", userId },
  });
}

/** Scheduled job: reservations past their hold date lapse. Returns how many. */
export async function lapseExpiredReservations(now: Date = new Date()): Promise<number> {
  const due = await prisma.registryRecord.findMany({
    where: { issuanceStatus: "RESERVED", reservedUntil: { lt: now } },
    select: { id: true, organizationId: true, referenceNumber: true },
    take: 500,
  });
  for (const record of due) {
    await prisma.$transaction(async (tx) => {
      const fresh = await tx.registryRecord.findFirst({ where: { id: record.id, issuanceStatus: "RESERVED" }, select: { id: true } });
      if (!fresh) return;
      await lapse(tx, record.organizationId, record.id, null, "Reservation hold period ended.");
      await recordAuditEvent(tx, {
        organizationId: record.organizationId,
        moduleKey: REGISTRY_MODULE_KEY,
        action: "LAPSE_RESERVATION",
        entityType: "RegistryRecord",
        entityId: record.id,
        description: `Reservation ${record.referenceNumber} lapsed; the number is retired.`,
      });
    });
  }
  return due.length;
}

// ---------------------------------------------------------------------------
// Recycle bin and legal hold
// ---------------------------------------------------------------------------

/**
 * Moves a record to the recycle bin. Its number stays retired (the issuance
 * row is untouched), its links and history stay, and it disappears from the
 * register, search and exports until restored.
 */
export async function moveToRecycleBin(viewer: RegistryViewer, recordId: string, reason: string, meta: Audit): Promise<void> {
  if (!viewer.canDelete) throw new RegistryError("You don't have access to delete references. Ask an administrator if you need it.");
  const why = requireReason(reason, "deleting this reference");
  await prisma.$transaction(async (tx) => {
    const record = await loadRecord(tx, viewer, recordId);
    if (record.legalHold) throw new RegistryError("This reference is on legal hold, so it can't be deleted. Ask a Registry manager to lift the hold first.");
    await tx.registryRecord.update({
      where: { id: record.id },
      data: { deletedAt: new Date(), deletedByUserId: viewer.userId, deleteReason: why, version: { increment: 1 } },
    });
    await activity(tx, viewer, record.id, "DELETED", { reason: why });
    await audit(tx, viewer, meta, "SOFT_DELETE", record.id, `Moved ${record.referenceNumber ?? "draft"} to the recycle bin: ${why}`);
  });
}

export async function restoreFromRecycleBin(viewer: RegistryViewer, recordId: string, meta: Audit): Promise<void> {
  if (!viewer.canRestore) throw new RegistryError("You don't have access to restore references. Ask an administrator if you need it.");
  await prisma.$transaction(async (tx) => {
    const record = await loadRecord(tx, viewer, recordId, true);
    if (!record.deletedAt) return;
    await tx.registryRecord.update({
      where: { id: record.id },
      data: { deletedAt: null, deletedByUserId: null, deleteReason: null, version: { increment: 1 } },
    });
    await activity(tx, viewer, record.id, "UNDELETED", { previousValue: record.deleteReason });
    await audit(tx, viewer, meta, "UNDELETE", record.id, `Restored ${record.referenceNumber ?? "draft"} from the recycle bin`);
  });
}

export async function setLegalHold(
  viewer: RegistryViewer,
  recordId: string,
  hold: boolean,
  reason: string,
  meta: Audit,
): Promise<void> {
  if (!viewer.canLegalHold) throw new RegistryError("You don't have access to manage legal holds. Ask an administrator if you need it.");
  const why = requireReason(reason, hold ? "the legal hold" : "lifting the legal hold");
  let changed = false;
  await prisma.$transaction(async (tx) => {
    const record = await loadRecord(tx, viewer, recordId, true);
    if (record.legalHold === hold) return;
    await tx.registryRecord.update({
      where: { id: record.id },
      data: hold
        ? { legalHold: true, legalHoldReason: why, legalHoldAt: new Date(), legalHoldByUserId: viewer.userId, version: { increment: 1 } }
        : { legalHold: false, legalHoldReason: null, legalHoldAt: null, legalHoldByUserId: null, version: { increment: 1 } },
    });
    await activity(tx, viewer, record.id, hold ? "LEGAL_HOLD" : "LEGAL_HOLD_LIFTED", { reason: why });
    await audit(tx, viewer, meta, hold ? "LEGAL_HOLD" : "LEGAL_HOLD_LIFT", record.id, `${hold ? "Legal hold on" : "Legal hold lifted from"} ${record.referenceNumber ?? "draft"}: ${why}`);
    changed = true;
  });
  if (changed) await notifyLegalHoldChange(recordId, hold, viewer.userId);
}

/**
 * Whether a record may be removed permanently (number handed back): owner
 * decision D1 — a fresh mistake only. Returns the reasons it may not.
 */
export async function permanentRemovalBlockers(
  db: Tx,
  organizationId: string,
  recordId: string,
  now: Date = new Date(),
): Promise<string[]> {
  const record = await db.registryRecord.findFirst({
    where: { id: recordId, organizationId },
    select: {
      createdAt: true,
      legalHold: true,
      referenceNumber: true,
      supersededByRecordId: true,
      _count: { select: { attachments: { where: { removedAt: null } }, supersedes: true } },
    },
  });
  if (!record) return ["We couldn't find this record. It may have been deleted — refresh the page."];
  const blockers: string[] = [];
  if (record.legalHold) blockers.push("It is under legal hold.");
  if (record.referenceNumber) {
    const ageHours = (now.getTime() - record.createdAt.getTime()) / 3_600_000;
    if (ageHours > PERMANENT_REMOVAL_WINDOW_HOURS) {
      blockers.push(
        `It is more than ${PERMANENT_REMOVAL_WINDOW_HOURS} hours old, so its number stays retired. Move it to the recycle bin, or void it, instead.`,
      );
    }
  }
  if (record._count.attachments > 0) blockers.push("It has attached documents. Remove them first, or use the recycle bin.");
  if (record.supersededByRecordId || record._count.supersedes > 0) {
    blockers.push("It is part of a supersession chain. Use the recycle bin instead.");
  }
  const spending = await db.registryExpenditure.count({
    where: { organizationId, OR: [{ authorityRecordId: recordId }, { requisitionRecordId: recordId }] },
  });
  if (spending > 0) blockers.push("Spending has been recorded against it. Use the recycle bin instead.");
  const links = await countLiveLinks(db, organizationId, recordId);
  if (links > 0) {
    blockers.push(`It is linked to ${links} other record${links === 1 ? "" : "s"}. Remove the links first, or use the recycle bin.`);
  }
  return blockers;
}

// ---------------------------------------------------------------------------
// Supersession and controlled corrections
// ---------------------------------------------------------------------------

/**
 * Replaces an issued reference with a new one of the same type: the old
 * record becomes SUPERSEDED (number retired, history kept) and points at the
 * new one, which copies its particulars. Used when a generated number itself
 * was wrong (wrong type of sequence, wrong department code…).
 */
export async function supersedeReference(
  viewer: RegistryViewer,
  recordId: string,
  input: { reason: string; referenceTypeId?: string | null; departmentId?: string | null; idempotencyKey: string },
  meta: Audit,
  now: Date = new Date(),
): Promise<{ recordId: string; reference: string }> {
  if (!viewer.canCorrect) throw new RegistryError("You don't have access to supersede references. Ask an administrator if you need it.");
  const why = requireReason(input.reason, "superseding this reference");
  return prisma.$transaction(async (tx) => {
    const old = await loadRecord(tx, viewer, recordId);
    if (old.legalHold) throw new RegistryError("This reference is on legal hold, so it can't be changed. Ask a Registry manager to lift the hold first.");
    if (!["ISSUED", "REGISTERED", "IMPORTED"].includes(old.issuanceStatus)) {
      throw new RegistryError("Only an issued or registered reference can be superseded.");
    }
    const typeId = input.referenceTypeId || old.referenceTypeId;
    const type = await tx.registryReferenceType.findFirst({
      where: { id: typeId, organizationId: viewer.organizationId },
      select: { id: true, code: true, name: true, sequenceId: true, isActive: true, issuingDepartmentIds: true, issuingUserIds: true, issuerMode: true },
    });
    if (!type || !canIssueType(viewer, type)) throw new RegistryError("You cannot issue a replacement of that type.");
    const departmentId = input.departmentId === undefined ? old.departmentId : input.departmentId;
    await assertOwnedLookups(tx, viewer.organizationId, { departmentId, destinationId: null, categoryId: null });

    const fresh = await tx.registryRecord.create({
      data: {
        organizationId: viewer.organizationId,
        referenceTypeId: type.id,
        subject: old.subject,
        description: old.description,
        departmentId,
        destinationId: old.destinationId,
        categoryId: old.categoryId,
        locationId: old.locationId,
        businessUnitId: old.businessUnitId,
        projectCode: old.projectCode,
        responsibleDepartmentId: old.responsibleDepartmentId,
        responsibleOfficer: old.responsibleOfficer,
        recordDate: old.recordDate,
        confidentiality: old.confidentiality,
        approvalStatus: old.approvalStatus,
        implementationStatus: old.implementationStatus,
        tags: old.tags,
        issuanceStatus: "DRAFT",
        referenceSource: "GENERATED",
        createdByUserId: viewer.userId,
        createdAt: now,
      },
      select: { id: true },
    });
    const allocation = await allocateOfficialReference(tx, {
      organizationId: viewer.organizationId,
      sequenceId: type.sequenceId!,
      timeZone: viewer.timeZone,
      at: now,
      typeCode: type.code,
      departmentId,
      locationId: old.locationId,
      businessUnitId: old.businessUnitId,
      projectCode: old.projectCode,
    });
    await tx.numberIssuance.create({
      data: {
        organizationId: viewer.organizationId,
        sequenceId: type.sequenceId!,
        schemeVersionId: allocation.schemeVersionId,
        periodKey: allocation.periodKey,
        scopeKey: allocation.scopeKey,
        sequenceValue: allocation.sequenceValue,
        reference: allocation.reference,
        status: "ISSUED",
        origin: "GENERATED",
        idempotencyKey: input.idempotencyKey,
        registryRecordId: fresh.id,
        issuedByUserId: viewer.userId,
        issuedAt: now,
      },
    });
    await tx.registryRecord.update({
      where: { id: fresh.id },
      data: {
        referenceNumber: allocation.reference,
        normalizedReference: normalizeReference(allocation.reference),
        financialPeriod: allocation.financialPeriod,
        issuanceStatus: "ISSUED",
      },
    });
    await tx.numberIssuance.updateMany({
      where: { registryRecordId: old.id, organizationId: viewer.organizationId },
      data: { status: "SUPERSEDED", statusReason: why, statusChangedAt: now, statusChangedByUserId: viewer.userId },
    });
    await tx.registryRecord.update({
      where: { id: old.id },
      data: { issuanceStatus: "SUPERSEDED", supersededByRecordId: fresh.id, version: { increment: 1 } },
    });
    await activity(tx, viewer, old.id, "SUPERSEDED", { reason: why, previousValue: old.referenceNumber, newValue: allocation.reference });
    await activity(tx, viewer, fresh.id, "ISSUED", {
      message: `${allocation.reference} issued to replace ${old.referenceNumber}.`,
      newValue: allocation.reference,
      reason: why,
    });
    await audit(tx, viewer, meta, "SUPERSEDE", old.id, `Superseded ${old.referenceNumber} by ${allocation.reference}: ${why}`, {
      oldValues: { reference: old.referenceNumber },
      newValues: { reference: allocation.reference, recordId: fresh.id },
    });
    return { recordId: fresh.id, reference: allocation.reference };
  });
}

/**
 * Corrects a mistyped number on a registered reference (manual, external or
 * historical without an issuance row). Generated numbers are never edited:
 * supersede them instead. The previous number is kept in the history.
 */
export async function correctReferenceNumber(
  viewer: RegistryViewer,
  recordId: string,
  input: { referenceNumber: string; reason: string; expectedVersion: number },
  meta: Audit,
): Promise<string> {
  if (!viewer.canCorrect) throw new RegistryError("You don't have access to correct reference numbers. Ask an administrator if you need it.");
  const why = requireReason(input.reason, "the correction");
  const numberError = validateDisplayedReference(input.referenceNumber);
  if (numberError) throw new RegistryError(numberError);
  const next = input.referenceNumber.trim().replace(/\s+/g, " ");
  try {
    return await prisma.$transaction(async (tx) => {
      const record = await loadRecord(tx, viewer, recordId);
      if (record.legalHold) throw new RegistryError("This reference is on legal hold, so it can't be changed. Ask a Registry manager to lift the hold first.");
      if (record.referenceSource === "GENERATED") {
        throw new RegistryError("Numbers generated here cannot be edited. Supersede the reference to issue a replacement.");
      }
      const issuance = await tx.numberIssuance.findFirst({ where: { registryRecordId: record.id }, select: { id: true } });
      if (issuance) {
        throw new RegistryError("This number came from an imported register and is recorded in its sequence. Supersede it instead.");
      }
      if (record.version !== input.expectedVersion) {
        throw new RegistryError("Someone else changed this reference after you opened it. Refresh the page to see their changes, then try again.");
      }
      const authorityId = record.referenceSource === "EXTERNAL" ? record.issuingAuthorityId : null;
      const duplicate = await checkDuplicate(tx, viewer, next, authorityId);
      if (duplicate.status === "taken" && duplicate.existing?.id !== record.id) {
        throw new RegistryError(
          duplicate.existing ? `${duplicate.existing.reference} is already in the register.` : "That reference is already in the register.",
        );
      }
      await tx.registryRecord.update({
        where: { id: record.id },
        data: { referenceNumber: next, normalizedReference: duplicate.normalized, version: { increment: 1 } },
      });
      await activity(tx, viewer, record.id, "CORRECTED", {
        field: "referenceNumber",
        previousValue: record.referenceNumber,
        newValue: next,
        reason: why,
      });
      await audit(tx, viewer, meta, "CORRECT_REFERENCE", record.id, `Corrected ${record.referenceNumber} to ${next}: ${why}`, {
        oldValues: { reference: record.referenceNumber },
        newValues: { reference: next },
      });
      return next;
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) throw new RegistryError("That reference is already in the register.");
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Bulk actions on the register
// ---------------------------------------------------------------------------

export type BulkAction =
  | { kind: "archive" }
  | { kind: "unarchive" }
  | { kind: "recycle"; reason: string }
  | { kind: "approval"; status: string }
  | { kind: "implementation"; status: string }
  | { kind: "department"; departmentId: string | null; reason: string };

/**
 * Applies one action to up to 200 visible records. Each record is checked
 * on its own (visibility, rights, legal hold); the result lists what was
 * skipped and why rather than failing the whole batch.
 */
export async function bulkUpdate(
  viewer: RegistryViewer,
  recordIds: string[],
  action: BulkAction,
  meta: Audit,
): Promise<{ updated: number; skipped: { reference: string; reason: string }[] }> {
  const ids = [...new Set(recordIds)].slice(0, 200);
  let updated = 0;
  const skipped: { reference: string; reason: string }[] = [];
  for (const id of ids) {
    const row = await prisma.registryRecord.findFirst({
      where: { id, organizationId: viewer.organizationId },
      select: { referenceNumber: true, subject: true, version: true },
    });
    const label = row?.referenceNumber ?? row?.subject ?? id;
    try {
      switch (action.kind) {
        case "archive":
        case "unarchive":
          await setArchived(viewer, id, action.kind === "archive", meta);
          break;
        case "recycle":
          await moveToRecycleBin(viewer, id, action.reason, meta);
          break;
        case "approval":
          await updateParticulars(viewer, id, { expectedVersion: row?.version ?? -1, reason: null, approvalStatus: action.status }, meta);
          break;
        case "implementation":
          await updateParticulars(viewer, id, { expectedVersion: row?.version ?? -1, reason: null, implementationStatus: action.status }, meta);
          break;
        case "department":
          await updateParticulars(viewer, id, { expectedVersion: row?.version ?? -1, reason: action.reason, departmentId: action.departmentId }, meta);
          break;
      }
      updated += 1;
    } catch (error) {
      const message = errorMessage(error);
      if (!message) throw error;
      skipped.push({ reference: label, reason: message });
    }
  }
  return { updated, skipped };
}
