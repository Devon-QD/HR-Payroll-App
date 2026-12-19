import { formatDisplayDate } from "@/src/lib/format";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { APP_TIME_ZONE } from "@/src/lib/today";
import { localDateIn } from "@/src/modules/numbering/lib/numbering-format";
import { parseRequisitionHeader, writeRequisitionHeader, type RequisitionHeader } from "@/src/modules/registry/services/registry-requisitions";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import {
  canEditRecord,
  canSeeRecord,
  recordVisibilityWhere,
  type RegistryViewer,
} from "@/src/modules/registry/data/registry-access";
import {
  capabilityOn,
  ACTION_STATUS_LABELS,
  CORRESPONDENCE_DIRECTION_LABELS,
  LIVE_ACTION_STATUSES,
  PARTY_MAX,
  TITLE_MAX,
  coerceActionStatus,
  coerceChannel,
  coerceClassification,
  coerceDirection,
  coerceMeetingStatus,
  coerceRecordKind,
  type ActionStatus,
  type CorrespondenceChannel,
  type CorrespondenceDirection,
  type DecisionClassification,
  type MeetingStatus,
  type RecordKind,
} from "@/src/modules/registry/lib/registry-rules";
import { REGISTRY_MODULE_KEY, RegistryError } from "@/src/modules/registry/services/registry-service";

/**
 * R3 details by record kind (correspondence, meeting, decision) and the
 * action tracker. Details live in 1:1 tables keyed by the record, so every
 * letter, meeting and decision keeps its reference, links, documents,
 * history and permissions.
 */

type Tx = Prisma.TransactionClient;
type Meta = Partial<AuditRequestMetadata>;
type FieldErrors = Record<string, string>;

// ---------------------------------------------------------------------------
// Input parsing (shared by the generate form and the record page)
// ---------------------------------------------------------------------------

export type CorrespondenceInput = {
  direction: CorrespondenceDirection;
  channel: CorrespondenceChannel;
  counterpartName: string | null;
  counterpartOrganisation: string | null;
  theirReference: string | null;
  theirDate: Date | null;
  transmittedOn: Date | null;
  responseRequired: boolean;
  responseDueDate: Date | null;
  assignedToUserId: string | null;
};

export type MeetingInput = {
  bodyName: string;
  meetingNumber: string | null;
  meetingDate: Date;
  location: string | null;
  status: MeetingStatus;
  minutesConfirmedOn: Date | null;
};

export type DecisionInput = {
  meetingRecordId: string | null;
  submissionRecordId: string | null;
  classification: DecisionClassification;
  agendaOrder: number | null;
};

export type KindDetails =
  | { kind: "CORRESPONDENCE"; correspondence: CorrespondenceInput }
  | { kind: "MEETING"; meeting: MeetingInput }
  | { kind: "DECISION"; decision: DecisionInput }
  | { kind: "REQUISITION"; requisition: RequisitionHeader };

type Raw = (key: string) => string;

function clean(value: string, max = PARTY_MAX): string | null {
  const text = value.trim().slice(0, max);
  return text ? text : null;
}

function dateOrNull(value: string, errors: FieldErrors, key: string): Date | null {
  const text = value.trim();
  if (!text) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(`${text}T00:00:00Z`))) {
    errors[key] = "Enter a valid date.";
    return null;
  }
  return new Date(`${text}T00:00:00Z`);
}

/**
 * Reads the details for a record kind from form values. GENERAL and
 * SUBMISSION carry no extra details (null). Errors are keyed by field.
 */
