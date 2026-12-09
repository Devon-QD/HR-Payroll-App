"use server";

import { prisma } from "@/lib/prisma";
import { ceilingBreaches } from "@/src/modules/registry/services/registry-finance";
import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getRegistryViewer } from "@/src/modules/registry/data/registry-access";
import {
  cancelRequisition,
  decideRequisition,
  parseLines,
  saveRequisitionLines,
  submitRequisition,
  type ApprovalDecision,
} from "@/src/modules/registry/services/registry-requisitions";
import { RegistryError } from "@/src/modules/registry/services/registry-service";

export type RequisitionState = {
  status: "idle" | "success" | "error" | "invalid";
  message: string;
  fieldErrors?: Record<string, string>;
};

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

/** Signed-in person with the Registry switched on (approvers need no Registry role). */
async function signedIn() {
  const viewer = await getRegistryViewer();
  if (!viewer || !viewer.settings.enabled) return null;
  return viewer;
}

function refresh(recordId: string) {
  revalidatePath(`/registry/${recordId}`);
  revalidatePath(`/registry/approvals/${recordId}`);
  revalidatePath("/registry/approvals");
  revalidatePath("/notifications");
}

function failure(error: unknown, fallback: string): RequisitionState {
  if (error instanceof RegistryError) return { status: "error", message: error.message };
  console.error(fallback, error instanceof Error ? error.name : "unknown");
  return { status: "error", message: fallback };
}

const UNAVAILABLE: RequisitionState = { status: "error", message: "The Registry is not available to you." };

export async function saveLinesAction(_previous: RequisitionState, formData: FormData): Promise<RequisitionState> {
  const viewer = await signedIn();
  if (!viewer) return UNAVAILABLE;
  const recordId = text(formData, "recordId");
  const parsed = parseLines(text(formData, "lines"));
  if (Object.keys(parsed.errors).length > 0) {
    return { status: "invalid", message: Object.values(parsed.errors)[0]!, fieldErrors: parsed.errors };
  }
  try {
    const total = await saveRequisitionLines(viewer, recordId, parsed.lines, await getAuditRequestMetadata(formData));
    refresh(recordId);
    return { status: "success", message: `Lines saved. Total ${total.toFixed(2)}.` };
  } catch (error) {
    return failure(error, "The lines could not be saved.");
  }
}

export async function submitRequisitionAction(_previous: RequisitionState, formData: FormData): Promise<RequisitionState> {
  const viewer = await signedIn();
  if (!viewer) return UNAVAILABLE;
  const recordId = text(formData, "recordId");
  try {
    await submitRequisition(viewer, recordId, await getAuditRequestMetadata(formData));
    refresh(recordId);
    const over = await ceilingBreaches(prisma, viewer.organizationId, recordId);
    return { status: "success", message: `Submitted for approval.${over.length ? ` Note: ${over.join(" ")}` : ""}` };
  } catch (error) {
    return failure(error, "The requisition could not be submitted.");
  }
}

const DECISIONS: readonly ApprovalDecision[] = ["APPROVE", "REJECT", "RETURN"];
const DONE_MESSAGE: Record<ApprovalDecision, string> = {
  APPROVE: "Approved.",
  REJECT: "Rejected. The requester has been told.",
  RETURN: "Returned for changes. The requester has been told.",
};

export async function decideRequisitionAction(_previous: RequisitionState, formData: FormData): Promise<RequisitionState> {
  const viewer = await signedIn();
  if (!viewer) return UNAVAILABLE;
  const recordId = text(formData, "recordId");
  const decision = text(formData, "decision") as ApprovalDecision;
  if (!DECISIONS.includes(decision)) return { status: "error", message: "Choose approve, return or reject." };
  try {
    const status = await decideRequisition(viewer, recordId, decision, text(formData, "comment"), await getAuditRequestMetadata(formData));
    refresh(recordId);
    if (decision === "APPROVE" && status === "APPROVED") {
      const over = await ceilingBreaches(prisma, viewer.organizationId, recordId);
      return { status: "success", message: `Approved. The requisition is now fully approved.${over.length ? ` Note: ${over.join(" ")}` : ""}` };
    }
    return { status: "success", message: DONE_MESSAGE[decision] };
  } catch (error) {
    return failure(error, "The decision could not be saved.");
  }
}

export async function cancelRequisitionAction(_previous: RequisitionState, formData: FormData): Promise<RequisitionState> {
  const viewer = await signedIn();
  if (!viewer) return UNAVAILABLE;
  const recordId = text(formData, "recordId");
  try {
    await cancelRequisition(viewer, recordId, text(formData, "reason"), await getAuditRequestMetadata(formData));
    refresh(recordId);
    return { status: "success", message: "Requisition cancelled." };
  } catch (error) {
    return failure(error, "The requisition could not be cancelled.");
  }
}
