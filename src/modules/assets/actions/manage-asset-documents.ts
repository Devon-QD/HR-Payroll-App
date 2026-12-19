"use server";

import { assertRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { getDefaultOrganizationId } from "@/src/modules/assets/data/get-assets";
import { parseAssetDocumentKind } from "@/src/modules/assets/lib/asset-enums";
import {
  deleteAssetDocumentFile,
  storeAssetDocumentFile,
} from "@/src/modules/assets/lib/store-asset-document";
import { createStoredFileRecord } from "@/src/modules/hr/lib/create-stored-file-record";

export type AssetDocumentFormState = {
  status: "idle" | "error" | "success";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function revalidateAssetDocumentPaths(assetId: string) {
  revalidatePath("/assets");
  revalidatePath(`/assets/${assetId}`);
}

export async function uploadAssetDocument(
  _previousState: AssetDocumentFormState,
  formData: FormData,
): Promise<AssetDocumentFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireAssetActor("manage_documents");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const assetId = textValue(formData, "assetId");
  const kind = parseAssetDocumentKind(textValue(formData, "kind")) ?? "OTHER";
  const notes = nullableText(formData, "notes");
  const file = formData.get("document");

  if (!assetId) {
    return { status: "error", message: "Something went wrong opening this asset. Refresh the page and try again." };
  }

  if (!(file instanceof File) || file.size <= 0) {
    return { status: "error", message: "Choose a file to upload." };
  }

  const asset = await prisma.asset.findFirst({
    where: {
      AND: [{ id: assetId, organizationId, archivedAt: null }, actor.access.where("manage_documents")],
    },
    select: { id: true, assetNumber: true },
  });

  if (!asset) {
    return { status: "error", message: "We couldn't find this asset. It may have been deleted — refresh the page." };
  }

  const audit = await getAuditRequestMetadata(formData);

  try {
    const stored = await storeAssetDocumentFile({
      organizationId,
      assetId,
      file,
    });

    const storedFileId = await createStoredFileRecord({
      organizationId,
      meta: stored,
      uploadedByUserId: actor.actor.userId,
    });

    const document = await prisma.assetDocument.create({
      data: {
        organizationId,
        assetId,
        storedFileId,
        kind,
        notes,
        uploadedByUserId: actor.actor.userId,
      },
      select: { id: true },
    });

    await prisma.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "assets",
        action: "ASSET_DOCUMENT_UPLOADED",
        entityType: "AssetDocument",
        entityId: document.id,
        description: `Uploaded ${kind.toLowerCase()} document for ${asset.assetNumber}.`,
        newValues: {
          assetId,
          kind,
          fileName: stored.fileName,
          storedFileId,
        },
        ipAddress: audit.ipAddress,
        userAgent: audit.userAgent,
        clientHostName: audit.clientHostName,
      },
    });

    revalidateAssetDocumentPaths(assetId);
    return { status: "success", message: "Document uploaded." };
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Could not upload the document.",
    };
  }
}

export async function deleteAssetDocument(
  _previousState: AssetDocumentFormState,
  formData: FormData,
): Promise<AssetDocumentFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireAssetActor("manage_documents");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const deletion = await assertRecordDeletionAllowed(organizationId);
  if (!deletion.ok) return { status: "error", message: deletion.message };

  const documentId = textValue(formData, "documentId");
  if (!documentId) {
    return { status: "error", message: "Something went wrong opening this document. Refresh the page and try again." };
  }

  const document = await prisma.assetDocument.findFirst({
    where: { id: documentId, organizationId, asset: actor.access.where("manage_documents") },
    select: {
      id: true,
      assetId: true,
      kind: true,
      storedFileId: true,
      asset: { select: { assetNumber: true } },
      storedFile: {
        select: {
          id: true,
          storageKey: true,
          legalHold: true,
          archivedAt: true,
        },
      },
    },
  });

  if (!document) {
    return { status: "error", message: "We couldn't find this document. It may have been deleted — refresh the page." };
  }

  if (document.storedFile.legalHold) {
    return {
      status: "error",
      message: "This file is on legal hold and cannot be deleted.",
    };
  }

  const audit = await getAuditRequestMetadata(formData);
  const storageKey = document.storedFile.storageKey;

  try {
    await prisma.$transaction(async (tx) => {
      await tx.assetDocument.delete({ where: { id: document.id } });
      await tx.storedFile.delete({ where: { id: document.storedFileId } });
      await tx.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          organizationId,
          moduleKey: "assets",
          action: "ASSET_DOCUMENT_DELETED",
          entityType: "AssetDocument",
          entityId: document.id,
          description: `Deleted ${document.kind.toLowerCase()} document for ${document.asset.assetNumber}.`,
          oldValues: {
            assetId: document.assetId,
            kind: document.kind,
            storedFileId: document.storedFileId,
          },
          ipAddress: audit.ipAddress,
          userAgent: audit.userAgent,
          clientHostName: audit.clientHostName,
        },
      });
    });

    try {
      await deleteAssetDocumentFile(storageKey);
    } catch (cleanupError) {
      console.error("Failed to delete asset document binary:", cleanupError);
    }

    revalidateAssetDocumentPaths(document.assetId);
    return { status: "success", message: "Document deleted." };
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Could not delete the document.",
    };
  }
}
