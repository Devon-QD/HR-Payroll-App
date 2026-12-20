"use server";

import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { requireCapability } from "@/src/modules/auth/data/get-user-capabilities";
import {
  describeIdentifierMatch,
  findIdentifierMatches,
  findSerialBatchMatches,
  type IdentifierField,
  type SerialBatchMatch,
} from "@/src/modules/assets/data/find-identifier-matches";

export type IdentifierWarning = {
  field: IdentifierField;
  message: string;
  assetId: string | null;
};

/**
 * Live duplicate check for the asset form (phase B): called when the serial
 * number or tag field loses focus. Only for people who may register or edit
 * assets; returns no warnings to anyone else.
 */
export async function checkAssetIdentifiers(input: {
  serialNumber?: string;
  assetTag?: string;
  assetId?: string;
  draftId?: string;
}): Promise<IdentifierWarning[]> {
  if (!(await isFeatureEnabled("assets"))) return [];
  try {
    await requireCapability();
  } catch {
    return [];
  }
  const access = await getAssetAccess();
  if (!access || !(access.can("register") || access.can("edit"))) return [];
  const matches = await findIdentifierMatches(
    access.organizationId,
    {
      serialNumber: input.serialNumber?.slice(0, 200) ?? null,
      assetTag: input.assetTag?.slice(0, 200) ?? null,
      excludeAssetId: input.assetId || null,
      excludeDraftId: input.draftId || null,
    },
    access,
  );
  return matches.map((match) => ({ field: match.field, message: describeIdentifierMatch(match), assetId: match.assetId }));
}

/**
 * Live check for bulk receive: which of the pasted serials are already on
 * the register or waiting for review. Same access rule as above.
 */
export async function checkSerialBatch(input: { serials: string[]; draftId?: string }): Promise<SerialBatchMatch[]> {
  if (!(await isFeatureEnabled("assets"))) return [];
  try {
    await requireCapability();
  } catch {
    return [];
  }
  const access = await getAssetAccess();
  if (!access || !(access.can("register") || access.can("edit"))) return [];
  const serials = (Array.isArray(input.serials) ? input.serials : []).slice(0, 400).map((s) => String(s).slice(0, 200));
  return findSerialBatchMatches(access.organizationId, serials, { excludeDraftId: input.draftId || null }, access);
}