export function parseKindDetails(kindValue: unknown, raw: Raw): { details: KindDetails | null; errors: FieldErrors } {
  const kind = coerceRecordKind(kindValue);
  const errors: FieldErrors = {};
  if (kind === "CORRESPONDENCE") {
    const direction = coerceDirection(raw("direction"));
    if (!direction) errors.direction = "Choose incoming, outgoing or internal.";
    const responseRequired = raw("responseRequired") === "on" || raw("responseRequired") === "true";
    const responseDueDate = dateOrNull(raw("responseDueDate"), errors, "responseDueDate");
    const details: CorrespondenceInput = {
      direction: direction ?? "INCOMING",
      channel: coerceChannel(raw("channel")),
      counterpartName: clean(raw("counterpartName")),
      counterpartOrganisation: clean(raw("counterpartOrganisation")),
      theirReference: clean(raw("theirReference"), 120),
      theirDate: dateOrNull(raw("theirDate"), errors, "theirDate"),
      transmittedOn: dateOrNull(raw("transmittedOn"), errors, "transmittedOn"),
      responseRequired,
      responseDueDate: responseRequired ? responseDueDate : null,
      assignedToUserId: clean(raw("assignedToUserId"), 64),
    };
    if (direction === "INCOMING" && !details.counterpartName && !details.counterpartOrganisation) {
      errors.counterpartName = "Say who it is from.";
    }
    if (direction === "OUTGOING" && !details.counterpartName && !details.counterpartOrganisation) {
      errors.counterpartName = "Say who it is to.";
    }
    if (responseRequired && !details.responseDueDate) errors.responseDueDate = "Give the date a reply is due.";
    return { details: { kind, correspondence: details }, errors };
  }
  if (kind === "MEETING") {
    const bodyName = clean(raw("bodyName"));
    if (!bodyName) errors.bodyName = "Name the Board, committee or council.";
    const meetingDate = dateOrNull(raw("meetingDate"), errors, "meetingDate");
    if (!meetingDate && !errors.meetingDate) errors.meetingDate = "Give the meeting date.";
    return {
      details: {
        kind,
        meeting: {
          bodyName: bodyName ?? "",
          meetingNumber: clean(raw("meetingNumber"), 60),
          meetingDate: meetingDate ?? new Date(0),
          location: clean(raw("meetingLocation")),
          status: coerceMeetingStatus(raw("meetingStatus")),
          minutesConfirmedOn: dateOrNull(raw("minutesConfirmedOn"), errors, "minutesConfirmedOn"),
        },
      },
      errors,
    };
  }
  if (kind === "DECISION") {
    const order = raw("agendaOrder").trim();
    const agendaOrder = order ? Number.parseInt(order, 10) : null;
    if (order && (!Number.isFinite(agendaOrder) || agendaOrder! < 0 || agendaOrder! > 9999)) errors.agendaOrder = "Enter a whole number.";
    return {
      details: {
        kind,
        decision: {
          meetingRecordId: clean(raw("meetingRecordId"), 64),
          submissionRecordId: clean(raw("submissionRecordId"), 64),
          classification: coerceClassification(raw("classification")),
          agendaOrder: errors.agendaOrder ? null : agendaOrder,
        },
      },
      errors,
    };
  }
  if (kind === "REQUISITION") {
    const parsed = parseRequisitionHeader(raw);
    Object.assign(errors, parsed.errors);
    return { details: { kind: "REQUISITION", requisition: parsed.header }, errors };
  }
  return { details: null, errors };
}

// ---------------------------------------------------------------------------
// Writing details
// ---------------------------------------------------------------------------

async function assertUser(tx: Tx, organizationId: string, userId: string | null) {
  if (!userId) return;
  const user = await tx.user.findFirst({ where: { id: userId, organizationId, isActive: true }, select: { id: true } });
  if (!user) throw new RegistryError("We couldn't find the person you chose. They may have been removed — refresh the page and choose again.");
}

async function assertKindRecord(tx: Tx, viewer: RegistryViewer, id: string | null, kind: RecordKind, label: string) {
  if (!id) return;
  const row = await tx.registryRecord.findFirst({
    where: { id, organizationId: viewer.organizationId, deletedAt: null, referenceType: { recordKind: kind } },
    select: { id: true, organizationId: true, createdByUserId: true, archivedAt: true, deletedAt: true, departmentId: true, confidentiality: true },
  });
  if (!row || !canSeeRecord(viewer, row)) throw new RegistryError(`We couldn't find this ${label}. It may have been deleted — refresh the page.`);
}

/**
 * Creates or replaces a record's kind details inside the caller's
 * transaction (generate, or the record page). The record's type decides
 * which details it takes.
 */
export async function writeKindDetails(tx: Tx, viewer: RegistryViewer, recordId: string, details: KindDetails): Promise<void> {
  const organizationId = viewer.organizationId;
  if (details.kind === "CORRESPONDENCE") {
    const data = details.correspondence;
    await assertUser(tx, organizationId, data.assignedToUserId);
    await tx.registryCorrespondence.upsert({
      where: { recordId },
      create: { recordId, organizationId, ...data },
      update: data,
    });
    return;
  }
  if (details.kind === "REQUISITION") {
    await writeRequisitionHeader(tx, viewer, recordId, details.requisition);
    return;
  }
  if (details.kind === "MEETING") {
    await tx.registryMeeting.upsert({
      where: { recordId },
      create: { recordId, organizationId, ...details.meeting },
      update: details.meeting,
    });
    return;
  }
  const data = details.decision;
  if (data.meetingRecordId === recordId || data.submissionRecordId === recordId) {
    throw new RegistryError("A decision cannot point at itself.");
  }
  await assertKindRecord(tx, viewer, data.meetingRecordId, "MEETING", "meeting");
  await assertKindRecord(tx, viewer, data.submissionRecordId, "SUBMISSION", "submission");
  await tx.registryDecision.upsert({
    where: { recordId },
    create: { recordId, organizationId, ...data },
    update: data,
  });
}

