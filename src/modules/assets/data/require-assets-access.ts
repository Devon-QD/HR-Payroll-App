import { notFound } from "next/navigation";

import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import {
  checkAssetAccess,
  requireAssetAccess,
  type AssetAccess,
} from "@/src/modules/assets/authz/get-asset-access";

/**
 * Coarse page/route gates. They open a screen for anyone with a grant for
 * the action (from a role permission or a scoped grant); every query behind
 * the screen still filters rows to the user's scope.
 */

export const ASSETS_VIEW_CAPABILITIES = [
  "assets.view",
  "assets.manage",
] as const;

export type AssetsAccessDenial = {
  ok: false;
  status: 401 | 403 | 404;
};

export type AssetsAccessOk = {
  ok: true;
  capabilities: UserCapabilities;
  access: AssetAccess;
};

/** Non-throwing check for API/export routes (prefer 403 over notFound). */
export async function checkAssetsViewAccess(): Promise<AssetsAccessOk | AssetsAccessDenial> {
  const result = await checkAssetAccess("view");
  if (!result.ok) return result;
  return { ok: true, capabilities: result.access.capabilities, access: result.access };
}

export async function requireAssetsViewAccess(): Promise<UserCapabilities> {
  return (await requireAssetAccess("view")).capabilities;
}

/** Organisation-wide management (screens not yet split by scope). */
export async function requireAssetsManageAccess(): Promise<UserCapabilities> {
  return (await requireAssetAccess("edit")).capabilities;
}

/**
 * Verification campaigns are organisation-wide today, so their screens need
 * whole-register view (or verify) access. `canManage` = may run campaigns.
 */
export async function requireVerificationAccess(
  mode: "view" | "manage" = "view",
): Promise<{ access: AssetAccess; canManage: boolean }> {
  const access = await requireAssetAccess("view");
  const canManage = access.canEverywhere("verify");
  if (mode === "manage" ? !canManage : !(canManage || access.canEverywhere("view"))) {
    notFound();
  }
  return { access, canManage };
}
