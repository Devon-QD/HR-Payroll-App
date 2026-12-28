import "server-only";

import { prisma } from "@/lib/prisma";
import { getRecordDrafts } from "@/src/modules/admin/data/get-record-drafts";
import type { DraftPayload } from "@/src/modules/admin/lib/record-drafts";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { canApproveAssetDraft, canSubmitAssetDrafts, entersAnyAsset } from "@/src/modules/assets/authz/asset-draft-access";
import { loadCategoryCatalogue } from "@/src/modules/assets/data/get-asset-categories";

/** New assets to review: all of them for the assets team, their own registers' for a register manager. */
export async function getAssetDrafts(access: AssetAccess) {
  const { nodes } = await loadCategoryCatalogue(access.organizationId);
  const mayApprove = (payload: DraftPayload) => canApproveAssetDraft(access, payload, nodes);
  return getRecordDrafts(access.organizationId, "ASSET", access.capabilities.userId, {
    mayApprove,
    maySee: entersAnyAsset(access)
      ? undefined
      : (payload, createdByUserId) => createdByUserId === access.capabilities.userId || mayApprove(payload),
  });
}

/** How many entered assets this person could approve now. */
export async function countAssetDraftsToApprove(access: AssetAccess): Promise<number> {
  if (!canSubmitAssetDrafts(access)) return 0;
  const [waiting, { nodes }] = await Promise.all([
    prisma.recordDraft.findMany({
      where: {
        organizationId: access.organizationId,
        kind: "ASSET",
        status: "SUBMITTED",
        createdByUserId: { not: access.capabilities.userId },
      },
      select: { payload: true },
    }),
    loadCategoryCatalogue(access.organizationId),
  ]);
  return waiting.filter((draft) => canApproveAssetDraft(access, draft.payload as DraftPayload, nodes)).length;
}
