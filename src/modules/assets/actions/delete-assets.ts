"use server";

import { assertRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { canDeleteAssets, DELETE_CONFIRMATION_WORD } from "@/src/modules/assets/authz/can-delete-assets";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { getDefaultOrganizationId } from "@/src/modules/assets/data/get-assets";
import { deleteAssetDocumentFile } from "@/src/modules/assets/lib/store-asset-document";

export type DeleteAssetsState = {
  status: "idle" | "success" | "error";
  message?: string;
  deletedCount?: number;
};

const MAX_DELETE = 200;
const ID_PATTERN = /^[a-z0-9]{10,40}$/;

/**
 * Permanently deletes assets (asset administrators only: `assets.manage`).
 * Custody history, self-service reports, verification lines and documents
 * go with them (database cascades); document files are
 * removed from storage afterwards. Paired items under a deleted asset are
 * unpaired, not deleted. Each deletion writes an ASSET_DELETED audit event
 * holding what the asset was, so the audit trail outlives the row.
 */
export async function deleteAssets(
  _previousState: DeleteAssetsState,
  formData: FormData,
): Promise<DeleteAssetsState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireAssetActor("approve_disposal");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }
  if (!canDeleteAssets(actor.actor)) {
    return { status: "error", message: "Only asset administrators can delete assets." };
  }

  if (String(formData.get("confirmDelete") ?? "").trim().toUpperCase() !== DELETE_CONFIRMATION_WORD) {
    return { status: "error", message: `Type ${DELETE_CONFIRMATION_WORD} to confirm.` };
  }

  const ids = [...new Set(formData.getAll("id").map(String).filter((id) => ID_PATTERN.test(id)))];
  if (ids.length === 0) {
    return { status: "error", message: "Choose at least one asset to delete." };
  }
  if (ids.length > MAX_DELETE) {
    return { status: "error", message: `Delete at most ${MAX_DELETE} assets at a time.` };
  }

  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const deletion = await assertRecordDeletionAllowed(organizationId);
  if (!deletion.ok) return { status: "error", message: deletion.message };

  const assets = await prisma.asset.findMany({
    where: { AND: [{ id: { in: ids }, organizationId }, actor.access.where("approve_disposal")] },
    select: {
      id: true,
      assetNumber: true,
      assetTag: true,
      manufacturer: true,
      modelName: true,
      serialNumber: true,
      assetType: true,
      status: true,
      assignedEmployeeId: true,
      parentAssetId: true,
      _count: { select: { assignments: true, childAssets: true, inventoryIssuedTo: true } },
      documents: {
        select: {
          id: true,
          storedFileId: true,
          storedFile: { select: { storageKey: true, legalHold: true } },
        },
      },
    },
  });

  if (assets.length !== ids.length) {
    return { status: "error", message: "Some of these assets were not found. Refresh and try again." };
  }

  const held = assets.find((asset) => asset.documents.some((document) => document.storedFile.legalHold));
  if (held) {
    return {
      status: "error",
      message: `${held.assetNumber} has a document on legal hold, so it cannot be deleted.`,
    };
  }

  // Stock issued to a machine is part of the stock records (what it used, its
  // cost of ownership): those are never removed, so the machine stays.
  const issuedTo = assets.find((asset) => asset._count.inventoryIssuedTo > 0);
  if (issuedTo) {
    const n = issuedTo._count.inventoryIssuedTo;
    return {
      status: "error",
      message: `${issuedTo.assetNumber} has ${n} stock issue${n === 1 ? "" : "s"} recorded against it, so it cannot be deleted. Dispose of it instead; its stock history stays.`,
    };
  }

  const audit = await getAuditRequestMetadata(formData);
  const storageKeys = assets.flatMap((asset) => asset.documents.map((document) => document.storedFile.storageKey));

  await prisma.$transaction(async (tx) => {
    for (const asset of assets) {
      const product = [asset.manufacturer, asset.modelName].filter(Boolean).join(" ") || null;
      await tx.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          organizationId,
          moduleKey: "assets",
          action: "ASSET_DELETED",
          entityType: "Asset",
          entityId: asset.id,
          description: `Permanently deleted ${asset.assetNumber}${product ? ` (${product})` : ""}.`,
          oldValues: {
            assetNumber: asset.assetNumber,
            assetTag: asset.assetTag,
            manufacturer: asset.manufacturer,
            modelName: asset.modelName,
            serialNumber: asset.serialNumber,
            assetType: asset.assetType,
            status: asset.status,
            assignedEmployeeId: asset.assignedEmployeeId,
            parentAssetId: asset.parentAssetId,
            assignmentCount: asset._count.assignments,
            pairedItemCount: asset._count.childAssets,
            documentCount: asset.documents.length,
          },
          ...audit,
        },
      });
    }
    const assetIds = assets.map((asset) => asset.id);
    const storedFileIds = assets.flatMap((asset) => asset.documents.map((document) => document.storedFileId));
    // Documents point at their stored files with Restrict, so documents go first.
    await tx.assetDocument.deleteMany({ where: { assetId: { in: assetIds }, organizationId } });
    if (storedFileIds.length > 0) {
      await tx.storedFile.deleteMany({ where: { id: { in: storedFileIds } } });
    }
    await tx.asset.deleteMany({ where: { id: { in: assetIds }, organizationId } });
  });

  for (const key of storageKeys) {
    try {
      await deleteAssetDocumentFile(key);
    } catch (error) {
      console.error("Failed to delete asset document binary:", error);
    }
  }

  revalidatePath("/assets");
  for (const asset of assets) {
    revalidatePath(`/assets/${asset.id}`);
    if (asset.assignedEmployeeId) {
      revalidatePath(`/people/employees/${asset.assignedEmployeeId}/assets`);
    }
  }

  const count = assets.length;
  return {
    status: "success",
    deletedCount: count,
    message: count === 1 ? `Deleted ${assets[0]!.assetNumber}.` : `Deleted ${count} assets.`,
  };
}