async function loadEditable(tx: Tx, viewer: RegistryViewer, recordId: string) {
  const record = await tx.registryRecord.findFirst({
    where: { id: recordId, organizationId: viewer.organizationId },
    include: { referenceType: { select: { recordKind: true, name: true } } },
  });
  if (!record || !canSeeRecord(viewer, record)) throw new RegistryError("We couldn't find this reference. It may have been deleted — refresh the page.");
  if (!canEditRecord(viewer, record)) throw new RegistryError("You don't have access to change this reference. Ask a Registry manager if you need it.");
  if (record.legalHold) throw new RegistryError("This reference is on legal hold, so it can't be changed. Ask a Registry manager to lift the hold first.");
  return record;
}

async function log(tx: Tx, viewer: RegistryViewer, meta: Meta, recordId: string, kind: string, action: string, message: string, reason?: string | null) {
  await tx.registryRecordActivity.create({
    data: { organizationId: viewer.organizationId, recordId, kind, message, reason: reason ?? null, userId: viewer.userId },
  });
  await recordAuditEvent(tx, {
    ...meta,
    userId: viewer.userId,
    organizationId: viewer.organizationId,
    moduleKey: REGISTRY_MODULE_KEY,
    action,
    entityType: "RegistryRecord",
    entityId: recordId,
    description: message,
  });
}

/** Record page: save the details of a correspondence, meeting or decision. */
export async function saveRecordDetails(viewer: RegistryViewer, recordId: string, details: KindDetails, meta: Meta): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const record = await loadEditable(tx, viewer, recordId);
    if (coerceRecordKind(record.referenceType.recordKind) !== details.kind) {
      throw new RegistryError("These details do not fit this kind of reference.");
    }
    await writeKindDetails(tx, viewer, record.id, details);
    await log(tx, viewer, meta, record.id, "DETAILS_UPDATED", "UPDATE_DETAILS", `${record.referenceNumber ?? "Draft"}: ${details.kind.toLowerCase()} details updated`);
  });
}

/**
 * Records that correspondence was answered, optionally by another
 * reference (which is also linked as "responds to").
 */
export async function recordResponse(
  viewer: RegistryViewer,
  recordId: string,
  input: { responseRecordId: string | null; respondedOn: Date | null },
  meta: Meta,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const record = await loadEditable(tx, viewer, recordId);
    const row = await tx.registryCorrespondence.findUnique({ where: { recordId: record.id } });
    if (!row) throw new RegistryError("Add the correspondence details first.");
    let replyLabel = "";
    if (input.responseRecordId) {
      if (input.responseRecordId === record.id) throw new RegistryError("A letter cannot answer itself.");
      const reply = await tx.registryRecord.findFirst({
        where: { id: input.responseRecordId, organizationId: viewer.organizationId, deletedAt: null },
      });
      if (!reply || !canSeeRecord(viewer, reply)) throw new RegistryError("We couldn't find this reply. It may have been deleted — refresh the page.");
      replyLabel = ` by ${reply.referenceNumber ?? "a draft"}`;
      const existing = await tx.registryLink.findFirst({
        where: { recordId: reply.id, targetType: "REGISTRY_RECORD", targetId: record.id, removedAt: null },
        select: { id: true },
      });
      if (!existing) {
        await tx.registryLink.create({
          data: {
            organizationId: viewer.organizationId,
            recordId: reply.id,
            targetType: "REGISTRY_RECORD",
            targetId: record.id,
            relation: "RESPONDS_TO",
            createdByUserId: viewer.userId,
          },
        });
      }
    }
    await tx.registryCorrespondence.update({
      where: { recordId: record.id },
      data: { respondedAt: input.respondedOn ?? new Date(), responseRecordId: input.responseRecordId },
    });
    await log(tx, viewer, meta, record.id, "RESPONDED", "RESPOND", `${record.referenceNumber ?? "Draft"}: reply recorded${replyLabel}`);
  });
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export type ActionInput = {
  title: string;
  details: string | null;
  ownerUserId: string | null;
  ownerDepartmentId: string | null;
  dueDate: Date | null;
};

export function parseActionInput(raw: Raw): { input: ActionInput; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const title = raw("title").trim().slice(0, TITLE_MAX);
  if (title.length < 3) errors.title = "Say what needs doing.";
  const input: ActionInput = {
    title,
    details: clean(raw("details"), 4000),
    ownerUserId: clean(raw("ownerUserId"), 64),
    ownerDepartmentId: clean(raw("ownerDepartmentId"), 64),
    dueDate: dateOrNull(raw("dueDate"), errors, "dueDate"),
  };
  if (!input.ownerUserId && !input.ownerDepartmentId) errors.ownerUserId = "Choose who owns it: a person or a department.";
  return { input, errors };
}

