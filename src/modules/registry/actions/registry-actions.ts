"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getRegistryViewer, hasWorkspaceAccess, type RegistryViewer } from "@/src/modules/registry/data/registry-access";
import { previewNextReference, type ReferencePreview } from "@/src/modules/registry/data/get-registry";
import { coerceConfidentiality, coerceLinkTarget, parseTags, type FieldErrors } from "@/src/modules/registry/lib/registry-rules";
import { getReorderLines, getReorderStart } from "@/src/modules/inventory/data/get-reorder";
import { saveRequisitionLines } from "@/src/modules/registry/services/registry-requisitions";
import { parseKindDetails } from "@/src/modules/registry/services/registry-governance";
import { normaliseProjectCode } from "@/src/modules/numbering/lib/numbering-format";
import {
  RegistryError,
  addRecordNote,
  cancelReference,
  generateReference,
  setArchived,
  updateParticulars,
  type ParticularsInput,
} from "@/src/modules/registry/services/registry-service";

export type GenerateState = {
  status: "idle" | "issued" | "invalid" | "error";
  message: string;
  reference?: string;
  recordId?: string;
  repeated?: boolean;
  fieldErrors?: FieldErrors;
};

export type RegistryActionState = { status: "idle" | "success" | "error"; message: string };

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function optional(formData: FormData, key: string): string | null {
  const value = text(formData, key).trim();
  return value ? value : null;
}

/** Only for fields present on the submitted form (absent = leave unchanged). */
function present(formData: FormData, key: string): string | undefined {
  return formData.has(key) ? text(formData, key) : undefined;
}

async function activeViewer(): Promise<RegistryViewer | { error: string }> {
  const viewer = await getRegistryViewer();
  if (!viewer) return { error: "Sign in again to continue." };
  if (!viewer.settings.enabled || !hasWorkspaceAccess(viewer)) {
    return { error: "The Registry is not available to you." };
  }
  return viewer;
}

export async function generateReferenceAction(_previous: GenerateState, formData: FormData): Promise<GenerateState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  if (!viewer.canGenerate) return { status: "error", message: "You don't have access to generate references. Ask an administrator if you need it." };

  const rawProject = text(formData, "projectCode").trim();
  const projectCode = rawProject ? normaliseProjectCode(rawProject) : null;
  if (rawProject && !projectCode) {
    return {
      status: "invalid",
      message: "Check the highlighted fields.",
      fieldErrors: { projectCode: "Enter a project code of up to 20 capital letters, digits or hyphens." },
    };
  }
  const kindDetails = parseKindDetails(text(formData, "recordKind"), (key) => text(formData, key));
  if (Object.keys(kindDetails.errors).length > 0) {
    return { status: "invalid", message: "Check the highlighted fields.", fieldErrors: kindDetails.errors as FieldErrors };
  }
  // Ordering low stock: its items become the lines, so the amounts are kept in one place.
  const details = kindDetails.details;
  const orderLines = details?.kind === "REQUISITION" && details.requisition.mode === "DIGITAL" && text(formData, "reorder") ? await getReorderLines(viewer.organizationId, text(formData, "reorder")) : [];
  const typed = text(formData, "description");
  const startedAs = orderLines.length ? (await getReorderStart(viewer.organizationId, text(formData, "reorder")))?.description : null;
  const sameText = (a: string, b: string) => a.replace(/\r\n/g, "\n").trim() === b.trim();
  const description = startedAs && sameText(typed, startedAs) ? "Stock running low. The items and amounts are in the lines." : typed;
  const linkType = coerceLinkTarget(text(formData, "linkTargetType"));
  const linkId = text(formData, "linkTargetId").trim();
  const link = linkType && linkId ? { targetType: linkType, targetId: linkId } : null;

  const result = await generateReference(
    viewer,
    {
      referenceTypeId: text(formData, "referenceTypeId"),
      subject: text(formData, "subject"),
      description,
      departmentId: optional(formData, "departmentId"),
      destinationId: optional(formData, "destinationId"),
      categoryId: optional(formData, "categoryId"),
      responsibleOfficer: optional(formData, "responsibleOfficer"),
      recordDate: optional(formData, "recordDate"),
      confidentiality: coerceConfidentiality(text(formData, "confidentiality") || "NORMAL"),
      idempotencyKey: text(formData, "idempotencyKey"),
      locationId: optional(formData, "locationId"),
      businessUnitId: optional(formData, "businessUnitId"),
      projectCode,
      tags: parseTags(text(formData, "tags")),
      link,
      details: kindDetails.details,
    },
    await getAuditRequestMetadata(formData),
  );
  if (result.status === "issued") {
    if (orderLines.length && !result.repeated) {
      // The number is issued either way; without its lines they are added by hand.
      await saveRequisitionLines(viewer, result.recordId, orderLines, await getAuditRequestMetadata(formData)).catch((error) => console.error("[registry] reorder lines failed:", error));
    }
    revalidatePath("/registry");
    const back = text(formData, "returnTo");
    if (back.startsWith("/") && !back.startsWith("//")) revalidatePath(back);
    return {
      status: "issued",
      message: result.repeated ? `${result.reference} was already issued for this request.` : `Reference issued: ${result.reference}`,
      reference: result.reference,
      recordId: result.recordId,
      repeated: result.repeated,
    };
  }
  if (result.status === "invalid") {
    return { status: "invalid", message: result.message, fieldErrors: result.fieldErrors };
  }
  return { status: "error", message: result.message };
}

