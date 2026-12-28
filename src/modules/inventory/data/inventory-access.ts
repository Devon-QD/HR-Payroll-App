import "server-only";

import { notFound, redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getAssetAccess, type AssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getUserCapabilities, type UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import type { InventoryPermission } from "@/src/modules/inventory/lib/permissions";
import { isWithin, registerStockScope, wholeRegisters, type Within } from "@/src/modules/inventory/lib/stock-registers";

/**
 * Who may do what in Inventory. It sits inside Assets (same feature switch,
 * same menu) with its own inventory.* permissions, so it can become its own
 * module later without changing who may do what.
 */
export type { InventoryPermission };

export type InventoryAccess = {
  organizationId: string;
  userId: string;
  capabilities: UserCapabilities;
  can(permission: InventoryPermission): boolean;
  /** The categories a permission is limited to; null = all stock. */
  within(permission: InventoryPermission): Within;
  /** The permission, for stock in this category. */
  canFor(permission: InventoryPermission, categoryId: string): boolean;
  /** The viewer's asset access, for the Assets tabs. */
  assets: AssetAccess | null;
};

type StockScope = ReadonlyMap<InventoryPermission, readonly string[]>;

function buildAccess(base: { organizationId: string; capabilities: UserCapabilities; assets: AssetAccess | null }, scope: StockScope): InventoryAccess {
  const { capabilities } = base;
  const within = (permission: InventoryPermission): Within => (capabilities.can(permission) ? null : (scope.get(permission) ?? []));
  const can = (permission: InventoryPermission) => capabilities.can(permission) || scope.has(permission);
  return { ...base, userId: capabilities.userId, can, within, canFor: (permission, categoryId) => can(permission) && isWithin(within(permission), categoryId) };
}

/**
 * Stock access from the person's role: all stock, or null. Pages and reports
 * that do not narrow what they show use this, so someone who only looks after
 * one register's stock is never let in by mistake.
 */
export async function getInventoryAccess(): Promise<InventoryAccess | null> {
  const [enabled, capabilities, organizationId] = await Promise.all([
    isFeatureEnabled("assets"),
    getUserCapabilities(),
    getSessionOrganizationId(),
  ]);
  if (!enabled || !capabilities || !organizationId) return null;
  if (!capabilities.can("inventory.view")) return null;
  return buildAccess({ organizationId, capabilities, assets: await getAssetAccess() }, new Map());
}

/**
 * Stock access from the role, or from a register that looks after some of the
 * stock. Every caller must narrow what it reads and writes with `within`.
 */
export async function getStockAccess(): Promise<InventoryAccess | null> {
  const [enabled, capabilities, organizationId] = await Promise.all([
    isFeatureEnabled("assets"),
    getUserCapabilities(),
    getSessionOrganizationId(),
  ]);
  if (!enabled || !capabilities || !organizationId) return null;
  const assets = await getAssetAccess();
  const nodes =
    assets && wholeRegisters(assets.grants).view.size > 0
      ? await prisma.inventoryCategory.findMany({ where: { organizationId }, select: { id: true, parentId: true, managementGroupId: true } })
      : [];
  const access = buildAccess({ organizationId, capabilities, assets }, registerStockScope(assets?.grants ?? [], nodes));
  return access.can("inventory.view") ? access : null;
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

/** Page gate like requireInventoryPage, also for people whose register looks after some stock. */
export async function requireStockPage(): Promise<InventoryAccess> {
  if (!(await getUserCapabilities())) redirect("/login");
  const access = await getStockAccess();
  if (!access) notFound();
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

/**
 * Server-action gate like requireInventoryActor, also for people whose
 * register looks after some stock: the caller must refuse items outside `within`.
 */
export async function requireStockActor(
  permission: InventoryPermission,
): Promise<{ ok: true; userId: string; organizationId: string; within: Within } | { ok: false; message: string }> {
  const gate = await requireInventoryActor(permission);
  if (gate.ok) return { ok: true, userId: gate.userId, organizationId: gate.organizationId, within: null };
  const access = await getStockAccess();
  if (!access?.can(permission)) return gate;
  return { ok: true, userId: access.userId, organizationId: access.organizationId, within: access.within(permission) };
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
