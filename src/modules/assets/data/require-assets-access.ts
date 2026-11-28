import { notFound, redirect } from "next/navigation";

import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import {
  getUserCapabilities,
  type UserCapabilities,
} from "@/src/modules/auth/data/get-user-capabilities";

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
};

/**
 * Non-throwing check for API/export routes (prefer 403 over notFound).
 */
export async function checkAssetsViewAccess(): Promise<
  AssetsAccessOk | AssetsAccessDenial
> {
  const [enabled, capabilities] = await Promise.all([
    isFeatureEnabled("assets"),
    getUserCapabilities(),
  ]);

  if (!enabled) {
    return { ok: false, status: 404 };
  }

  if (!capabilities) {
    return { ok: false, status: 401 };
  }

  if (!capabilities.canAny(...ASSETS_VIEW_CAPABILITIES)) {
    return { ok: false, status: 403 };
  }

  return { ok: true, capabilities };
}

export async function requireAssetsViewAccess(): Promise<UserCapabilities> {
  const result = await checkAssetsViewAccess();

  if (!result.ok) {
    if (result.status === 401) {
      redirect("/login");
    }
    notFound();
  }

  return result.capabilities;
}

export async function requireAssetsManageAccess(): Promise<UserCapabilities> {
  const [enabled, capabilities] = await Promise.all([
    isFeatureEnabled("assets"),
    getUserCapabilities(),
  ]);

  if (!enabled) {
    notFound();
  }

  if (!capabilities) {
    redirect("/login");
  }

  if (!capabilities.can("assets.manage")) {
    notFound();
  }

  return capabilities;
}
