"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getRegistryViewer, hasWorkspaceAccess, type RegistryViewer } from "@/src/modules/registry/data/registry-access";
import { coerceActionStatus } from "@/src/modules/registry/lib/registry-rules";
import {
  addAction,
  cancelAction,
  parseActionInput,
  parseKindDetails,
  recordResponse,
  saveRecordDetails,
  updateAction,
} from "@/src/modules/registry/services/registry-governance";
import { RegistryError } from "@/src/modules/registry/services/registry-service";

export type GovernanceState = {
  status: "idle" | "success" | "error" | "invalid";
  message: string;
  fieldErrors?: Record<string, string>;
};

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

async function activeViewer(): Promise<RegistryViewer | null> {
  const viewer = await getRegistryViewer();
  if (!viewer || !viewer.settings.enabled || !hasWorkspaceAccess(viewer)) return null;
  return viewer;
}

function refresh(recordId?: string) {
  revalidatePath("/registry");
  revalidatePath("/registry/actions");
  revalidatePath("/registry/correspondence");
  revalidatePath("/registry/meetings");
  if (recordId) revalidatePath(`/registry/${recordId}`);
}

function failure(error: unknown, fallback: string): GovernanceState {
  if (error instanceof RegistryError) return { status: "error", message: error.message };
  console.error(fallback, error instanceof Error ? error.name : "unknown");
  return { status: "error", message: fallback };
}

const UNAVAILABLE: GovernanceState = { status: "error", message: "The Registry is not available to you." };

export async function saveDetailsAction(_previous: GovernanceState, formData: FormData): Promise<GovernanceState> {
  const viewer = await activeViewer();
  if (!viewer) return UNAVAILABLE;
  const recordId = text(formData, "recordId");
  const parsed = parseKindDetails(text(formData, "recordKind"), (key) => text(formData, key));
  if (Object.keys(parsed.errors).length > 0) return { status: "invalid", message: "Check the highlighted fields.", fieldErrors: parsed.errors };
  if (!parsed.details) return { status: "error", message: "This kind of reference has no extra details." };
  try {
    await saveRecordDetails(viewer, recordId, parsed.details, await getAuditRequestMetadata(formData));
    refresh(recordId);
    return { status: "success", message: "Details saved." };
  } catch (error) {
    return failure(error, "The details could not be saved.");
  }
}

export async function recordResponseAction(_previous: GovernanceState, formData: FormData): Promise<GovernanceState> {
  const viewer = await activeViewer();
  if (!viewer) return UNAVAILABLE;
  const recordId = text(formData, "recordId");
  const day = text(formData, "respondedOn").trim();
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { status: "invalid", message: "Enter a valid date.", fieldErrors: { respondedOn: "Enter a valid date." } };
  try {
    await recordResponse(
      viewer,
      recordId,
      { responseRecordId: text(formData, "responseRecordId").trim() || null, respondedOn: day ? new Date(`${day}T12:00:00Z`) : null },
      await getAuditRequestMetadata(formData),
    );
    refresh(recordId);
    return { status: "success", message: "Reply recorded." };
  } catch (error) {
    return failure(error, "The reply could not be recorded.");
  }
}

export async function addActionAction(_previous: GovernanceState, formData: FormData): Promise<GovernanceState> {
  const viewer = await activeViewer();
  if (!viewer) return UNAVAILABLE;
  const recordId = text(formData, "recordId");
  const parsed = parseActionInput((key) => text(formData, key));
  if (Object.keys(parsed.errors).length > 0) return { status: "invalid", message: "Check the highlighted fields.", fieldErrors: parsed.errors };
  try {
    await addAction(viewer, recordId, parsed.input, await getAuditRequestMetadata(formData));
    refresh(recordId);
    return { status: "success", message: `Action added: ${parsed.input.title}` };
  } catch (error) {
    return failure(error, "The action could not be added.");
  }
}

export async function updateActionAction(_previous: GovernanceState, formData: FormData): Promise<GovernanceState> {
  const viewer = await activeViewer();
  if (!viewer) return UNAVAILABLE;
  const progress = Number.parseInt(text(formData, "progress") || "0", 10);
  const due = text(formData, "dueDate").trim();
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { status: "invalid", message: "Enter a valid date.", fieldErrors: { dueDate: "Enter a valid date." } };
  try {
    const recordId = await updateAction(
      viewer,
      text(formData, "actionId"),
      {
        status: coerceActionStatus(text(formData, "status")),
        progress: Number.isFinite(progress) ? progress : 0,
        progressNote: text(formData, "progressNote").trim().slice(0, 2000) || null,
        evidenceNote: text(formData, "evidenceNote").trim().slice(0, 2000) || null,
        ...(formData.has("dueDate") ? { dueDate: due ? new Date(`${due}T00:00:00Z`) : null } : {}),
        ...(formData.has("ownerUserId") ? { ownerUserId: text(formData, "ownerUserId").trim() || null } : {}),
      },
      await getAuditRequestMetadata(formData),
    );
    refresh(recordId);
    return { status: "success", message: "Action updated." };
  } catch (error) {
    return failure(error, "The action could not be updated.");
  }
}

export async function cancelActionAction(_previous: GovernanceState, formData: FormData): Promise<GovernanceState> {
  const viewer = await activeViewer();
  if (!viewer) return UNAVAILABLE;
  try {
    const recordId = await cancelAction(viewer, text(formData, "actionId"), text(formData, "reason"), await getAuditRequestMetadata(formData));
    refresh(recordId);
    return { status: "success", message: "Action cancelled." };
  } catch (error) {
    return failure(error, "The action could not be cancelled.");
  }
}
