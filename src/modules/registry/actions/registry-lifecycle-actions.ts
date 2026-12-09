"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getRegistryViewer, hasWorkspaceAccess, type RegistryViewer } from "@/src/modules/registry/data/registry-access";
import {
  coerceConfidentiality,
  coerceSource,
  parseTags,
  type FieldErrors,
  type GenerateInput,
} from "@/src/modules/registry/lib/registry-rules";
import { normaliseProjectCode } from "@/src/modules/numbering/lib/numbering-format";
import { addAttachment, removeAttachment } from "@/src/modules/registry/services/registry-attachments";
import {
  bulkUpdate,
  checkDuplicate,
  correctReferenceNumber,
  issueBatch,
  moveToRecycleBin,
  registerReference,
  releaseReservation,
  restoreFromRecycleBin,
  setLegalHold,
  supersedeReference,
  issueFromReservation,
  type BulkAction,
} from "@/src/modules/registry/services/registry-lifecycle-service";
import { RegistryError } from "@/src/modules/registry/services/registry-service";
import { prisma } from "@/lib/prisma";

export type LifecycleState = {
  status: "idle" | "success" | "error" | "invalid" | "duplicate";
  message: string;
  recordId?: string;
  reference?: string;
  references?: { id: string; reference: string }[];
  fieldErrors?: FieldErrors;
  existingId?: string | null;
  skipped?: { reference: string; reason: string }[];
};

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function optional(formData: FormData, key: string): string | null {
  const value = text(formData, key).trim();
  return value ? value : null;
}

async function activeViewer(): Promise<RegistryViewer | { error: string }> {
  const viewer = await getRegistryViewer();
  if (!viewer) return { error: "Sign in again to continue." };
  if (!viewer.settings.enabled || !hasWorkspaceAccess(viewer)) return { error: "The Registry is not available to you." };
  return viewer;
}

function failure(error: unknown, fallback: string): LifecycleState {
  if (error instanceof RegistryError) return { status: "error", message: error.message };
  console.error(fallback, error instanceof Error ? error.name : "unknown");
  return { status: "error", message: fallback };
}

function refresh(recordId?: string) {
  revalidatePath("/registry");
  if (recordId) revalidatePath(`/registry/${recordId}`);
}

function particulars(formData: FormData): GenerateInput {
  return {
    referenceTypeId: text(formData, "referenceTypeId"),
    subject: text(formData, "subject"),
    description: text(formData, "description"),
    departmentId: optional(formData, "departmentId"),
    destinationId: optional(formData, "destinationId"),
    categoryId: optional(formData, "categoryId"),
    locationId: optional(formData, "locationId"),
    businessUnitId: optional(formData, "businessUnitId"),
    projectCode: normaliseProjectCode(text(formData, "projectCode")) ?? null,
    responsibleOfficer: optional(formData, "responsibleOfficer"),
    recordDate: optional(formData, "recordDate"),
    confidentiality: coerceConfidentiality(text(formData, "confidentiality") || "NORMAL"),
    tags: parseTags(text(formData, "tags")),
    idempotencyKey: text(formData, "idempotencyKey"),
  };
}

export async function registerReferenceAction(_previous: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  const source = coerceSource(text(formData, "source"));
  if (!source || source === "GENERATED") return { status: "invalid", message: "Choose where the number came from.", fieldErrors: { source: "Choose where the number came from." } };
  const result = await registerReference(
    viewer,
    {
      ...particulars(formData),
      source,
      referenceNumber: text(formData, "referenceNumber"),
      issuingAuthorityId: optional(formData, "issuingAuthorityId"),
    },
    await getAuditRequestMetadata(formData),
  );
  if (result.status === "registered") {
    refresh();
    return { status: "success", message: `Registered ${result.reference}.`, recordId: result.recordId, reference: result.reference };
  }
  if (result.status === "invalid") return { status: "invalid", message: result.message, fieldErrors: result.fieldErrors };
  if (result.status === "duplicate") return { status: "duplicate", message: result.message, existingId: result.existingId };
  return { status: "error", message: result.message };
}

/** Live duplicate check while typing a reference to register. */
export async function checkDuplicateAction(
  referenceNumber: string,
  issuingAuthorityId: string | null,
): Promise<{ taken: boolean; message: string | null; existingId: string | null }> {
  const viewer = await activeViewer();
  if ("error" in viewer || !(viewer.canRegister || viewer.canManage) || !referenceNumber.trim()) {
    return { taken: false, message: null, existingId: null };
  }
  try {
    const check = await checkDuplicate(prisma, viewer, referenceNumber, issuingAuthorityId || null);
    if (check.status === "free") return { taken: false, message: null, existingId: null };
    return {
      taken: true,
      existingId: check.existing?.id ?? null,
      message: check.existing ? `${check.existing.reference} is already registered: ${check.existing.subject}` : "This reference is already in the register.",
    };
  } catch {
    return { taken: false, message: null, existingId: null };
  }
}

export async function issueBatchAction(_previous: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  const reserve = text(formData, "mode") === "reserve";
  const result = await issueBatch(
    viewer,
    { ...particulars(formData), count: Number(text(formData, "count")), reserve, holdDays: Number(text(formData, "holdDays") || 14) },
    await getAuditRequestMetadata(formData),
  );
  if (result.status === "issued") {
    refresh();
    const first = result.records[0]?.reference;
    const last = result.records[result.records.length - 1]?.reference;
    const range = result.records.length > 1 ? `${first} – ${last}` : first;
    return {
      status: "success",
      message: result.repeated ? `${range} were already ${reserve ? "reserved" : "issued"} for this request.` : `${reserve ? "Reserved" : "Issued"} ${range}.`,
      references: result.records,
    };
  }
  if (result.status === "invalid") return { status: "invalid", message: result.message, fieldErrors: result.fieldErrors };
  return { status: "error", message: result.message };
}