/** Next expected reference (read-only; never consumes a number). */
export async function previewReferenceAction(
  typeId: string,
  departmentId: string | null,
  scope: { locationId?: string | null; businessUnitId?: string | null; projectCode?: string | null } = {},
): Promise<ReferencePreview | null> {
  const viewer = await activeViewer();
  if ("error" in viewer || !viewer.canGenerate || !typeId) return null;
  return previewNextReference(viewer, typeId, departmentId || null, {
    ...scope,
    projectCode: scope.projectCode ? normaliseProjectCode(scope.projectCode) : null,
  });
}

function failure(error: unknown, fallback: string): RegistryActionState {
  if (error instanceof RegistryError) return { status: "error", message: error.message };
  console.error(fallback, error instanceof Error ? error.name : "unknown");
  return { status: "error", message: fallback };
}

export async function updateParticularsAction(
  _previous: RegistryActionState,
  formData: FormData,
): Promise<RegistryActionState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  const recordId = text(formData, "recordId");
  const input: ParticularsInput = {
    expectedVersion: Number(text(formData, "version")),
    reason: optional(formData, "reason"),
  };
  const keys: (keyof ParticularsInput)[] = [
    "subject",
    "description",
    "departmentId",
    "destinationId",
    "categoryId",
    "responsibleOfficer",
    "recordDate",
    "confidentiality",
    "adminStatus",
    "submittedAt",
    "meetingDate",
    "agendaItem",
    "decisionDate",
    "decisionReference",
    "minuteNumber",
    "outcome",
    "conditions",
    "followUpDate",
    "estimatedAmount",
    "approvedAmount",
    "fundingSource",
    "budgetReference",
    "notes",
    "approvalStatus",
    "implementationStatus",
    "locationId",
    "businessUnitId",
    "responsibleDepartmentId",
    "retentionClass",
  ];
  for (const key of keys) {
    const value = present(formData, key);
    if (value === undefined) continue;
    if (["departmentId", "destinationId", "categoryId", "locationId", "businessUnitId", "responsibleDepartmentId"].includes(key)) {
      (input as Record<string, unknown>)[key] = value.trim() || null;
    } else {
      (input as Record<string, unknown>)[key] = value;
    }
  }
  if (formData.has("tags")) input.tags = parseTags(text(formData, "tags"));
  try {
    const { changed } = await updateParticulars(viewer, recordId, input, await getAuditRequestMetadata(formData));
    revalidatePath(`/registry/${recordId}`);
    revalidatePath("/registry");
    return { status: "success", message: changed.length === 0 ? "Nothing changed." : "Record updated." };
  } catch (error) {
    return failure(error, "The record could not be updated.");
  }
}

export async function addNoteAction(_previous: RegistryActionState, formData: FormData): Promise<RegistryActionState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  const recordId = text(formData, "recordId");
  try {
    await addRecordNote(viewer, recordId, text(formData, "message"), await getAuditRequestMetadata(formData));
    revalidatePath(`/registry/${recordId}`);
    return { status: "success", message: "Update added." };
  } catch (error) {
    return failure(error, "The update could not be added.");
  }
}

export async function cancelReferenceAction(
  _previous: RegistryActionState,
  formData: FormData,
): Promise<RegistryActionState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  const recordId = text(formData, "recordId");
  const kind = text(formData, "kind") === "VOIDED" ? "VOIDED" : "CANCELLED";
  try {
    const reference = await cancelReference(viewer, recordId, kind, text(formData, "reason"), await getAuditRequestMetadata(formData));
    revalidatePath(`/registry/${recordId}`);
    revalidatePath("/registry");
    return { status: "success", message: `${reference} ${kind === "VOIDED" ? "voided" : "cancelled"}. The number will not be reissued.` };
  } catch (error) {
    return failure(error, "The reference could not be cancelled.");
  }
}

export async function archiveRecordAction(
  _previous: RegistryActionState,
  formData: FormData,
): Promise<RegistryActionState> {
  const viewer = await activeViewer();
  if ("error" in viewer) return { status: "error", message: viewer.error };
  const recordId = text(formData, "recordId");
  const archived = text(formData, "archived") === "true";
  try {
    await setArchived(viewer, recordId, archived, await getAuditRequestMetadata(formData));
    revalidatePath(`/registry/${recordId}`);
    revalidatePath("/registry");
    return { status: "success", message: archived ? "Record archived." : "Record restored." };
  } catch (error) {
    return failure(error, "The record could not be archived.");
  }
}
