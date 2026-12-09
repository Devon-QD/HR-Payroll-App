"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getRegistryViewer, hasWorkspaceAccess, type RegistryViewer } from "@/src/modules/registry/data/registry-access";
import { coerceLinkRelation, coerceLinkTarget } from "@/src/modules/registry/lib/registry-rules";
import { addLink, removeLink, searchLinkTargets, type LinkTarget } from "@/src/modules/registry/services/registry-links";
import { RegistryError } from "@/src/modules/registry/services/registry-service";
import { prisma } from "@/lib/prisma";
import { recordVisibilityWhere } from "@/src/modules/registry/data/registry-access";

export type LinkState = { status: "idle" | "success" | "error"; message: string };

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

async function activeViewer(): Promise<RegistryViewer | null> {
  const viewer = await getRegistryViewer();
  if (!viewer || !viewer.settings.enabled || !hasWorkspaceAccess(viewer)) return null;
  return viewer;
}

/** Revalidates the reference and the page the link was made from. */
function refresh(recordId: string, returnTo: string) {
  revalidatePath(`/registry/${recordId}`);
  if (returnTo.startsWith("/") && !returnTo.startsWith("//")) revalidatePath(returnTo);
}

function failure(error: unknown, fallback: string): LinkState {
  if (error instanceof RegistryError) return { status: "error", message: error.message };
  console.error(fallback, error instanceof Error ? error.name : "unknown");
  return { status: "error", message: fallback };
}

export async function addLinkAction(_previous: LinkState, formData: FormData): Promise<LinkState> {
  const viewer = await activeViewer();
  if (!viewer) return { status: "error", message: "The Registry is not available to you." };
  const recordId = text(formData, "recordId");
  const targetType = coerceLinkTarget(text(formData, "targetType"));
  const targetId = text(formData, "targetId");
  if (!recordId || !targetType || !targetId) return { status: "error", message: "Choose what to link." };
  try {
    const { target } = await addLink(
      viewer,
      { recordId, targetType, targetId, relation: coerceLinkRelation(text(formData, "relation")), note: text(formData, "note") || null },
      await getAuditRequestMetadata(formData),
    );
    refresh(recordId, text(formData, "returnTo"));
    return { status: "success", message: `Linked to ${target.label}.` };
  } catch (error) {
    return failure(error, "The link could not be added.");
  }
}

export async function removeLinkAction(_previous: LinkState, formData: FormData): Promise<LinkState> {
  const viewer = await activeViewer();
  if (!viewer) return { status: "error", message: "The Registry is not available to you." };
  try {
    const recordId = await removeLink(viewer, text(formData, "linkId"), text(formData, "reason"), await getAuditRequestMetadata(formData));
    refresh(recordId, text(formData, "returnTo"));
    return { status: "success", message: "Link removed. It stays in the history." };
  } catch (error) {
    return failure(error, "The link could not be removed.");
  }
}

/** Picker search for linking from a reference page. */
export async function searchLinkTargetsAction(type: string, query: string): Promise<LinkTarget[]> {
  const viewer = await activeViewer();
  const targetType = coerceLinkTarget(type);
  if (!viewer || !targetType) return [];
  return searchLinkTargets(viewer, targetType, query);
}

/**
 * Picker search for linking from a module page: references the viewer can
 * see and edit (live ones only).
 */
export async function searchLinkableReferencesAction(query: string): Promise<{ id: string; reference: string; subject: string }[]> {
  const viewer = await activeViewer();
  const q = query.trim().slice(0, 80);
  if (!viewer || q.length < 2) return [];
  const contains = { contains: q, mode: "insensitive" as const };
  const rows = await prisma.registryRecord.findMany({
    where: {
      AND: [
        recordVisibilityWhere(viewer),
        { archivedAt: null },
        { OR: [{ referenceNumber: contains }, { normalizedReference: contains }, { subject: contains }] },
        viewer.canEdit ? {} : { createdByUserId: viewer.userId },
      ],
    },
    select: { id: true, referenceNumber: true, subject: true },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  return rows.map((row) => ({ id: row.id, reference: row.referenceNumber ?? "Draft", subject: row.subject }));
}
