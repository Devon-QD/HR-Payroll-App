import { notFound, redirect } from "next/navigation";

import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import {
  getUserCapabilities,
  type UserCapabilities,
} from "@/src/modules/auth/data/get-user-capabilities";
import { PAYROLL_VIEW_CAPABILITIES } from "@/src/modules/auth/lib/capability-check";
import { ASSETS_VIEW_CAPABILITIES } from "@/src/modules/assets/data/require-assets-access";
import type { BoardRecordAccess } from "@/src/modules/payroll/components/board-member-record";

/**
 * Board record access (owner decisions, 2 Dec 2026). Payroll staff see the
 * Payroll and Payslips tabs; the Asset Officer sees the Assets tab (Board
 * members may hold company assets). Anyone with neither gets a 404.
 */
export async function requireBoardRecordAccess(
  need: keyof BoardRecordAccess | "any" = "any",
): Promise<{ capabilities: UserCapabilities; access: BoardRecordAccess }> {
  const [payrollEnabled, assetsEnabled, capabilities] = await Promise.all([
    isFeatureEnabled("payroll"),
    isFeatureEnabled("assets"),
    getUserCapabilities(),
  ]);
  if (!capabilities) {
    redirect("/login");
  }

  const access: BoardRecordAccess = {
    payroll: payrollEnabled && capabilities.canAny(...PAYROLL_VIEW_CAPABILITIES),
    assets: assetsEnabled && capabilities.canAny(...ASSETS_VIEW_CAPABILITIES),
  };

  const allowed = need === "any" ? access.payroll || access.assets : access[need];
  if (!allowed) {
    notFound();
  }
  return { capabilities, access };
}
