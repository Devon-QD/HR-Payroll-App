import { cache } from "react";

import { prisma } from "@/lib/prisma";
import type { ShellServerNav } from "@/src/config/app-modules";
import { canSubmitAssetDrafts, entersAnyAsset } from "@/src/modules/assets/authz/asset-draft-access";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { assetSections, assetSetupLinks } from "@/src/modules/assets/lib/asset-sections";
import type { InventoryPermission } from "@/src/modules/inventory/lib/permissions";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

const EMPTY: ShellServerNav = {
  assetsEnabled: false,
  assets: null,
  me: { hasDirectReports: false, hasAppraisals: false },
};

/** Whether the employee's current seat has reporting-line reports (as on My Profile). */
async function loadMeFlags(employeeId: string): Promise<ShellServerNav["me"]> {
  const [employee, appraisals] = await Promise.all([
    prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        position: { select: { _count: { select: { directReports: true } } } },
        assignments: {
          where: { isCurrent: true },
          take: 1,
          select: { position: { select: { _count: { select: { directReports: true } } } } },
        },
      },
    }),
    prisma.performanceAppraisal.count({ where: { employeeId, status: { not: "CANCELLED" } } }),
  ]);
  const directReports =
    employee?.assignments[0]?.position?._count.directReports ?? employee?.position?._count.directReports ?? 0;
  return { hasDirectReports: directReports > 0, hasAppraisals: appraisals > 0 };
}

/**
 * The navigation facts only the server knows, read once per full page load
 * (the root layout; client navigations keep the shell). Asset links follow
 * the viewer's asset grants exactly as the Assets pages' own tabs do. Never
 * an access check: every page still guards itself.
 */
export const getShellServerNav = cache(
  async (capabilities: UserCapabilities | null): Promise<ShellServerNav> => {
    if (!capabilities) return EMPTY;
    const [assetsEnabled, me] = await Promise.all([
      isFeatureEnabled("assets"),
      capabilities.employeeId
        ? loadMeFlags(capabilities.employeeId).catch(() => EMPTY.me)
        : Promise.resolve(EMPTY.me),
    ]);
    let assets: ShellServerNav["assets"] = null;
    if (assetsEnabled) {
      const access = await getAssetAccess().catch(() => null);
      const hasAssets = Boolean(access?.can("view"));
      const stock = capabilities.permissions.includes("inventory.view") || access?.registerStock ? await getStockAccess().catch(() => null) : null;
      const hasStock = stock !== null;
      const can = (code: InventoryPermission) => stock?.can(code) ?? false;
      if (hasAssets || hasStock) {
        const navAccess =
          hasAssets && access ? access : { can: () => false, canEverywhere: () => false, capabilities };
        assets = {
          sections: assetSections(navAccess),
          setup: hasAssets && access ? assetSetupLinks(access) : [],
          canSubmitDrafts: hasAssets && access !== null && canSubmitAssetDrafts(access),
          canBulkReceive: hasAssets && access !== null && entersAnyAsset(access),
          canFindByTag: hasAssets,
          hasAssets,
          inventory: hasStock
            ? {
                receive: can("inventory.receive"),
                issue: can("inventory.issue"),
                transfer: can("inventory.transfer"),
                stocktake: can("inventory.stocktake") || can("inventory.stocktake.approve"),
                settings: can("inventory.settings"),
                requests: stock?.within("inventory.view") === null,
              }
            : null,
        };
      }
    }
    return { assetsEnabled, assets, me };
  },
);
