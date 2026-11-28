import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { AssetRegisterDirectory } from "@/src/modules/assets/components/asset-register-directory";
import { getAssetRegister } from "@/src/modules/assets/data/get-assets";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = {
  title: "My assets",
};

export const dynamic = "force-dynamic";

export default async function MyAssetsPage() {
  const [capabilities, assetsEnabled] = await Promise.all([
    requireAuthenticatedCapabilities(),
    isFeatureEnabled("assets"),
  ]);

  if (!capabilities.can("people.profile.view_own")) {
    redirect("/");
  }

  if (!capabilities.employeeId) {
    redirect("/me");
  }

  if (!assetsEnabled) {
    notFound();
  }

  const data = await getAssetRegister({
    assignedEmployeeId: capabilities.employeeId,
    pageSize: 200,
  });

  return (
    <div className="space-y-4">
      <AssetRegisterDirectory
        data={data}
        filters={{}}
        showFilters={false}
        detailBasePath="/me/assets"
        linkAssignees={false}
        showEssReceiptBadges
      />
      {data.rows.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground">
          No hardware is currently assigned to you. Contact HR or IT if you
          expected equipment here.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Open an asset to acknowledge receipt or report damage. Ask HR/IT to
          process a return or transfer.
        </p>
      )}
    </div>
  );
}