async function assertDepartment(tx: Tx, organizationId: string, id: string | null) {
  if (!id) return;
  const row = await tx.department.findFirst({ where: { id, organizationId }, select: { id: true } });
  if (!row) throw new RegistryError("We couldn't find the department you chose. It may have been removed — refresh the page and choose again.");
}

export async function addAction(viewer: RegistryViewer, recordId: string, input: ActionInput, meta: Meta): Promise<string> {
  if (!capabilityOn(viewer.settings, "actions")) throw new RegistryError("The action tracker is switched off in Settings → Registry.");
  return prisma.$transaction(async (tx) => {
    const record = await loadEditable(tx, viewer, recordId);
    if (record.deletedAt) throw new RegistryError("This reference is in the recycle bin. Restore it first, then try again.");
    await assertUser(tx, viewer.organizationId, input.ownerUserId);
    await assertDepartment(tx, viewer.organizationId, input.ownerDepartmentId);
    const action = await tx.registryAction.create({
      data: { organizationId: viewer.organizationId, recordId: record.id, ...input, createdByUserId: viewer.userId },
      select: { id: true },
    });
    await log(tx, viewer, meta, record.id, "ACTION_ADDED", "ADD_ACTION", `${record.referenceNumber ?? "Draft"}: action "${input.title}" added`);
    return action.id;
  });
}

async function loadAction(tx: Tx, viewer: RegistryViewer, actionId: string) {
  const action = await tx.registryAction.findFirst({
    where: { id: actionId, organizationId: viewer.organizationId },
    include: { record: true },
  });
  if (!action) throw new RegistryError("We couldn't find this action. It may have been deleted — refresh the page.");
  const isOwner = action.ownerUserId === viewer.userId;
  const canEdit = canSeeRecord(viewer, action.record) && canEditRecord(viewer, action.record);
  if (!isOwner && !canEdit) throw new RegistryError("You don't have access to change this action. Ask a Registry manager if you need it.");
  return { action, canEdit };
}

export type ActionUpdate = {
  status: ActionStatus;
  progress: number;
  progressNote: string | null;
  evidenceNote: string | null;
  /** Only people who can edit the reference may move the due date or the owner. */
  dueDate?: Date | null;
  ownerUserId?: string | null;
};

/** Progress, status and evidence: the owner or anyone who can edit the reference. */
export async function updateAction(viewer: RegistryViewer, actionId: string, update: ActionUpdate, meta: Meta): Promise<string> {
  return prisma.$transaction(async (tx) => {
    const { action, canEdit } = await loadAction(tx, viewer, actionId);
    if (action.status === "CANCELLED") throw new RegistryError("This action was cancelled.");
    const status = coerceActionStatus(update.status);
    if (status === "CANCELLED") throw new RegistryError("Use Cancel action, with a reason.");
    const progress = status === "DONE" ? 100 : Math.max(0, Math.min(100, Math.round(update.progress)));
    if (status === "DONE" && !update.evidenceNote && !action.evidenceNote) {
      throw new RegistryError("Say how it was done (the evidence) before marking it done.");
    }
    const data: Prisma.RegistryActionUpdateInput = {
      status: status === "OPEN" && progress > 0 ? "IN_PROGRESS" : status,
      progress,
      progressNote: update.progressNote,
      evidenceNote: update.evidenceNote ?? action.evidenceNote,
      completedAt: status === "DONE" ? action.completedAt ?? new Date() : null,
      completedByUserId: status === "DONE" ? action.completedByUserId ?? viewer.userId : null,
    };
    if (canEdit && update.dueDate !== undefined) data.dueDate = update.dueDate;
    if (canEdit && update.ownerUserId !== undefined && update.ownerUserId) {
      await assertUser(tx, viewer.organizationId, update.ownerUserId);
      data.ownerUserId = update.ownerUserId;
    }
    await tx.registryAction.update({ where: { id: action.id }, data });
    const done = status === "DONE" && action.status !== "DONE";
    await log(
      tx,
      viewer,
      meta,
      action.recordId,
      done ? "ACTION_DONE" : "ACTION_UPDATED",
      done ? "COMPLETE_ACTION" : "UPDATE_ACTION",
      `Action "${action.title}": ${ACTION_STATUS_LABELS[status]}, ${progress}%`,
      update.progressNote,
    );
    return action.recordId;
  });
}

