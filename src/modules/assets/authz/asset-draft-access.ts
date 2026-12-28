/**
 * New assets are entered by one person and approved by another. Who may do
 * each: the assets team for everything, and whoever manages a register for
 * assets that belong in it. Pure, so pages, actions and tests share it.
 */
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import type { AssetScopeFacts } from "@/src/modules/assets/authz/asset-scope";
import { DRAFT_PERMISSIONS, type DraftPayload, draftValue, isBulkReceiveDraft } from "@/src/modules/admin/lib/record-drafts";
import { type CategoryNode, legacyCategoryFor } from "@/src/modules/assets/lib/asset-fields";

type DraftAccess = Pick<AssetAccess, "can" | "canOn"> & { capabilities: Pick<AssetAccess["capabilities"], "canAny" | "userId"> };

/** May enter assets for any register, several at once included. */
export function entersAnyAsset(access: Pick<DraftAccess, "capabilities">): boolean {
  return access.capabilities.canAny(...DRAFT_PERMISSIONS.ASSET.submit);
}

/** May open New asset and Drafts. */
export function canSubmitAssetDrafts(access: Pick<DraftAccess, "capabilities" | "can">): boolean {
  return entersAnyAsset(access) || access.can("register");
}

/** Where an entered asset would sit, for the scope rules. */
export function draftAssetFacts(payload: DraftPayload, nodes: readonly CategoryNode[]): AssetScopeFacts {
  const categoryDefinitionId = draftValue(payload, "categoryDefinitionId") || null;
  return {
    category: categoryDefinitionId ? legacyCategoryFor(categoryDefinitionId, nodes) : draftValue(payload, "category"),
    categoryDefinitionId,
    locationId: draftValue(payload, "locationId") || null,
    responsibleDepartmentId: draftValue(payload, "responsibleDepartmentId") || null,
  };
}

/** May enter this one. Several at once stays with the assets team. */
export function canSubmitAssetDraft(access: DraftAccess, payload: DraftPayload, nodes: readonly CategoryNode[]): boolean {
  if (entersAnyAsset(access)) return true;
  return !isBulkReceiveDraft(payload) && access.canOn("register", draftAssetFacts(payload, nodes));
}

/** May approve or return this one, when someone else entered it. */
export function canApproveAssetDraft(access: DraftAccess, payload: DraftPayload, nodes: readonly CategoryNode[]): boolean {
  if (access.capabilities.canAny(DRAFT_PERMISSIONS.ASSET.approve)) return true;
  return !isBulkReceiveDraft(payload) && access.canOn("register", draftAssetFacts(payload, nodes));
}
