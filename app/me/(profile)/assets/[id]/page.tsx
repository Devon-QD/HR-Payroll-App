import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { AssetDetailView } from "@/src/modules/assets/components/asset-detail-view";
import { getMyAssignedAssetById } from "@/src/modules/assets/data/get-assets";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.employeeId) {
    return { title: "My asset" };
  }
  const { id } = await params;
  const asset = await getMyAssignedAssetById(id, capabilities.employeeId);
  return {
    title: asset ? asset.assetNumber : "My asset",
  };
}

export default async function MyAssetDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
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

  const { id } = await params;
  const asset = await getMyAssignedAssetById(id, capabilities.employeeId);

  if (!asset) {
    notFound();
  }

  return (
    <AssetDetailView
      asset={asset}
      canManage={false}
      options={null}
      pairableChildren={[]}
      isSelfService
      detailBasePath="/me/assets"
    />
  );
}