export async function cancelAction(viewer: RegistryViewer, actionId: string, reason: string, meta: Meta): Promise<string> {
  const why = reason.trim();
  if (why.length < 5) throw new RegistryError("Give the reason for cancelling the action.");
  return prisma.$transaction(async (tx) => {
    const { action, canEdit } = await loadAction(tx, viewer, actionId);
    if (!canEdit) throw new RegistryError("Only someone who can edit the reference can cancel its actions.");
    if (action.status === "DONE" || action.status === "CANCELLED") throw new RegistryError("This action is already closed.");
    await tx.registryAction.update({ where: { id: action.id }, data: { status: "CANCELLED", cancelReason: why.slice(0, 1000) } });
    await log(tx, viewer, meta, action.recordId, "ACTION_CANCELLED", "CANCEL_ACTION", `Action "${action.title}" cancelled`, why);
    return action.recordId;
  });
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** Today on the business clock, as a date-only value (midnight UTC), to compare with due dates. */
export function todayUtc(now: Date = new Date()): Date {
  const day = localDateIn(now, APP_TIME_ZONE);
  return new Date(Date.UTC(day.year, day.month - 1, day.day));
}

const ACTION_INCLUDE = {
  record: {
    select: {
      id: true,
      organizationId: true,
      referenceNumber: true,
      subject: true,
      createdByUserId: true,
      archivedAt: true,
      deletedAt: true,
      departmentId: true,
      confidentiality: true,
      legalHold: true,
    },
  },
} as const;

export type ActionRow = {
  id: string;
  title: string;
  details: string | null;
  status: ActionStatus;
  progress: number;
  progressNote: string | null;
  evidenceNote: string | null;
  ownerUserId: string | null;
  ownerDepartmentId: string | null;
  dueDate: Date | null;
  overdue: boolean;
  completedAt: Date | null;
  cancelReason: string | null;
  /** Null when the viewer may not see the reference (e.g. an owner outside its department). */
  record: { id: string; reference: string; subject: string } | null;
  canUpdate: boolean;
  canManage: boolean;
};

function toActionRow(viewer: RegistryViewer, row: Prisma.RegistryActionGetPayload<{ include: typeof ACTION_INCLUDE }>, today: Date): ActionRow {
  const visible = canSeeRecord(viewer, row.record);
  const canManage = visible && canEditRecord(viewer, row.record) && !row.record.legalHold;
  const status = coerceActionStatus(row.status);
  const live = LIVE_ACTION_STATUSES.includes(status);
  return {
    id: row.id,
    title: row.title,
    details: row.details,
    status,
    progress: row.progress,
    progressNote: row.progressNote,
    evidenceNote: row.evidenceNote,
    ownerUserId: row.ownerUserId,
    ownerDepartmentId: row.ownerDepartmentId,
    dueDate: row.dueDate,
    overdue: live && Boolean(row.dueDate && row.dueDate < today),
    completedAt: row.completedAt,
    cancelReason: row.cancelReason,
    record: visible ? { id: row.record.id, reference: row.record.referenceNumber ?? "Draft", subject: row.record.subject } : null,
    canUpdate: live && (canManage || row.ownerUserId === viewer.userId),
    canManage: live && canManage,
  };
}

export async function listRecordActions(viewer: RegistryViewer, recordId: string, now: Date = new Date()): Promise<ActionRow[]> {
  const rows = await prisma.registryAction.findMany({
    where: { organizationId: viewer.organizationId, recordId },
    include: ACTION_INCLUDE,
    orderBy: [{ status: "asc" }, { dueDate: "asc" }, { createdAt: "asc" }],
  });
  const today = todayUtc(now);
  return rows.map((row) => toActionRow(viewer, row, today));
}

export type ActionView = "mine" | "overdue" | "open" | "done";

/**
 * The action tracker. "mine" lists the viewer's own actions even on
 * references they cannot open (without the reference). Other views list
 * actions on references the viewer may see.
 */
export async function listActions(viewer: RegistryViewer, view: ActionView, now: Date = new Date()): Promise<ActionRow[]> {
  const today = todayUtc(now);
  const live = { status: { in: [...LIVE_ACTION_STATUSES] } };
  const where: Prisma.RegistryActionWhereInput =
    view === "mine"
      ? { organizationId: viewer.organizationId, ownerUserId: viewer.userId, ...live }
      : {
          organizationId: viewer.organizationId,
          record: recordVisibilityWhere(viewer),
          ...(view === "done"
            ? { status: { in: ["DONE", "CANCELLED"] } }
            : view === "overdue"
              ? { ...live, dueDate: { lt: today } }
              : live),
        };
  const rows = await prisma.registryAction.findMany({
    where,
    include: ACTION_INCLUDE,
    orderBy: view === "done" ? [{ updatedAt: "desc" }] : [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take: 300,
  });
  return rows.map((row) => toActionRow(viewer, row, today));
}

export type CorrespondenceView = "all" | "incoming" | "outgoing" | "internal" | "awaiting" | "overdue";

export type CorrespondenceRow = {
  recordId: string;
  reference: string;
  subject: string;
  direction: CorrespondenceDirection;
  directionLabel: string;
  party: string | null;
  theirReference: string | null;
  transmittedOn: Date | null;
  responseRequired: boolean;
  responseDueDate: Date | null;
  respondedAt: Date | null;
  overdue: boolean;
  assignedToUserId: string | null;
};

/** The correspondence register (records the viewer may see). */
export async function listCorrespondence(
  viewer: RegistryViewer,
  view: CorrespondenceView,
  query: string,
  now: Date = new Date(),
): Promise<CorrespondenceRow[]> {
  const today = todayUtc(now);
  const q = query.trim().slice(0, 80);
  const contains = { contains: q, mode: "insensitive" as const };
  const filter: Prisma.RegistryCorrespondenceWhereInput =
    view === "incoming" || view === "outgoing" || view === "internal"
      ? { direction: view.toUpperCase() }
      : view === "awaiting"
        ? { responseRequired: true, respondedAt: null }
        : view === "overdue"
          ? { responseRequired: true, respondedAt: null, responseDueDate: { lt: today } }
          : {};
  const rows = await prisma.registryCorrespondence.findMany({
    where: {
      organizationId: viewer.organizationId,
      record: recordVisibilityWhere(viewer),
      ...filter,
      ...(q
        ? {
            OR: [
              { counterpartName: contains },
              { counterpartOrganisation: contains },
              { theirReference: contains },
              { record: { OR: [{ subject: contains }, { referenceNumber: contains }] } },
            ],
          }
        : {}),
    },
    include: { record: { select: { id: true, referenceNumber: true, subject: true } } },
    orderBy: view === "awaiting" || view === "overdue" ? [{ responseDueDate: "asc" }] : [{ transmittedOn: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: 300,
  });
  return rows.map((row) => {
    const direction = coerceDirection(row.direction) ?? "INCOMING";
    return {
      recordId: row.record.id,
      reference: row.record.referenceNumber ?? "Draft",
      subject: row.record.subject,
      direction,
      directionLabel: CORRESPONDENCE_DIRECTION_LABELS[direction],
      party: [row.counterpartName, row.counterpartOrganisation].filter(Boolean).join(", ") || null,
      theirReference: row.theirReference,
      transmittedOn: row.transmittedOn,
      responseRequired: row.responseRequired,
      responseDueDate: row.responseDueDate,
      respondedAt: row.respondedAt,
      overdue: row.responseRequired && !row.respondedAt && Boolean(row.responseDueDate && row.responseDueDate < today),
      assignedToUserId: row.assignedToUserId,
    };
  });
}

export type MeetingRow = {
  recordId: string;
  reference: string;
  subject: string;
  bodyName: string;
  meetingNumber: string | null;
  meetingDate: Date;
  status: MeetingStatus;
  decisionCount: number;
};

export async function listMeetings(viewer: RegistryViewer, view: "upcoming" | "past", now: Date = new Date()): Promise<MeetingRow[]> {
  const today = todayUtc(now);
  const rows = await prisma.registryMeeting.findMany({
    where: {
      organizationId: viewer.organizationId,
      record: recordVisibilityWhere(viewer),
      meetingDate: view === "upcoming" ? { gte: today } : { lt: today },
    },
    include: {
      record: {
        select: {
          id: true,
          referenceNumber: true,
          subject: true,
          _count: { select: { meetingDecisions: { where: { record: { deletedAt: null } } } } },
        },
      },
    },
    orderBy: { meetingDate: view === "upcoming" ? "asc" : "desc" },
    take: 200,
  });
  return rows.map((row) => ({
    recordId: row.record.id,
    reference: row.record.referenceNumber ?? "Draft",
    subject: row.record.subject,
    bodyName: row.bodyName,
    meetingNumber: row.meetingNumber,
    meetingDate: row.meetingDate,
    status: coerceMeetingStatus(row.status),
    decisionCount: row.record._count.meetingDecisions,
  }));
}

/** Choices for the decision form: recent meetings and open submissions the viewer can see. */
export async function kindRecordOptions(viewer: RegistryViewer, kind: "MEETING" | "SUBMISSION"): Promise<{ id: string; label: string }[]> {
  const rows = await prisma.registryRecord.findMany({
    where: { AND: [recordVisibilityWhere(viewer), { referenceType: { recordKind: kind } }, { archivedAt: null }] },
    select: { id: true, referenceNumber: true, subject: true, meeting: { select: { bodyName: true, meetingDate: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.map((row) => ({
    id: row.id,
    label: row.meeting
      ? `${row.meeting.bodyName} · ${formatDisplayDate(row.meeting.meetingDate)} · ${row.referenceNumber ?? "Draft"}`
      : `${row.referenceNumber ?? "Draft"} · ${row.subject}`,
  }));
}

export type RecordGovernance = {
  kind: RecordKind;
  correspondence: Prisma.RegistryCorrespondenceGetPayload<{ include: { responseRecord: { select: { id: true; referenceNumber: true } } } }> | null;
  meeting: Prisma.RegistryMeetingGetPayload<object> | null;
  /** On a meeting: its decisions (visible ones). On a submission: decisions taken on it. */
  decisions: { recordId: string; reference: string; subject: string; classification: DecisionClassification; outcome: string | null; agendaOrder: number | null }[];
  decision: {
    classification: DecisionClassification;
    agendaOrder: number | null;
    meetingRecordId: string | null;
    submissionRecordId: string | null;
    meeting: { id: string; label: string } | null;
    submission: { id: string; label: string } | null;
  } | null;
  actions: ActionRow[];
};

export async function getRecordGovernance(viewer: RegistryViewer, recordId: string, kindValue: unknown): Promise<RecordGovernance> {
  const kind = coerceRecordKind(kindValue);
  const [correspondence, meeting, decision, decisions, actions] = await Promise.all([
    kind === "CORRESPONDENCE"
      ? prisma.registryCorrespondence.findUnique({ where: { recordId }, include: { responseRecord: { select: { id: true, referenceNumber: true } } } })
      : null,
    kind === "MEETING" ? prisma.registryMeeting.findUnique({ where: { recordId } }) : null,
    kind === "DECISION"
      ? prisma.registryDecision.findUnique({
          where: { recordId },
          include: {
            meeting: { select: { id: true, referenceNumber: true, subject: true, meeting: { select: { bodyName: true, meetingDate: true } } } },
            submission: { select: { id: true, referenceNumber: true, subject: true } },
          },
        })
      : null,
    kind === "MEETING" || kind === "SUBMISSION"
      ? prisma.registryDecision.findMany({
          where: {
            organizationId: viewer.organizationId,
            ...(kind === "MEETING" ? { meetingRecordId: recordId } : { submissionRecordId: recordId }),
            record: recordVisibilityWhere(viewer),
          },
          include: { record: { select: { id: true, referenceNumber: true, subject: true, outcome: true } } },
          orderBy: [{ agendaOrder: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
        })
      : [],
    listRecordActions(viewer, recordId),
  ]);
  const visibleRef = async (row: { id: string; referenceNumber: string | null; subject: string } | null, label: string) => {
    if (!row) return null;
    const ok = await prisma.registryRecord.findFirst({ where: { AND: [{ id: row.id }, recordVisibilityWhere(viewer)] }, select: { id: true } });
    return ok ? { id: row.id, label } : null;
  };
  return {
    kind,
    correspondence,
    meeting,
    decisions: decisions.map((row) => ({
      recordId: row.record.id,
      reference: row.record.referenceNumber ?? "Draft",
      subject: row.record.subject,
      classification: coerceClassification(row.classification),
      outcome: row.record.outcome,
      agendaOrder: row.agendaOrder,
    })),
    decision: decision
      ? {
          classification: coerceClassification(decision.classification),
          agendaOrder: decision.agendaOrder,
          meetingRecordId: decision.meetingRecordId,
          submissionRecordId: decision.submissionRecordId,
          meeting: await visibleRef(
            decision.meeting,
            decision.meeting?.meeting
              ? `${decision.meeting.meeting.bodyName}, ${formatDisplayDate(decision.meeting.meeting.meetingDate)} (${decision.meeting.referenceNumber ?? "Draft"})`
              : decision.meeting?.referenceNumber ?? "",
          ),
          submission: await visibleRef(decision.submission, `${decision.submission?.referenceNumber ?? "Draft"} · ${decision.submission?.subject ?? ""}`),
        }
      : null,
    actions,
  };
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export type RegistryReport = {
  from: Date;
  to: Date;
  issuedByType: { typeName: string; count: number }[];
  correspondence: { incoming: number; outgoing: number; internal: number; awaiting: number; overdue: number; answeredOnTime: number; answeredLate: number };
  decisionsByOutcome: { outcome: string; count: number }[];
  actions: { open: number; overdue: number; doneInPeriod: number; doneLate: number };
  overdueActionsByOwner: { ownerUserId: string | null; ownerDepartmentId: string | null; count: number }[];
};

/** Operational figures for a period (records the viewer may see). */
export async function registryReport(viewer: RegistryViewer, from: Date, to: Date, now: Date = new Date()): Promise<RegistryReport> {
  const today = todayUtc(now);
  const visible = recordVisibilityWhere(viewer);
  const inPeriod = { gte: from, lt: new Date(to.getTime() + 86_400_000) };
  const live = { status: { in: [...LIVE_ACTION_STATUSES] } };
  const [issued, types, corr, awaiting, overdue, answered, decisions, openActions, overdueActions, doneActions] = await Promise.all([
    prisma.registryRecord.groupBy({
      by: ["referenceTypeId"],
      where: { AND: [visible, { createdAt: inPeriod, referenceNumber: { not: null } }] },
      _count: { _all: true },
    }),
    prisma.registryReferenceType.findMany({ where: { organizationId: viewer.organizationId }, select: { id: true, name: true } }),
    prisma.registryCorrespondence.groupBy({
      by: ["direction"],
      where: { organizationId: viewer.organizationId, record: visible, OR: [{ transmittedOn: inPeriod }, { transmittedOn: null, createdAt: inPeriod }] },
      _count: { _all: true },
    }),
    prisma.registryCorrespondence.count({ where: { organizationId: viewer.organizationId, record: visible, responseRequired: true, respondedAt: null } }),
    prisma.registryCorrespondence.count({
      where: { organizationId: viewer.organizationId, record: visible, responseRequired: true, respondedAt: null, responseDueDate: { lt: today } },
    }),
    prisma.registryCorrespondence.findMany({
      where: { organizationId: viewer.organizationId, record: visible, responseRequired: true, respondedAt: inPeriod },
      select: { respondedAt: true, responseDueDate: true },
    }),
    prisma.registryRecord.groupBy({
      by: ["outcome"],
      where: { AND: [visible, { referenceType: { recordKind: "DECISION" } }, { OR: [{ decisionDate: inPeriod }, { decisionDate: null, createdAt: inPeriod }] }] },
      _count: { _all: true },
    }),
    prisma.registryAction.count({ where: { organizationId: viewer.organizationId, record: visible, ...live } }),
    prisma.registryAction.groupBy({
      by: ["ownerUserId", "ownerDepartmentId"],
      where: { organizationId: viewer.organizationId, record: visible, ...live, dueDate: { lt: today } },
      _count: { _all: true },
    }),
    prisma.registryAction.findMany({
      where: { organizationId: viewer.organizationId, record: visible, status: "DONE", completedAt: inPeriod },
      select: { completedAt: true, dueDate: true },
    }),
  ]);
  const typeName = new Map(types.map((type) => [type.id, type.name]));
  const byDirection = new Map(corr.map((row) => [row.direction, row._count._all]));
  const late = (done: Date | null, due: Date | null) => Boolean(done && due && todayUtc(done) > due);
  return {
    from,
    to,
    issuedByType: issued
      .map((row) => ({ typeName: typeName.get(row.referenceTypeId) ?? "Unknown type", count: row._count._all }))
      .sort((a, b) => b.count - a.count),
    correspondence: {
      incoming: byDirection.get("INCOMING") ?? 0,
      outgoing: byDirection.get("OUTGOING") ?? 0,
      internal: byDirection.get("INTERNAL") ?? 0,
      awaiting,
      overdue,
      answeredOnTime: answered.filter((row) => !late(row.respondedAt, row.responseDueDate)).length,
      answeredLate: answered.filter((row) => late(row.respondedAt, row.responseDueDate)).length,
    },
    decisionsByOutcome: decisions.map((row) => ({ outcome: row.outcome ?? "NONE", count: row._count._all })).sort((a, b) => b.count - a.count),
    actions: {
      open: openActions,
      overdue: overdueActions.reduce((sum, row) => sum + row._count._all, 0),
      doneInPeriod: doneActions.length,
      doneLate: doneActions.filter((row) => late(row.completedAt, row.dueDate)).length,
    },
    overdueActionsByOwner: overdueActions
      .map((row) => ({ ownerUserId: row.ownerUserId, ownerDepartmentId: row.ownerDepartmentId, count: row._count._all }))
      .sort((a, b) => b.count - a.count),
  };
}

/** Active people in the organisation, for owners and assignees. */
export async function registryPeopleOptions(organizationId: string): Promise<{ id: string; name: string }[]> {
  const rows = await prisma.user.findMany({
    where: { organizationId, isActive: true },
    select: { id: true, firstName: true, lastName: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: 1000,
  });
  return rows.map((row) => ({ id: row.id, name: `${row.firstName} ${row.lastName}`.trim() }));
}
