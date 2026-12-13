import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import type { AssetReach } from "@/src/modules/hr/services/lifecycle-documents";

/** The signed-in user's part of the Asset Register, for equipment documents. */
export async function getAssetReach(): Promise<AssetReach> {
  const access = await getAssetAccess();
  return access?.can("view") ? { where: access.where("view"), everything: access.canEverywhere("view") } : null;
}
