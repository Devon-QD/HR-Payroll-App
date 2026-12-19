import "server-only";

import { notFound, redirect } from "next/navigation";

import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getAssetAccess, type AssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getUserCapabilities, type UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

/**
 * Who may do what in Inventory. It sits inside Assets (same feature switch,
 * same menu) with its own inventory.* permissions, so it can become its own
 * module later without changing who may do what.
 */
export type InventoryPermission =
  | "inventory.view"
  | "inventory.cost.view"
  | "inventory.items.manage"
  | "inventory.receive"
  | "inventory.issue"
  | "inventory.request"
  | "inventory.transfer"
  | "inventory.adjust"
  | "inventory.stocktake"
  | "inventory.stocktake.approve"
  | "inventory.thresholds.manage"
  | "inventory.delete"
  | "inventory.export"
  | "inventory.audit.view"
  | "inventory.settings";

export type InventoryAccess = {
  organizationId: string;
  userId: string;
  capabilities: UserCapabilities;
  can(permission: InventoryPermission): boolean;
  /** The viewer's asset access, for the Assets tabs. */
  assets: AssetAccess | null;
};

export async function getInventoryAccess(): Promise<InventoryAccess | null> {
  const [enabled, capabilities, organizationId] = await Promise.all([
    isFeatureEnabled("assets"),
    getUserCapabilities(),
    getSessionOrganizationId(),
  ]);
  if (!enabled || !capabilities || !organizationId) return null;
  if (!capabilities.can("inventory.view")) return null;
  return {
    organizationId,
    userId: capabilities.userId,
    capabilities,
    can: (permission) => capabilities.can(permission),
    assets: await getAssetAccess(),
  };
}

/** Page gate: sign-in when signed out, not found when not allowed. */
export async function requireInventoryPage(permission?: InventoryPermission): Promise<InventoryAccess> {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  const access = await getInventoryAccess();
  if (!access) notFound();
  if (permission && !access.can(permission)) notFound();
  return access;
}

export const INVENTORY_DENIED = "You don't have access to do that in Inventory. Ask an administrator if you need it.";

/** Server-action gate: the session user must hold the permission (checked on the server, every time). */
export async function requireInventoryActor(
  permission: InventoryPermission,
): Promise<{ ok: true; userId: string; organizationId: string; capabilities: UserCapabilities } | { ok: false; message: string }> {
  if (!(await isFeatureEnabled("assets"))) return { ok: false, message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  const capabilities = await getUserCapabilities();
  if (!capabilities) return { ok: false, message: "Sign in again to continue." };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false, message: "Sign in again to continue." };
  if (!capabilities.can(permission)) return { ok: false, message: INVENTORY_DENIED };
  return { ok: true, userId: capabilities.userId, organizationId, capabilities };
}

/** What the Assets tabs need, even for someone who sees stock but not the register. */
export function inventoryNavAccess(access: InventoryAccess) {
  return (
    access.assets ?? {
      can: () => false,
      canEverywhere: () => false,
      capabilities: access.capabilities,
    }
  );
}
