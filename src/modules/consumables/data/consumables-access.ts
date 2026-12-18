import "server-only";

import { notFound, redirect } from "next/navigation";

import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getAssetAccess, type AssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import {
  getUserCapabilities,
  requireCapability,
  type UserCapabilities,
} from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

/**
 * Who may do what with supplies. Consumables live inside Assets (same
 * feature switch, same menu), with their own two permissions:
 * consumables.view (see stock, movements, usage) and consumables.manage
 * (issue, receive, order, count, set up).
 */
export const CONSUMABLES_VIEW = ["consumables.view", "consumables.manage"] as const;
export const CONSUMABLES_MANAGE = ["consumables.manage"] as const;

export type ConsumablesAccess = {
  organizationId: string;
  capabilities: UserCapabilities;
  canView: boolean;
  canManage: boolean;
  /** The viewer's asset access, for the Assets tabs and scoped machine reads. */
  assets: AssetAccess | null;
};

export function canSeeConsumables(capabilities: Pick<UserCapabilities, "canAny"> | null | undefined): boolean {
  return Boolean(capabilities?.canAny(...CONSUMABLES_VIEW));
}

export async function getConsumablesAccess(): Promise<ConsumablesAccess | null> {
  const [enabled, capabilities, organizationId] = await Promise.all([
    isFeatureEnabled("assets"),
    getUserCapabilities(),
    getSessionOrganizationId(),
  ]);
  if (!enabled || !capabilities || !organizationId) return null;
  const canView = capabilities.canAny(...CONSUMABLES_VIEW);
  if (!canView) return null;
  return {
    organizationId,
    capabilities,
    canView,
    canManage: capabilities.can("consumables.manage"),
    assets: await getAssetAccess(),
  };
}

/** Page gate: sign-in when signed out, not found when not allowed. */
export async function requireConsumablesView(): Promise<ConsumablesAccess> {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  const access = await getConsumablesAccess();
  if (!access) notFound();
  return access;
}

export async function requireConsumablesManagePage(): Promise<ConsumablesAccess> {
  const access = await requireConsumablesView();
  if (!access.canManage) notFound();
  return access;
}

export const CONSUMABLES_DENIED = "You do not have permission to manage supplies.";

/** Server-action gate. */
export async function requireConsumablesActor(): Promise<
  { ok: true; userId: string; organizationId: string; capabilities: UserCapabilities } | { ok: false; message: string }
> {
  if (!(await isFeatureEnabled("assets"))) return { ok: false, message: "Assets are not enabled." };
  try {
    const capabilities = await requireCapability(...CONSUMABLES_MANAGE);
    const organizationId = await getSessionOrganizationId();
    if (!organizationId) return { ok: false, message: "Sign in again to continue." };
    return { ok: true, userId: capabilities.userId, organizationId, capabilities };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : CONSUMABLES_DENIED };
  }
}

/** What the Assets tabs need, even for someone who sees supplies but not the register. */
export function consumablesNavAccess(access: ConsumablesAccess) {
  return (
    access.assets ?? {
      can: () => false,
      canEverywhere: () => false,
      capabilities: access.capabilities,
    }
  );
}
