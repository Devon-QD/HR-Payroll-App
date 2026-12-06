import { cache } from "react";

import type { AssetDocumentKind } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type AssetDocumentRow = {
  id: string;
  kind: AssetDocumentKind;
  notes: string | null;
  createdAt: string;
  storedFile: {
    id: string;
    fileName: string;
    mimeType: string | null;
    fileSize: number | null;
  };
  uploadedBy: {
    firstName: string;
    lastName: string;
  } | null;
};

export const getAssetDocuments = cache(async function getAssetDocuments(
  assetId: string,
): Promise<AssetDocumentRow[]> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return [];
  }

  const asset = await prisma.asset.findFirst({
    where: { AND: [{ id: assetId, organizationId, archivedAt: null }, await assetWhereFor("view")] },
    select: { id: true },
  });

  if (!asset) {
    return [];
  }

  const rows = await prisma.assetDocument.findMany({
    where: { assetId, organizationId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      kind: true,
      notes: true,
      createdAt: true,
      storedFile: {
        select: {
          id: true,
          fileName: true,
          mimeType: true,
          fileSize: true,
        },
      },
      uploadedBy: {
        select: { firstName: true, lastName: true },
      },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    storedFile: row.storedFile,
    uploadedBy: row.uploadedBy,
  }));
});