export async function useReservationAction(_previous: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  const recordId = text(formData, "recordId");
  try {
    const reference = await issueFromReservation(
      viewer,
      recordId,
      { subject: text(formData, "subject"), description: optional(formData, "description") },
      await getAuditRequestMetadata(formData),
    );
    refresh(recordId);
    return { status: "success", message: `${reference} is now issued.`, recordId, reference };
  } catch (error) {
    return failure(error, "The reservation could not be used.");
  }
}

export async function releaseReservationAction(_previous: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  const recordId = text(formData, "recordId");
  try {
    await releaseReservation(viewer, recordId, text(formData, "reason"), await getAuditRequestMetadata(formData));
    refresh(recordId);
    return { status: "success", message: "Reservation released. The number is retired and will not be reissued." };
  } catch (error) {
    return failure(error, "The reservation could not be released.");
  }
}

export async function moveToRecycleBinAction(_previous: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  const recordId = text(formData, "recordId");
  try {
    await moveToRecycleBin(viewer, recordId, text(formData, "reason"), await getAuditRequestMetadata(formData));
    refresh(recordId);
    return { status: "success", message: "Moved to the recycle bin. Its number stays retired.", recordId };
  } catch (error) {
    return failure(error, "The record could not be deleted.");
  }
}

export async function restoreFromRecycleBinAction(_previous: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  const recordId = text(formData, "recordId");
  try {
    await restoreFromRecycleBin(viewer, recordId, await getAuditRequestMetadata(formData));
    refresh(recordId);
    return { status: "success", message: "Restored to the register.", recordId };
  } catch (error) {
    return failure(error, "The record could not be restored.");
  }
}

export async function legalHoldAction(_previous: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  const recordId = text(formData, "recordId");
  const hold = text(formData, "hold") === "true";
  try {
    await setLegalHold(viewer, recordId, hold, text(formData, "reason"), await getAuditRequestMetadata(formData));
    refresh(recordId);
    return { status: "success", message: hold ? "Legal hold placed." : "Legal hold lifted." };
  } catch (error) {
    return failure(error, "The legal hold could not be changed.");
  }
}

export async function supersedeAction(_previous: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  const recordId = text(formData, "recordId");
  try {
    const result = await supersedeReference(
      viewer,
      recordId,
      {
        reason: text(formData, "reason"),
        referenceTypeId: optional(formData, "referenceTypeId"),
        departmentId: formData.has("departmentId") ? optional(formData, "departmentId") : undefined,
        idempotencyKey: text(formData, "idempotencyKey"),
      },
      await getAuditRequestMetadata(formData),
    );
    refresh(recordId);
    return { status: "success", message: `Superseded by ${result.reference}.`, recordId: result.recordId, reference: result.reference };
  } catch (error) {
    return failure(error, "The reference could not be superseded.");
  }
}

export async function correctReferenceAction(_previous: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  const recordId = text(formData, "recordId");
  try {
    const reference = await correctReferenceNumber(
      viewer,
      recordId,
      { referenceNumber: text(formData, "referenceNumber"), reason: text(formData, "reason"), expectedVersion: Number(text(formData, "version")) },
      await getAuditRequestMetadata(formData),
    );
    refresh(recordId);
    return { status: "success", message: `Reference corrected to ${reference}.`, reference };
  } catch (error) {
    return failure(error, "The reference could not be corrected.");
  }
}

export async function addAttachmentAction(_previous: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  const recordId = text(formData, "recordId");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { status: "error", message: "Choose a file to attach." };
  try {
    await addAttachment(viewer, recordId, file, optional(formData, "label"), await getAuditRequestMetadata(formData));
    refresh(recordId);
    return { status: "success", message: "Document attached." };
  } catch (error) {
    return failure(error, "The document could not be attached.");
  }
}

export async function removeAttachmentAction(_previous: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  try {
    const recordId = await removeAttachment(viewer, text(formData, "attachmentId"), text(formData, "reason"), await getAuditRequestMetadata(formData));
    refresh(recordId);
    return { status: "success", message: "Document removed. The file is kept under retention." };
  } catch (error) {
    return failure(error, "The document could not be removed.");
  }
}

export async function bulkUpdateAction(_previous: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  const ids = formData.getAll("recordIds").filter((value): value is string => typeof value === "string");
  if (ids.length === 0) return { status: "error", message: "Select at least one reference." };
  const kind = text(formData, "action");
  let action: BulkAction;
  switch (kind) {
    case "archive":
    case "unarchive":
      action = { kind };
      break;
    case "recycle":
      action = { kind, reason: text(formData, "reason") };
      break;
    case "approval":
    case "implementation":
      action = { kind, status: text(formData, "status") };
      break;
    case "department":
      action = { kind, departmentId: optional(formData, "departmentId"), reason: text(formData, "reason") };
      break;
    default:
      return { status: "error", message: "Choose an action." };
  }
  try {
    const result = await bulkUpdate(viewer, ids, action, await getAuditRequestMetadata(formData));
    refresh();
    const skippedNote = result.skipped.length ? ` ${result.skipped.length} skipped.` : "";
    return {
      status: result.updated > 0 ? "success" : "error",
      message: `${result.updated} reference${result.updated === 1 ? "" : "s"} updated.${skippedNote}`,
      skipped: result.skipped,
    };
  } catch (error) {
    return failure(error, "The selected references could not be updated.");
  }
}
